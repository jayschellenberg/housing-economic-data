/*
 * nav-boot.js — the page's entry: wires the category menus, then loads main.js.
 *
 * main.js cannot run until the chart libraries it imports have downloaded
 * (about 1 MB on a hard reload), and until then the menus were dead buttons.
 * This entry statically imports only nav-menus.js, so it runs almost at once:
 * the menus open, and a tab picked before main.js is up is put in the URL
 * hash, which main.js reads as the tab to open. main.js announces
 * 'hed:tabs-ready' when its own click handlers are on, and this stands down.
 *
 * main.js is a dynamic import on purpose. Two <script type="module"> tags in
 * index.html do not work: the build merges them into one chunk, which again
 * waits for the libraries.
 */
import { initNavMenus, syncNavMenus } from './nav-menus.js';
import { fillGeographyEarly } from './filters-early.js';
import { showBuildStamp } from './lib/buildStamp.js';

initNavMenus();
showBuildStamp();

// Until main.js is up, show the view the URL opens on: mark its tab and put
// its panel (with its reserved "Loading…" grid) in place of Rental Charts.
// Only the views whose grids start busy in index.html; main.js's setupTabs
// does the same again, in full, for every tab.
const EARLY_TABS = ['charts', 'starts', 'housing', 'agriculture'];
function showEarlyTab() {
  const tab = window.location.hash.slice(1) || 'charts';
  if (!EARLY_TABS.includes(tab)) return;
  const btn = document.getElementById(`tab-btn-${tab}`);
  const panel = document.getElementById(`tab-panel-${tab}`);
  if (!btn || !panel) return;
  btn.classList.add('cmhc-tab-active');
  btn.setAttribute('aria-current', 'page');
  for (const p of document.querySelectorAll('[id^="tab-panel-"]')) p.hidden = p !== panel;
  syncNavMenus(tab);
}
showEarlyTab();
// Rental Charts' Geography dropdowns show the URL's selection meanwhile.
fillGeographyEarly().catch(() => {});

function onEarlyTabClick(e) {
  const btn = e.target.closest?.('[id^="tab-btn-"]');
  if (!btn) return;
  const tab = btn.id.slice('tab-btn-'.length);
  window.history.replaceState(null, '', `#${tab}`);
  syncNavMenus(tab);
}
document.addEventListener('click', onEarlyTabClick);
window.addEventListener('hed:tabs-ready', () => {
  document.removeEventListener('click', onEarlyTabClick);
}, { once: true });

import('./main.js').catch((err) => {
  console.error('[boot]', err);
  const grid = document.getElementById('chart-grid');
  if (!grid) return;
  grid.removeAttribute('aria-busy');
  grid.textContent = 'The page failed to load. Reload to try again.';
});
