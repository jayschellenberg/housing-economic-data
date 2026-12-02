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

initNavMenus();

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
