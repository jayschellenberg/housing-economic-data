/*
 * Cap Rates vs Interest tab (Local Data) — hosts the Cap vs Interest chart
 * that used to sit at the top of Market Indicators.
 *
 * It moved because its cap-rate half is the viewer's own local data (the
 * Cap Rates tab's folder), which is what the Local Data group is for; the
 * Market Indicators tab is public BoC / StatsCan data and stays under
 * Housing & Economic Data. The section itself is unchanged
 * (cap-vs-interest.js); this module only gives it a panel, the BoC shard it
 * draws its rate lines from, and a date range.
 */

import { buildCapVsInterest, rerenderCapVsInterest, resetCapVsInterest, RATE_SHARDS } from './cap-vs-interest.js';
import * as capStore from './cap-rates-store.js';
import { createFolderPanel, panelFmt as pf } from './folder-panel.js';
import { onSourcesUpdated } from './market-data-channel.js';
import { wireResetButton } from './reset-defaults.js';


// Same default window as Market Indicators: five years back from "to"
// (or from the current month when "to" is blank), until "from" is set by hand.
function autoFromFor(toVal) {
  let y, mo;
  if (toVal && /^\d{4}-\d{2}$/.test(toVal)) {
    [y, mo] = toVal.split('-').map(Number);
  } else {
    const d = new Date();
    y = d.getFullYear();
    mo = d.getMonth() + 1;
  }
  return `${y - 5}-${String(mo).padStart(2, '0')}`;
}

/** The date range a first visit sees: five years back, through the latest data. */
export function defaultRange() {
  return { monthFrom: autoFromFor(null), monthTo: null, monthFromLocked: false };
}

let initialised = false;

export async function initCapVsInterestTab() {
  if (initialised) return;
  initialised = true;
  const $grid = document.getElementById('cvi-grid');
  if (!$grid) return;

  const shards = {};
  await Promise.all(RATE_SHARDS.map(async g => {
    try {
      const r = await fetch(`./data/indicators/${g}.json`);
      if (r.ok) shards[g] = await r.json();
    } catch { /* missing shard: handled below */ }
  }));
  if (!Object.values(shards).some(sh => sh?.records?.length)) {
    $grid.innerHTML = '<p class="text-sm text-red-700">Bank of Canada rate data not found. Re-run the indicators refresh.</p>';
    return;
  }

  const state = defaultRange();
  const $from = document.getElementById('cvi-month-from');
  const $to = document.getElementById('cvi-month-to');
  if ($from) $from.value = state.monthFrom;

  buildCapVsInterest(shards, state, { container: '#cvi-grid', controls: '#cvi-controls' });

  // The cap-rate overlays read the Cap Rates tab's store; this is the same
  // Data folder section as every Local Data tab (folder-panel.js), on that store.
  if (capStore.storeAvailable()) {
    const panel = createFolderPanel({
      prefix: 'cvi', store: capStore, what: 'cap-rate data', folder: 'CapRates',
      headline: (m) => [`${pf.count(m.quarters)} quarters`, pf.span(m.first, m.last)].filter(Boolean).join(' · '),
      facts: (m) => [['Quarters', pf.count(m.quarters)], ['Covers', pf.span(m.first, m.last)], ['Rows', pf.count(m.rows)]],
      // cap-vs-interest.js redraws its overlays on this event.
      reload: async () => { window.dispatchEvent(new CustomEvent('hed:cap-rates-updated')); return Boolean(await capStore.getData()); },
      announce: ['caprates'],
    });
    await panel.refresh();
    onSourcesUpdated(['caprates'], () => panel.refresh());
    await panel.autoRefresh();
  }

  $from?.addEventListener('change', () => {
    if ($from.value) { state.monthFrom = $from.value; state.monthFromLocked = true; }
    else { state.monthFromLocked = false; state.monthFrom = autoFromFor(state.monthTo); $from.value = state.monthFrom; }
    rerenderCapVsInterest();
  });
  $to?.addEventListener('change', () => {
    state.monthTo = $to.value || null;
    if (!state.monthFromLocked) {
      state.monthFrom = autoFromFor(state.monthTo);
      if ($from) $from.value = state.monthFrom;
    }
    rerenderCapVsInterest();
  });
  // Reset to defaults: the date range here, then the firm, overlays and
  // spread years in the section (which redraws both cards).
  wireResetButton('cvi', () => {
    Object.assign(state, defaultRange());
    if ($from) $from.value = state.monthFrom;
    if ($to) $to.value = '';
    resetCapVsInterest();
  });
}
