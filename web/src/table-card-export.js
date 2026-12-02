/*
 * table-card-export.js — the sizing, PNG export and "Copy table" wiring shared
 * by the Cap Rates tab's table cards (the Winnipeg quarter tables and the
 * Newmark Canadian-rates tables), so both print the same way:
 *
 *   - "Source: …" caption at exactly 10 pt in the 1950 × 1050 @ 300 DPI PNG;
 *   - table text at 12 pt in tight rows, the PNG cropped to the table's
 *     natural height (Jason, 2026-10-02);
 *   - a table wider than the frame first loses side padding, then shrinks;
 *   - on screen, a too-wide table shrinks to fit (9 px floor) rather than
 *     scrolling sideways (Jason, 2026-10-16).
 *
 * The card must already hold `[data-role="plot"]` (the scroll box with one
 * <table>), `[data-role="source"]`, `[data-role="copy"]` and
 * `[data-role="dl-png"]`.
 */

import { downloadCardPng, setExportRedraw, setExportCropHeight, EXPORT_W, EXPORT_H, EXPORT_DPI } from './png-export.js';

/**
 * @param {HTMLElement} card
 * @param {Object} o
 * @param {string} o.id      file stem of the PNG
 * @param {string} o.tsv     what "Copy table" puts on the clipboard
 * @param {string} [o.logTag] console tag for a failed export
 */
export function wireTableCard(card, { id, tsv, logTag = '[table png]' }) {
  // In the exported image the caption prints at exactly 10 pt. The PNG is
  // 1950 px across 6.5 in (300 DPI), so 10 pt is 10/72 × 300 ≈ 41.7 image px;
  // the card is laid out at the standard 750 px export width (png-export's
  // redraw hook) and scaled to fit, so the CSS size is that over the scale,
  // measured more than once because the caption's own size moves the card's height.
  const CAPTION_IMAGE_PX = (10 / 72) * EXPORT_DPI;
  const TABLE_IMAGE_PX = (12 / 72) * EXPORT_DPI;
  const $source = card.querySelector('[data-role="source"]');
  const $scroll = card.querySelector('[data-role="plot"]');
  const $table = $scroll.querySelector('table');
  const $cells = [...$table.querySelectorAll('th, td')];
  // Row labels stay on one line ("Cushman & Wakefield", not three).
  for (const c of $table.querySelectorAll('tbody td:first-child')) c.style.setProperty('white-space', 'nowrap');
  // A footnote spans the table and wraps rather than widening it.
  const $foot = $table.querySelector('.cr-footnote td');
  if ($foot) $foot.style.setProperty('white-space', 'normal');
  const setTable = (px, padX = 0.5) => {
    $table.style.setProperty('font-size', `${px.toFixed(2)}px`);
    // Tight rows: a fifth of the text size above and below, line height 1.15.
    for (const c of $cells) {
      c.style.setProperty('padding', `${(px * 0.2).toFixed(2)}px ${(px * padX).toFixed(2)}px`);
      c.style.setProperty('line-height', '1.15');
    }
  };
  const fit = () => {
    const scale = Math.min(EXPORT_W / card.offsetWidth, EXPORT_H / card.offsetHeight);
    $source.style.setProperty('font-size', `${(CAPTION_IMAGE_PX / scale).toFixed(2)}px`, 'important');
    let px = TABLE_IMAGE_PX / scale;
    let padX = 0.5;
    setTable(px, padX);
    if ($table.scrollWidth > $scroll.clientWidth * 1.005) { padX = 0.2; setTable(px, padX); }
    for (let i = 0; i < 8; i++) {
      const over = $table.scrollWidth / Math.max(1, $scroll.clientWidth);
      if (over <= 1.005) break;
      px = (px / over) * 0.98;
      setTable(px, padX);
    }
  };
  // The 12 pt table is shorter than the 1050 px frame: crop the PNG to it.
  setExportCropHeight(card);
  const clearTable = () => {
    $table.style.removeProperty('font-size');
    for (const c of $cells) { c.style.removeProperty('padding'); c.style.removeProperty('line-height'); }
  };
  const fitScreen = () => {
    if (card.classList.contains('cmhc-exporting') || !$scroll.clientWidth) return;
    clearTable();
    if ($table.scrollWidth <= $scroll.clientWidth) return;
    let px = parseFloat(getComputedStyle($table).fontSize);
    const padY = getComputedStyle($cells[0]).paddingTop;
    const setScreen = (fs) => {
      $table.style.setProperty('font-size', `${fs.toFixed(2)}px`);
      for (const c of $cells) c.style.setProperty('padding', `${padY} ${(fs * 0.3).toFixed(2)}px`);
    };
    setScreen(px);
    for (let i = 0; i < 8; i++) {
      const over = $table.scrollWidth / $scroll.clientWidth;
      if (over <= 1.005 || px <= 9) break;
      px = Math.max(9, (px / over) * 0.98);
      setScreen(px);
    }
  };
  new ResizeObserver(() => fitScreen()).observe($scroll);
  setExportRedraw(card, (h) => {
    if (h == null) {
      $source.style.removeProperty('font-size');
      $scroll.style.removeProperty('overflow');
      clearTable();
      fitScreen();
      return;
    }
    $scroll.style.setProperty('overflow', 'visible');
    // The sizes move the card's height, which moves the scale: settle it.
    fit(); fit(); fit();
  });
  const $copy = card.querySelector('[data-role="copy"]');
  $copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(tsv); $copy.textContent = 'Copied'; setTimeout(() => { $copy.textContent = 'Copy table'; }, 1500); }
    catch { $copy.textContent = 'Copy failed'; }
  });
  card.querySelector('[data-role="dl-png"]').onclick = () => downloadCardPng(card, `${id}_${new Date().toISOString().slice(0, 10)}.png`, {
    filter: (n) => !(n.classList && n.classList.contains('chart-actions')),
  }).catch(err => console.error(logTag, err));
}
