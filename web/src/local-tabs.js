/*
 * local-tabs.js — which Local Data tabs the bar shows (Jason, 2026-12-30).
 *
 * A tab appears once there is something for it to read: its folder is linked
 * on the Folders tab, a folder was chosen on the tab itself, or data is
 * already held from an earlier visit. A menu with nothing to show is hidden
 * too. Tabs with no entry in TAB_SOURCES (Folders, and Market Discount Rates,
 * which runs on published surveys) are always shown.
 *
 * This only tidies the bar; it protects nothing. Browsers that cannot keep a
 * linked folder never call paintLocalTabs, so every tab stays reachable there:
 * choosing a folder on the tab is their only way in.
 */

import { refreshNavMenus } from './nav-menus.js';

/** The market-data.js source ids each tab reads; any one of them shows the tab. */
export const TAB_SOURCES = {
  caprates: ['caprates'],
  capvsint: ['caprates'],
  yardi: ['yardi'],
  rentalsca: ['rentalsca'],
  rentcompare: ['yardi', 'rentalsca'],
  aptcomps: ['aptcomps'],
  rental: ['rental'],
  johnson: ['johnson'],
  altus: ['altus'],
  brokerage: ['brokerage'],
  newmark: ['brokerage'],
  commercial: ['commercial'],
  fcc: ['fcc'],
  hpi: ['crea'],
  parade: ['parade'],
  zoning: ['zoning'],
  neighbourhood: ['neighbourhood'],
};

let available = null;   // Set of source ids; null until known, or in browsers that show every tab

/** False only for a tab whose folder is known not to be there. */
export function localTabAvailable(tab) {
  const ids = TAB_SOURCES[tab];
  return !available || !ids || ids.some((id) => available.has(id));
}

/**
 * Show the tabs `ids` (source ids) can fill and hide the rest. The open tab is
 * never hidden under the viewer (say, after Disconnect on it); it goes once
 * they move to another.
 */
export function paintLocalTabs(ids = available) {
  if (!ids) return;
  available = new Set(ids);
  const nav = document.getElementById('nav-local');
  if (!nav) return;
  let changed = false;
  const show = (el, on) => { if (el.hidden === on) { el.hidden = !on; changed = true; } };
  for (const btn of nav.querySelectorAll('[data-tab]')) {
    show(btn, localTabAvailable(btn.dataset.tab) || btn.getAttribute('aria-current') === 'page');
  }
  for (const menu of nav.querySelectorAll('.cmhc-menu')) {
    show(menu, [...menu.querySelectorAll('[data-tab]')].some((b) => !b.hidden));
  }
  const more = document.getElementById('md-more-tabs');
  if (more) more.hidden = Object.keys(TAB_SOURCES).every(localTabAvailable);
  if (changed) refreshNavMenus();
}

/** The tab the Local Data header link opens: the first with data, else Folders. */
export function localLandingTab() {
  if (!available) return 'folders';
  const tabs = [...document.querySelectorAll('#nav-local [data-tab]')].map((b) => b.dataset.tab);
  return tabs.find((t) => TAB_SOURCES[t] && localTabAvailable(t)) || 'folders';
}
