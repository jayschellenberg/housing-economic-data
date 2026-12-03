/*
 * Cap vs Interest — the top section of the Market Indicators tab.
 *
 * One chart card that always draws the three rate lines an appraiser anchors a
 * cap rate against (BoC overnight target, 5-year and 10-year GoC yields), with
 * optional Winnipeg cap-rate overlays by property type on the same axis. It is
 * the web version of the IntChartALL / IntChartO / IntChartMF family from the
 * "Interest Rate Charts" Quarto project, collapsed into a single card whose
 * overlays are picked with checkboxes rather than baked into 15 separate PNGs.
 *
 * NO CAP-RATE DATA SHIPS WITH THE SITE. The rates come from the committed BoC
 * shard; the cap rates are the SAME local data the Cap Rates tab reads — the
 * firm's cap_rates.json in the SharedInfo\AppMarketData\AppMarketData-External\CapRates folder, held in this
 * browser's IndexedDB by cap-rates-store.js. Picking that folder once on the
 * Cap Rates tab serves both tabs, so there is one cap-rate source to
 * maintain. (An earlier version took a separate Colliers CSV here; that path
 * is gone.) A visitor with no folder loaded sees the rate lines and a pointer
 * to the Cap Rates tab.
 *
 * The overlay for a property type is the mean of one firm's class mid-points
 * that quarter (Office = all four downtown/suburban classes together), for
 * the firm chosen in the section — Colliers by default — or the mean across
 * all three firms.
 *
 * The rate lines are plotted at their daily BoC observations, so a policy
 * move or a bond-yield swing shows on the day it happened (Jason, 2026-11-02:
 * a monthly mean showed the 29 Oct 2026 hike to 2.50% as 2.26%). The cap-rate
 * overlays stay quarterly, each point moved onto its month start. The spread
 * card alone resamples the 10-year to monthly means, one yield per quarter
 * to measure the spread from.
 *
 * Wiring: the section renders itself into the container it is given — the
 * Cap Rates vs Interest tab's #cvi-grid (cap-vs-interest-tab.js) — and
 * re-renders on a date-range change through the exported
 * rerenderCapVsInterest(). It also re-reads the store when the Cap Rates tab
 * announces a fresh import (the 'hed:cap-rates-updated' window event), and
 * on opening re-imports the saved folder itself when its file has changed.
 */

import * as Plot from '@observablehq/plot';
import { buildIndicatorCard, readOpenPanels } from './indicator-chart.js';
import { seriesSources } from './indicator-sources.js';
import { getPref, setPref } from './prefs.js';
import { resetPrefs } from './reset-defaults.js';
import { lowRiseOnce } from './cap-rates-data.js';
import {
  getData as getCapRatesData, storeAvailable, fsAccessSupported, getSavedDirectory, directoryPermission,
  checkForUpdates, importFromDirectory,
} from './cap-rates-store.js';

export const CAP_GROUP_ID = 'cap_vs_interest';
export const CAP_RATES_UPDATED_EVENT = 'hed:cap-rates-updated';

// Section preferences (firm + which overlays are on), per browser. v2: the
// v1 key held the parsed CSV itself and is simply ignored now.
const PREF_KEY = 'capVsInterest.v2';

// Always drawn, in this order. Series ids are what the committed BoC shards
// (mortgage_market for the policy rate, investments for the bond yields) use; chartLabel overrides the catalog's terse labels,
// which read fine under "Government of Canada bond yields" but not next to
// "Office CR".
const RATE_LINES = [
  { id: 'boc.policy_target', label: 'Overnight Target' },
  { id: 'boc.goc_5yr',       label: '5-Year Bond Yield' },
  { id: 'boc.goc_10yr',      label: '10-Year Bond Yield' },
];
// The policy rate lives in the Interest Rates & Mortgages shard and the bond
// yields in Investment Yields; the chart reads both as one.
export const RATE_SHARDS = ['mortgage_market', 'investments'];

// Colours from the reference chart's SOURCE_STYLE, as close as the web can get
// to the R colour names it uses. They are not decorative: an appraiser reading
// these charts expects office blue, retail red, industrial grey and
// multi-family green, and the two bond yields in the blue/purple pair.
//
// Industrial is the one deliberate departure — R's "darkgrey" (#A9A9A9) is so
// light on white that the line is hard to follow, so it is darkened a step.
const RATE_COLOURS = {
  'boc.policy_target': '#36648B',   // steelblue4
  'boc.goc_5yr':       '#7D26CD',   // purple3
  'boc.goc_10yr':      '#5CACEE',   // steelblue2 (light blue)
};
const CAP_COLOURS = {
  'Multi-Family': '#228B22',        // forestgreen — a step up from the
                                    // reference's darkgreen, which reads almost
                                    // black at this line weight
  'Office':       '#0000FF',        // blue
  'Industrial':   '#8C8C8C',        // darkgrey, a step darker for legibility
  'Retail':       '#8B0000',        // darkred
  'Hotel':        '#CD8500',        // orange3 — not in the reference scheme
  'Self Storage': '#8B4789',        // orchid4 — not in the reference scheme
};

// The spread chart measures against the 10-year, as CBRE's does.
const SPREAD_BOND_ID = 'boc.goc_10yr';
// Every spread bar is the same light, neutral grey, kept out of the legend: the
// bps label says what a bar is, and the lines read through the shading (Jason,
// 2026-10-29).
const SPREAD_BAR = { stroke: '#9CA3AF', strokeOpacity: 0.28 };
// The chart's window: the latest 15 years, rolling forward with the data.
const SPREAD_YEARS = 15;

/**
 * First month ("YYYY-MM") of a rolling window of `years` that ends on the
 * month of `lastIso`: 2026-10 over 15 years → 2011-11.
 */
export function rollingFrom(lastIso, years) {
  const [y, m] = String(lastIso).split('-').map(Number);
  const idx = y * 12 + (m - 1) - years * 12 + 1;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

/**
 * The spread chart's window as { monthFrom, monthTo } ("YYYY-MM", monthTo null
 * = through the latest data) from the year picker. A blank "from" year keeps
 * the rolling window of `years` ending at "to" (or at `lastIso`); a blank "to"
 * runs to the latest month. Reversed years are swapped.
 */
export function spreadWindow(lastIso, fromYear, toYear, years = SPREAD_YEARS) {
  let from = Number(fromYear) || null;
  let to = Number(toYear) || null;
  if (from && to && from > to) [from, to] = [to, from];
  const monthTo = to ? `${to}-12` : null;
  const end = to ? `${to}-12-01` : lastIso;
  const monthFrom = from ? `${from}-01` : (end ? rollingFrom(end, years) : null);
  return { monthFrom, monthTo };
}

/** "2012-06-01" → "Q2 2012". */
function quarterLabel(date) {
  const [y, m] = String(date).split('-').map(Number);
  return `Q${Math.ceil(m / 3)} ${y}`;
}

/**
 * A bar from the 10-year up to the cap rate at each marked quarter, with its
 * width in basis points written up it ("470 bps"). The colour is a constant: a
 * colour channel would run through the card's series colour scale instead.
 */
function spreadMarks(markers) {
  if (!markers.length) return [];
  const rows = markers.map(m => ({ ...m, x: new Date(m.date), mid: (m.cap + m.bond) / 2, text: `${m.bps} bps` }));
  return [
    Plot.ruleX(rows, { x: 'x', y1: 'bond', y2: 'cap', strokeWidth: 14, ...SPREAD_BAR }),
    Plot.text(rows, {
      x: 'x', y: 'mid', text: 'text', rotate: -90, fontSize: 11, fontWeight: 600,
      fill: '#171717', stroke: 'white', strokeWidth: 3, paintOrder: 'stroke',
    }),
  ];
}

// Cap-rate property types, in the order they should appear. Anything else in
// the data is carried through as-is after these.
export const KNOWN_TYPES = ['Multi-Family', 'Office', 'Industrial', 'Retail', 'Hotel', 'Self Storage'];

// Available but off until asked for. The reference chart never plots hotel
// cap rates, and hotel and self storage are thinner series than the four
// core types; "All" still turns them on.
export const DEFAULT_OFF_TYPES = new Set(['Hotel', 'Self Storage']);

export const FIRMS = ['Colliers', 'CBRE', 'Cushman & Wakefield'];
export const ALL_FIRMS = 'average';
export const DEFAULT_FIRM = 'Colliers';

// Module state — one section per page, built once by initIndicators.
let ui = null;

// --- Cap-rate series from the shared store -----------------------------------

/**
 * Per-type average cap rates by quarter from the Cap Rates tab's rows
 * ({ date, firm, type, subtype, mid } with mid as a fraction).
 *
 * For one firm: the mean of that firm's class mid-points within a (type,
 * quarter) — Office is all four downtown/suburban classes together, which is
 * how the earlier CSV path averaged "MajorType". For ALL_FIRMS: the mean of
 * every firm's class mid-points. A low-rise figure carried as both Low Rise
 * (A) and (B) counts once (lowRiseOnce). Values come out in percent (0.0725 → 7.25),
 * which is how every other percent series on this tab is stored.
 *
 * Returns { types: {[type]: [[iso, value], …]}, firstDate, lastDate }.
 */
export function capSeriesFromRows(rows, firm = DEFAULT_FIRM) {
  const sums = new Map();      // `${type}\u0000${iso}` → { total, n }
  for (const r of lowRiseOnce(rows || [])) {
    if (!r || typeof r.mid !== 'number' || !Number.isFinite(r.mid)) continue;
    if (firm !== ALL_FIRMS && r.firm !== firm) continue;
    if (!r.type || !r.date) continue;
    const key = `${r.type}\u0000${r.date}`;
    const cur = sums.get(key) || { total: 0, n: 0 };
    cur.total += r.mid * 100; cur.n += 1;
    sums.set(key, cur);
  }
  const types = {};
  for (const [key, { total, n }] of sums) {
    const [type, iso] = key.split('\u0000');
    (types[type] ||= []).push([iso, total / n]);
  }
  Object.values(types).forEach(points => points.sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  const allDates = Object.values(types).flat().map(([iso]) => iso).sort();
  return { types, firstDate: allDates[0] || null, lastDate: allDates[allDates.length - 1] || null };
}

/** Known types first (in KNOWN_TYPES order), anything else after, alphabetical. */
export function orderTypes(names) {
  const known = KNOWN_TYPES.filter(t => names.includes(t));
  const extra = names.filter(t => !KNOWN_TYPES.includes(t)).sort();
  return [...known, ...extra];
}

/** How the subtitle credits the cap rates for a firm choice. */
export function capPublisher(firm) {
  if (firm === ALL_FIRMS) return 'Colliers, CBRE & Cushman & Wakefield (average)';
  return firm || DEFAULT_FIRM;
}

/**
 * Explainer Sources for the card: the BoC Valet series behind each rate line,
 * then the brokerage reports the cap rates come from. The reports get no link —
 * they are licensed and read from the user's own Cap Rates folder.
 */
export function capVsInterestSources(rateMeta, capTypes, firm) {
  const items = seriesSources(rateMeta).items;
  if (capTypes.length) {
    const firms = firm === ALL_FIRMS ? FIRMS : [firm || DEFAULT_FIRM];
    items.push({
      citation: `${firms.map(f => (f === 'Colliers' ? 'Colliers Winnipeg' : f)).join(', ')} — ` +
        'quarterly Winnipeg cap rate market reports (Low–High ranges by property type and class)',
      detail: `Used for: ${capTypes.map(t => `${t} CR`).join(', ')}. ` +
        'Read from your local Cap Rates folder; not published with this site.',
    });
  }
  return items;
}

/**
 * The caption's source line: the publisher of the rate lines, then the
 * brokerage reports behind the cap rates — "Bank of Canada; Colliers Winnipeg
 * Quarterly CR Reports". The BoC series codes are left to the explainer's
 * Sources list (capVsInterestSources), where they can still be looked up.
 */
export function capVsInterestCaption(capTypes, firm) {
  return [
    'Bank of Canada',
    capTypes.length ? `${captionPublisher(firm)} Quarterly CR Reports` : '',
  ].filter(Boolean).join('; ');
}

/** The cap-rate publisher as the caption names it: "Colliers Winnipeg". */
function captionPublisher(firm) {
  if (firm === ALL_FIRMS) return 'Colliers Winnipeg, CBRE & Cushman & Wakefield';
  const f = firm || DEFAULT_FIRM;
  return f === 'Colliers' ? 'Colliers Winnipeg' : f;
}

// --- Monthly resampling ------------------------------------------------------

/**
 * Collapse records to one point per calendar month, dated the first of that
 * month. Daily BoC observations become a monthly mean; a quarterly cap-rate
 * observation is the only point in its month, so it survives unchanged apart
 * from moving off the quarter-end day onto the month start (Dec 31 2023 →
 * Dec 2023), which is what the tooltip and data table label it as anyway.
 */
export function monthlyMean(records) {
  const buckets = new Map();
  for (const r of records) {
    if (!Number.isFinite(r.value)) continue;
    const month = String(r.date).slice(0, 7);
    const cur = buckets.get(month) || { total: 0, n: 0 };
    cur.total += r.value; cur.n += 1;
    buckets.set(month, cur);
  }
  return [...buckets.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([month, { total, n }]) => ({ date: `${month}-01`, value: total / n }));
}

// --- Spread to the 10-year ---------------------------------------------------

/**
 * One cap-rate type's spread over the 10-year GoC yield, quarter by quarter:
 * the cap rate less that quarter-end month's mean yield — the same month the
 * chart plots the cap-rate point at, so each spread bar meets both lines.
 * Quarters without a yield month are dropped.
 *
 * @param {Array<[string, number]>} capPoints  [[iso, percent], …] (capSeriesFromRows)
 * @param {Array<{date:string, value:number}>} bondMonthly  monthlyMean of the 10-year
 * @returns {Array<{date:string, iso:string, cap:number, bond:number, bps:number}>}
 *          date = "YYYY-MM-01" (where it plots), iso = the survey's own date
 */
export function capSpreads(capPoints, bondMonthly) {
  const bondByMonth = new Map((bondMonthly || []).map(p => [String(p.date).slice(0, 7), p.value]));
  const out = [];
  for (const [iso, cap] of capPoints || []) {
    const month = String(iso).slice(0, 7);
    const bond = bondByMonth.get(month);
    if (!Number.isFinite(cap) || !Number.isFinite(bond)) continue;
    out.push({ date: `${month}-01`, iso, cap, bond, bps: Math.round((cap - bond) * 100) });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** Mean spread in basis points over the quarters given (capSpreads rows), or null. */
export function averageSpreadBps(spreads) {
  if (!spreads?.length) return null;
  return Math.round(spreads.reduce((a, s) => a + (s.cap - s.bond), 0) / spreads.length * 100);
}

const monthIndex = (date) => {
  const [y, m] = String(date).split('-').map(Number);
  return y * 12 + m;
};

/**
 * The spreads worth marking, as on CBRE's chart: the current (latest) one,
 * then the widest `count` and the narrowest `count`. Each pick sits at least
 * `minGapMonths` from every earlier pick, so the two highs are two separate
 * episodes rather than neighbouring quarters of one — and no marker lands on
 * top of the current one.
 *
 * @returns {Array<{date, cap, bond, bps, kind:'current'|'high'|'low'}>}  chronological
 */
export function spreadMarkers(spreads, { count = 2, minGapMonths = 12 } = {}) {
  if (!spreads?.length) return [];
  const picked = [{ ...spreads[spreads.length - 1], kind: 'current' }];
  const clear = (s) => picked.every(p => Math.abs(monthIndex(p.date) - monthIndex(s.date)) >= minGapMonths);
  // Ties go to the more recent quarter: it is the one a reader can place.
  const byNewest = (a, b) => (a.date < b.date ? 1 : -1);
  for (const [kind, order] of [['high', (a, b) => b.bps - a.bps], ['low', (a, b) => a.bps - b.bps]]) {
    let n = 0;
    for (const s of [...spreads].sort((a, b) => order(a, b) || byNewest(a, b))) {
      if (n >= count) break;
      if (!clear(s)) continue;
      picked.push({ ...s, kind });
      n += 1;
    }
  }
  return picked.sort((a, b) => (a.date < b.date ? -1 : 1));
}

// --- Preferences -------------------------------------------------------------

function loadPrefs() {
  const p = getPref(PREF_KEY);
  return p && typeof p === 'object' ? p : {};
}
function savePrefs(patch) {
  const next = { ...loadPrefs(), ...patch };
  setPref(PREF_KEY, next);
  return next;
}

// --- Section -----------------------------------------------------------------

// The firm + overlay pickers. In a tab sidebar (the Cap Rates vs Interest tab
// passes `controls`) they read as ordinary sidebar sections; beside the card
// they sit in a light box.
function controlsMarkup(inSidebar) {
  const title = 'text-xs font-semibold text-neutral-500 uppercase tracking-wider';
  return `
    <div class="${inSidebar ? 'space-y-4' : 'cmhc-cvi-controls border border-neutral-200 rounded bg-neutral-50 p-3 text-sm space-y-3 min-w-0'}">
      <section class="space-y-1">
        <h2 class="block ${title}${inSidebar ? ' mb-2' : ''}">Cap-rate source</h2>
        <label class="flex items-center gap-2 text-sm">Firm
          <select data-role="cvi-firm" class="${inSidebar ? 'flex-1 ' : ''}border border-neutral-300 rounded px-2 py-1 text-sm"></select>
        </label>
      </section>
      <section class="space-y-1">
        <div class="flex items-baseline justify-between gap-2${inSidebar ? ' mb-2' : ''}">
          <h2 class="${title}">Cap-rate overlays</h2>
          <span data-role="cvi-bulk" class="flex items-center gap-2 text-xs" hidden>
            <button type="button" data-role="cvi-all" class="underline">All</button>
            <button type="button" data-role="cvi-none" class="underline">None</button>
          </span>
        </div>
        <div data-role="cvi-types" class="grid gap-1 text-sm"></div>
      </section>
      <section data-role="cvi-spread-years" class="space-y-1" hidden>
        <h2 class="block ${title}${inSidebar ? ' mb-2' : ''}">Spread chart years</h2>
        <div class="flex items-center gap-2 text-sm">
          <select data-role="cvi-spread-from" aria-label="Spread chart from year" class="border border-neutral-300 rounded px-2 py-1 text-sm"></select>
          <span>to</span>
          <select data-role="cvi-spread-to" aria-label="Spread chart to year" class="border border-neutral-300 rounded px-2 py-1 text-sm"></select>
        </div>
        <p class="text-xs text-neutral-500">Years only, for the spread chart. "Auto" is the latest ${SPREAD_YEARS} years; "Latest" runs to the newest quarter.</p>
      </section>
      <p data-role="cvi-status" class="text-xs text-neutral-600"></p>
    </div>
  `;
}

function sectionMarkup(controlsElsewhere) {
  return `
    <h2 class="cmhc-mi-section-title">Cap vs Interest</h2>
    <!-- Chart left, its controls in the column beside it (or, on the Cap
         Rates vs Interest tab, in the sidebar with the date range) — the card
         keeps half of a two-column grid either way, like every other card. -->
    <div class="grid md:grid-cols-2 gap-4 items-start">
      <div data-role="cvi-card-grid" class="min-w-0"></div>
      ${controlsElsewhere ? '' : controlsMarkup(false)}
      <!-- The spread chart for a single overlay (renderSpreadCard). -->
      <div data-role="cvi-spread-grid" class="min-w-0"></div>
    </div>
  `;
}

/**
 * Build the section and its card.
 *
 * @param {Object} shards    the loaded indicator shards, keyed by group
 * @param {Object} rangeRef  live view of the tab's date range —
 *                           { monthFrom, monthTo } read at each render
 * @param {Object} [opts]
 * @param {string} [opts.container]  selector of the element to render into
 * @param {string} [opts.controls]   selector of a sidebar element to hold the
 *                                   firm + overlay pickers (default: beside the card)
 */
export function buildCapVsInterest(shards, rangeRef, { container = '#cvi-grid', controls } = {}) {
  const $grid = document.querySelector(container);
  if (!$grid) return;

  const parts = RATE_SHARDS.map(g => shards?.[g]).filter(Boolean);
  const shard = parts.length ? {
    series: parts.flatMap(p => p.series || []),
    records: parts.flatMap(p => p.records || []),
  } : null;
  // Without the BoC shard there is no chart to draw and nothing the cap rates
  // could rescue — skip the section entirely rather than render an empty frame.
  if (!shard?.records?.length) return;

  const rateMeta = RATE_LINES
    .map(({ id, label }) => {
      const meta = (shard.series || []).find(s => s.id === id);
      return meta ? { ...meta, chartLabel: label } : null;
    })
    .filter(Boolean);
  if (rateMeta.length === 0) return;

  // Daily records as published; only the window changes between renders. The
  // spread card's 10-year is resampled once to monthly means.
  const rateIds = new Set(rateMeta.map(s => s.id));
  const rateRecords = shard.records.filter(r => rateIds.has(r.id));
  const spreadBondRecords = monthlyMean(shard.records.filter(r => r.id === SPREAD_BOND_ID))
    .map(p => ({ id: SPREAD_BOND_ID, date: p.date, value: p.value }));

  const section = document.createElement('section');
  section.className = 'cmhc-mi-section';
  section.dataset.group = CAP_GROUP_ID;
  section.id = `mi-section-${CAP_GROUP_ID}`;
  const $controlsHost = controls ? document.querySelector(controls) : null;
  section.innerHTML = sectionMarkup(Boolean($controlsHost));
  $grid.appendChild(section);
  if ($controlsHost) $controlsHost.innerHTML = controlsMarkup(true);
  const ctl = $controlsHost || section;

  const $firm   = ctl.querySelector('[data-role="cvi-firm"]');
  const $types  = ctl.querySelector('[data-role="cvi-types"]');
  const $bulk   = ctl.querySelector('[data-role="cvi-bulk"]');
  const $status = ctl.querySelector('[data-role="cvi-status"]');
  const $spreadYears = ctl.querySelector('[data-role="cvi-spread-years"]');
  const $spreadFrom  = ctl.querySelector('[data-role="cvi-spread-from"]');
  const $spreadTo    = ctl.querySelector('[data-role="cvi-spread-to"]');
  const $cardGrid = section.querySelector('[data-role="cvi-card-grid"]');
  const $spreadGrid = section.querySelector('[data-role="cvi-spread-grid"]');

  let prefs = loadPrefs();
  let rows = null;          // the Cap Rates tab's rows, or null when not loaded
  let series = { types: {}, firstDate: null, lastDate: null };

  ui = { section, rateMeta, rateRecords, spreadBondRecords, rangeRef, card: null, spreadCard: null };

  for (const [value, label] of [...FIRMS.map(f => [f, f]), [ALL_FIRMS, 'Average of all firms']]) {
    const opt = document.createElement('option');
    opt.value = value; opt.textContent = label;
    $firm.appendChild(opt);
  }
  $firm.value = FIRMS.includes(prefs.firm) || prefs.firm === ALL_FIRMS ? prefs.firm : DEFAULT_FIRM;
  $firm.addEventListener('change', () => {
    prefs = savePrefs({ firm: $firm.value });
    recompute();
    renderControls();
    renderCard();
  });

  for (const [$sel, key] of [[$spreadFrom, 'spreadFrom'], [$spreadTo, 'spreadTo']]) {
    $sel.addEventListener('change', () => {
      prefs = savePrefs({ [key]: $sel.value || null });
      renderCard();
    });
  }

  ctl.querySelector('[data-role="cvi-all"]').addEventListener('click', () => setAll(true));
  ctl.querySelector('[data-role="cvi-none"]').addEventListener('click', () => setAll(false));

  function selectedTypes() {
    const names = orderTypes(Object.keys(series.types));
    if (Array.isArray(prefs.selected)) return names.filter(t => prefs.selected.includes(t));
    return names.filter(t => !DEFAULT_OFF_TYPES.has(t));
  }

  function setAll(on) {
    prefs = savePrefs({ selected: on ? orderTypes(Object.keys(series.types)) : [] });
    renderControls();
    renderCard();
  }

  function recompute() {
    series = rows ? capSeriesFromRows(rows, $firm.value) : { types: {}, firstDate: null, lastDate: null };
  }

  function renderControls() {
    $types.replaceChildren();
    const has = Object.keys(series.types).length > 0;
    $bulk.hidden = !has;

    if (!has) {
      const hint = document.createElement('span');
      hint.className = 'text-xs text-neutral-500';
      hint.textContent = rows
        ? 'No cap-rate rows for this firm.'
        : 'Load the CapRates folder on the Cap Rates tab to overlay cap rates on the rate lines.';
      $types.appendChild(hint);
      $status.textContent = rows
        ? 'The loaded cap-rate data has no rows for the chosen firm.'
        : 'No cap-rate data is published with this site. It is read from the same local folder the ' +
          'Cap Rates tab uses (Local Data › Cap Rates › Choose folder) and stays in this browser only.';
      return;
    }

    const names = orderTypes(Object.keys(series.types));
    const selected = new Set(selectedTypes());
    names.forEach(type => {
      const label = document.createElement('label');
      label.className = 'flex items-center gap-1 text-sm';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = selected.has(type);
      cb.dataset.type = type;
      cb.addEventListener('change', () => {
        const next = new Set(selectedTypes());
        if (cb.checked) next.add(type); else next.delete(type);
        prefs = savePrefs({ selected: orderTypes([...next]) });
        renderCard();
      });
      const text = document.createElement('span');
      text.textContent = type;
      label.append(cb, text);
      $types.appendChild(label);
    });

    const span = series.firstDate && series.lastDate ? `${series.firstDate} to ${series.lastDate}` : 'unknown period';
    $status.textContent =
      `${capPublisher($firm.value)} — Winnipeg, ${span}. ` +
      'Mean of the published class mid-points per quarter, from the Cap Rates tab’s local data; not published with this site.';
  }

  function renderCard() {
    // The card is rebuilt rather than re-rendered because the series set
    // changes with the checkboxes; carry the open panels across so a data
    // table the user just opened doesn't close under them (same reason the
    // Agriculture tab does this).
    const open = readOpenPanels(ui.card?.card);
    $cardGrid.replaceChildren();

    const capTypes = selectedTypes().filter(t => series.types[t]?.length);
    const capMeta = capTypes.map(type => {
      const points = series.types[type];
      const last = points[points.length - 1];
      return {
        id: `cap.${type}`,
        provider: 'local',
        // 'Retail CR', as the reference chart's legend abbreviates it. This is
        // the series label everywhere — legend, hover tip, latest-value chips and
        // the data table's column heading — so they all read the same.
        chartLabel: `${type} CR`,
        units: 'percent',
        frequency: 'quarterly',
        geo: 'Winnipeg',
        latestDate: last[0],
        latestValue: last[1],
      };
    });
    const capRecords = capTypes.flatMap(type =>
      series.types[type].map(([iso, value]) => ({
        id: `cap.${type}`,
        // Snap onto the month start so the point shares an x with that month's
        // rate observations and the tooltip reads out both together.
        date: `${String(iso).slice(0, 7)}-01`,
        value,
      })));

    const card = buildIndicatorCard($cardGrid, {
      chartId: 'cap_vs_interest',
      // Not CMHC data — export without the shared cmhc_ prefix.
      fileStem: 'cap_vs_interest',
      // Heavier than the other indicator cards, as on the reference chart.
      lineWidth: 3.6,
      // Titles as the reference appraisal chart words them (the Quarto
      // project's COMBO_TITLE and its rates-only chart).
      title: capTypes.length
        ? 'Canada Overnight, 5/10-Year Bond Yields & Cap Rates'
        : 'Canadian Rate Environment',
      // The actual sources in the caption, bottom-right, 10 pt in print, and
      // no company name — the published data signs the card (Jason, 2026-10-12).
      sourceLabel: capVsInterestCaption(capTypes, $firm.value),
      sourceInCaption: true,
      // Left-hand y axis only — no mirrored labels on the right.
      mirrorY: false,
      signed: false,
      captionPt: 10,
      table: true,
      zeroBased: true,
      // Full citations (links, what each series feeds) under the explainer.
      sources: capVsInterestSources(ui.rateMeta, capTypes, $firm.value),
      description:
        'The BoC overnight target with the 5- and 10-year Government of Canada yields — the ' +
        'benchmarks a cap rate is built off — and, when the Cap Rates folder is loaded, the average ' +
        'cap rate by property type on the same axis. The gap between a cap rate and the 5-year ' +
        'GoC is the risk premium the market is pricing; watching it widen or compress is the ' +
        'point of putting the two on one chart. Rate lines are the daily BoC series, so a rate ' +
        'change shows on the day it took effect; cap rates are the chosen firm’s published Low–High mid-points averaged ' +
        'across that property type’s classes for the quarter (or across all firms). The ' +
        'cap-rate data is the same local file the Cap Rates tab reads and is not published with this site.',
    });

    const seriesMeta = [...ui.rateMeta, ...capMeta];
    const records = [...ui.rateRecords, ...capRecords];
    const { monthFrom, monthTo } = ui.rangeRef;
    card.render(records, seriesMeta, {
      // "Aug-2021 to Aug-2026; Overnight Rates/Bond Yields vs. Capitalization
      // Rates (CR)": the timeframe, then what the chart compares (CR is the
      // legend's abbreviation). Kept to one line of the exported image.
      rangePrefix: true,
      subtitle: capTypes.length
        ? 'Overnight Rates/Bond Yields vs. Capitalization Rates (CR)'
        : 'Overnight Rates/Bond Yields',
      // Cap rates dashed, interest rates solid — as on the reference chart,
      // where the distinction matters more than colour alone at a glance.
      dashedIds: capMeta.map(s => s.id),
      seriesColours: {
        ...RATE_COLOURS,
        ...Object.fromEntries(capTypes
          .filter(t => CAP_COLOURS[t])
          .map(t => [`cap.${t}`, CAP_COLOURS[t]])),
      },
      monthFrom,
      monthTo,
    });
    card.setOpenPanels(open);
    ui.card = card;
    renderSpreadCard(capTypes);
  }

  // The CBRE-style spread chart: one cap-rate type against the 10-year GoC
  // over the latest 15 years, rolling, or the years picked in its own year
  // picker (it ignores the tab's date range), with
  // bars marking the spread at the current quarter and at the two widest and
  // two narrowest within that window. One overlay only: with several, the
  // bars would have no single line to measure from.
  function renderSpreadCard(capTypes) {
    const open = readOpenPanels(ui.spreadCard?.card);
    $spreadGrid.replaceChildren();
    ui.spreadCard = null;

    const bondMeta = ui.rateMeta.find(s => s.id === SPREAD_BOND_ID);
    $spreadYears.hidden = true;
    if (!bondMeta) return;
    if (capTypes.length !== 1) {
      const box = document.createElement('section');
      box.className = 'chart-card';
      box.innerHTML = '<header class="chart-title">Cap Rate Spread to 10-Year Bond Yield</header><p class="chart-sub"></p>';
      box.querySelector('.chart-sub').textContent = !Object.keys(series.types).length
        ? 'Load the CapRates folder on the Cap Rates tab to chart a cap rate’s spread to the 10-year GoC yield.'
        : `Check exactly one cap-rate overlay to see its spread to the 10-year GoC yield${capTypes.length ? ` (${capTypes.length} are checked)` : ''}.`;
      $spreadGrid.appendChild(box);
      return;
    }

    const type = capTypes[0];
    const capId = `cap.${type}`;
    const bondRecords = ui.spreadBondRecords;
    const lastBond = bondRecords[bondRecords.length - 1]?.date;
    const allSpreads = capSpreads(series.types[type], bondRecords);
    fillSpreadYears(allSpreads);
    const { monthFrom, monthTo } = spreadWindow(lastBond, $spreadFrom.value, $spreadTo.value);
    // Highs and lows are picked inside the window, so every bar is on screen.
    const spreads = allSpreads.filter(s => {
      const m = s.date.slice(0, 7);
      return (!monthFrom || m >= monthFrom) && (!monthTo || m <= monthTo);
    });
    if (!spreads.length) return;
    const markers = spreadMarkers(spreads);
    const avgBps = averageSpreadBps(spreads);
    const capLast = spreads[spreads.length - 1];
    const capMeta = {
      id: capId, provider: 'local', chartLabel: `${type} CR`, units: 'percent', frequency: 'quarterly',
      geo: 'Winnipeg', latestDate: capLast.iso, latestValue: capLast.cap,
    };
    const capRecords = spreads.map(s => ({ id: capId, date: s.date, value: s.cap }));

    const listed = (kind) => markers.filter(m => m.kind === kind)
      .map(m => `${m.bps} bps in ${quarterLabel(m.date)}`).join(' and ');
    const card = buildIndicatorCard($spreadGrid, {
      chartId: 'cap_spread_10yr',
      fileStem: `cap_spread_10yr_${type.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
      lineWidth: 3.6,
      title: `${type} Cap Rate Spread to 10-Year Bond Yield`,
      sourceLabel: capVsInterestCaption([type], $firm.value),
      sourceInCaption: true,
      mirrorY: false,
      signed: false,
      captionPt: 10,
      table: true,
      zeroBased: true,
      // Two lines that the bars are measured between; hiding one would leave
      // the bars hanging.
      toggleLegend: false,
      sources: capVsInterestSources([bondMeta], [type], $firm.value),
      description:
        `The spread is the ${type.toLowerCase()} cap rate less the 10-year Government of Canada bond ` +
        'yield, in basis points (100 bps = 1 percentage point) — the premium over the long-term ' +
        'risk-free rate the market is pricing. Each quarter’s cap rate (the chosen firm’s ' +
        'published Low–High mid-points averaged across the type’s classes) is set against the ' +
        'monthly mean of the daily 10-year yield for the quarter’s final month. The subtitle’s ' +
        `average (${avgBps} bp) is the mean spread over every quarter shown. Bars mark the ` +
        `current spread (${listed('current')}), the two widest (${listed('high') || 'none'}) and the two ` +
        `narrowest (${listed('low') || 'none'}), each at least a year from the others, within the ` +
        `years shown — by default a rolling ${SPREAD_YEARS}-year window; the sidebar's "Spread chart years" ` +
        'picker sets it, and the tab date range does not apply. The cap-rate data is the ' +
        'same local file the Cap Rates tab reads and is not published with this site.',
    });

    card.render([...bondRecords, ...capRecords], [{ ...bondMeta, chartLabel: '10-Year GoC Bond Yield' }, capMeta], {
      rangePrefix: true,
      // The average is over every quarter in the window, so it follows the
      // year picker (Jason, 2026-11-02).
      subtitle: `Spread = Cap Rate (CR) less 10-Year GoC Bond Yield; Average Spread: ${avgBps} bp`,
      dashedIds: [capId],
      seriesColours: {
        [SPREAD_BOND_ID]: RATE_COLOURS[SPREAD_BOND_ID],
        ...(CAP_COLOURS[type] ? { [capId]: CAP_COLOURS[type] } : {}),
      },
      monthFrom: monthFrom || capRecords[0].date.slice(0, 7),
      monthTo,
      extraMarks: () => spreadMarks(markers),
    });
    card.setOpenPanels(open);
    ui.spreadCard = card;
  }

  // The year picker spans the years this type has a spread for; a saved year
  // outside that span falls back to Auto / Latest.
  function fillSpreadYears(spreads) {
    const years = [...new Set(spreads.map(s => Number(s.date.slice(0, 4))))];
    for (const [$sel, key, blank] of [[$spreadFrom, 'spreadFrom', 'Auto'], [$spreadTo, 'spreadTo', 'Latest']]) {
      $sel.replaceChildren(new Option(blank, ''), ...years.map(y => new Option(String(y), String(y))));
      $sel.value = years.includes(Number(prefs[key])) ? String(prefs[key]) : '';
    }
    $spreadYears.hidden = years.length === 0;
  }

  async function loadRows() {
    if (!storeAvailable()) { rows = null; return; }
    try {
      const data = await getCapRatesData();
      rows = Array.isArray(data?.rows) ? data.rows : null;
    } catch { rows = null; }
  }

  async function refresh() {
    await loadRows();
    recompute();
    renderControls();
    renderCard();
  }

  ui.renderCard = renderCard;
  ui.refresh = refresh;
  // Back to a first visit: the default firm, the four core overlays, the
  // spread chart on Auto / Latest. The loaded cap-rate rows are kept.
  ui.reset = () => {
    prefs = resetPrefs(PREF_KEY);
    $firm.value = DEFAULT_FIRM;
    $spreadFrom.value = ''; $spreadTo.value = '';   // refilled from prefs when one overlay is ticked
    recompute();
    renderControls();
    renderCard();
  };

  // The stored copy is only as fresh as the last Cap Rates tab visit, so
  // re-read the saved folder here too when its cap_rates.json has changed.
  // Only with permission already granted: asking needs a click, and the Cap
  // Rates tab is where that button lives.
  async function refreshFromFolder() {
    if (!storeAvailable() || !fsAccessSupported()) return false;
    try {
      const handle = await getSavedDirectory();
      if (!handle || (await directoryPermission(handle)) !== 'granted') return false;
      if (!(await checkForUpdates(handle))?.changed) return false;
      await importFromDirectory(handle);
      return true;
    } catch { return false; }
  }

  // First paint without waiting on IndexedDB, then fill in the overlays.
  renderControls();
  renderCard();
  refresh().then(async () => { if (await refreshFromFolder()) refresh(); });
  // The Cap Rates tab announces a fresh import; pick it up without a reload.
  window.addEventListener(CAP_RATES_UPDATED_EVENT, () => { refresh(); });
}

/** Re-render on a date-range change (called from indicators.js rerenderCards). */
export function rerenderCapVsInterest() {
  ui?.renderCard?.();
}

/** Forget the saved firm / overlays / spread years and redraw (Reset to defaults). */
export function resetCapVsInterest() {
  ui?.reset?.();
}
