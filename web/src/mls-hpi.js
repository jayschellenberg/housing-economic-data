/*
 * MLS HPI tab (Local Data) — CREA's MLS® Home Price Index for the Winnipeg
 * board, as a line chart with month labels the viewer clicks on and off, and a
 * table of the change from each labelled month to one end month.
 *
 * Reads the CREAHPI folder through crea-store.js, the same store the MB
 * Economic Update and Affordability tabs use, so it connects with the Internal
 * folder and nothing is published (CREA needs prior written consent for that).
 * r/16_scrape_mls.R writes the file each month. The arithmetic is in
 * mls-hpi-data.js.
 *
 * CREA restates past months in every release, so the source line says how far
 * the data runs (and the Data folder section names the release file): a figure
 * quoted from one release may differ in the next.
 */

import * as Plot from '@observablehq/plot';
import { buildIndicatorCard } from './indicator-chart.js';
import { indicatorFmt } from './format.js';
import { PALETTE, distinctPlaces } from './plot-theme.js';
import { escapeHtml } from './escape.js';
import { getPref, setPref } from './prefs.js';
import { resetPrefs, wireResetButton } from './reset-defaults.js';
import { createFolderPanel } from './folder-panel.js';
import { onSourcesUpdated } from './market-data-channel.js';
import { wireTableCard } from './table-card-export.js';
import * as store from './crea-store.js';
import {
  HPI_TYPES, winnipegSeries, autoLabels, changeRows, labelBelow, monthLabel, addMonths,
  resolveEnd, placeLabels,
} from './mls-hpi-data.js';

const PREF_KEY = 'mlshpi.v1';
const MEASURES = {
  benchmark: { label: 'Benchmark Price', short: 'Benchmark price', units: 'dollar' },
  hpi:       { label: 'Home Price Index', short: 'HPI', units: 'index' },
};
const SPANS = ['1', '3', '5', '10', 'all'];
const DEFAULT_SPAN = '5';
const COLOUR = Object.fromEntries(HPI_TYPES.map((t, i) => [t.key, PALETTE[i]]));

let ui = null;

const pct = (v) => `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%`;
const signed = (v, fmt) => (v > 0 ? `+${fmt(v)}` : v < 0 ? `-${fmt(-v)}` : fmt(0));

function savePrefs(patch) {
  ui.prefs = { ...ui.prefs, ...patch };
  setPref(PREF_KEY, ui.prefs);
  render();
}

export async function initMlsHpi() {
  const $ = (id) => document.getElementById(`hp-${id}`);
  if (!$('chart')) return;
  const saved = getPref(PREF_KEY);
  ui = {
    $, series: null, cards: {}, view: null,
    prefs: saved && typeof saved === 'object' ? saved : {},
  };
  if (!store.storeAvailable()) {
    $('folder-error').textContent = 'This browser cannot store the HPI data locally (IndexedDB is unavailable).';
    $('folder-error').hidden = false;
    return;
  }
  wireControls();
  const panel = createFolderPanel({
    prefix: 'hp', store, what: 'CREA MLS® HPI data', folder: 'CREAHPI',
    headline: (m) => `Data to ${m.asOf || 'the latest month'}`,
    facts: (m) => [['Latest month', m.asOf || ''], ['Downloaded', m.fetched || ''], ['Release file', m.release || '']],
    note: (m) => (m.stale ? 'The last monthly download failed, so this is the previous release.' : ''),
    reload: async () => {
      ui.series = winnipegSeries(await store.getData());
      render();
      return Boolean(ui.series);
    },
    announce: ['crea'],
  });
  await panel.refresh();
  onSourcesUpdated(['crea'], () => panel.refresh());
  await panel.autoRefresh();
}

// --- Controls ------------------------------------------------------------------

function wireControls() {
  const { $ } = ui;
  $('measure').addEventListener('change', (e) => savePrefs({ measure: e.target.value }));
  $('types').innerHTML = HPI_TYPES.map((t) =>
    `<label class="flex items-center gap-2"><input type="checkbox" value="${t.key}" /> ${escapeHtml(t.label)}</label>`).join('');
  $('types').addEventListener('change', () => {
    const on = [...$('types').querySelectorAll('input:checked')].map((el) => el.value);
    // Never no line at all: the box just cleared is ticked again.
    if (on.length) savePrefs({ types: on }); else render();
  });
  $('span').addEventListener('change', () => {
    const v = $('span').value;
    // "Custom" starts from the range on screen.
    savePrefs(v === 'custom' ? { span: v, from: ui.view?.from, to: ui.view?.to } : { span: v, from: null, to: null });
  });
  const onRange = () => {
    const [from, to] = [$('from').value, $('to').value].sort();
    // One month is no range: put the pickers back as they were.
    if (from === to) { render(); return; }
    savePrefs({ span: 'custom', from, to });
  };
  $('from').addEventListener('change', onRange);
  $('to').addEventListener('change', onRange);
  $('end').addEventListener('change', () =>
    savePrefs({ end: $('end').value === ui.view.to ? null : $('end').value }));
  $('add').addEventListener('change', () => { if ($('add').value) toggleLabel($('add').value); });
  $('labels').addEventListener('click', (e) => {
    const m = e.target.closest('button')?.dataset.month;
    if (m) toggleLabel(m);
  });
  $('labels-auto').addEventListener('click', () => savePrefs({ labels: null }));
  $('labels-none').addEventListener('click', () => savePrefs({ labels: [] }));
  wireResetButton('hp', () => { ui.prefs = resetPrefs(PREF_KEY); render(); });
}

/** Add or remove a month's label. The end month is always labelled. */
function toggleLabel(month) {
  const v = ui.view;
  if (!v || month === v.end) return;
  const has = v.chosen.includes(month);
  savePrefs({ labels: has ? v.chosen.filter((m) => m !== month) : [...v.chosen, month].sort() });
}

function fillMonths($sel, months, value, first = '') {
  $sel.innerHTML = first + [...months].reverse().map((m) => `<option value="${m}">${monthLabel(m)}</option>`).join('');
  $sel.value = value;
}

/** The saved choices resolved against the data held: what is drawn now. */
function resolveView() {
  const { series, prefs } = ui;
  let measure = prefs.measure in MEASURES ? prefs.measure : 'benchmark';
  if (!Object.keys(series[measure]).length) measure = measure === 'hpi' ? 'benchmark' : 'hpi';
  const held = HPI_TYPES.filter((t) => series[measure][t.key]);
  let types = held.filter((t) => (Array.isArray(prefs.types) ? prefs.types : ['composite']).includes(t.key));
  if (!types.length) types = held.slice(0, 1);

  const first = series.months[0];
  const last = series.months[series.months.length - 1];
  let span = SPANS.includes(prefs.span) || prefs.span === 'custom' ? prefs.span : DEFAULT_SPAN;
  let from = first, to = last;
  if (span === 'custom') {
    if (series.months.includes(prefs.from) && series.months.includes(prefs.to) && prefs.from < prefs.to) {
      ({ from, to } = prefs);
    } else span = DEFAULT_SPAN;
  }
  if (span !== 'custom' && span !== 'all') {
    from = addMonths(last, -12 * Number(span));
    if (from < first) from = first;
  }
  const months = series.months.filter((m) => m >= from && m <= to);
  const end = resolveEnd(months, prefs.end, to);
  // Labels follow the first ticked type until the viewer chooses their own.
  const chosen = Array.isArray(prefs.labels)
    ? prefs.labels
    : autoLabels(series[measure][types[0].key], from, to);
  const labels = [...new Set([...chosen, end])].filter((m) => months.includes(m)).sort();
  return { measure, held, types, span, from, to, months, end, chosen, labels };
}

function syncControls() {
  const { $, series, view: v } = ui;
  for (const el of $('measure').querySelectorAll('input')) {
    el.checked = el.value === v.measure;
    el.disabled = !Object.keys(series[el.value]).length;
  }
  for (const el of $('types').querySelectorAll('input')) {
    el.checked = v.types.some((t) => t.key === el.value);
    el.disabled = !v.held.some((t) => t.key === el.value);
  }
  $('span').value = v.span;
  fillMonths($('from'), series.months, v.from);
  fillMonths($('to'), series.months, v.to);
  fillMonths($('end'), v.months.slice(1), v.end);
  fillMonths($('add'), v.months.filter((m) => !v.labels.includes(m)), '', '<option value="">Add a month…</option>');
  $('labels').innerHTML = v.labels.map((m) => (m === v.end
    ? `<li class="border border-neutral-300 rounded px-2 py-0.5 bg-neutral-100">${monthLabel(m)} (end)</li>`
    : `<li><button type="button" data-month="${m}" aria-label="Remove the ${monthLabel(m)} label"
        class="border border-neutral-300 rounded px-2 py-0.5 bg-white hover:bg-neutral-100">${monthLabel(m)} <span aria-hidden="true">×</span></button></li>`)).join('');
}

// --- Chart and tables ------------------------------------------------------------

function render() {
  const { $, series } = ui;
  $('empty').hidden = Boolean(series);
  $('content').hidden = !series;
  $('options').disabled = !series;
  $('partial').hidden = !series || series.full;
  if (!series) { ui.view = null; return; }
  ui.view = resolveView();
  syncControls();
  drawChart();
  drawTables();
}

const sourceText = () => 'CREA MLS® HPI, Winnipeg Regional Real Estate Board '
  + `(data to ${monthLabel(ui.series.months[ui.series.months.length - 1])})`;

const adjustedText = () => {
  const a = ui.series.adjusted;
  return a == null ? 'Seasonal adjustment not stated' : a ? 'Seasonally adjusted' : 'Not seasonally adjusted';
};

const toDate = (m) => new Date(`${m}-01T00:00:00Z`);

function drawChart() {
  const { $, series, view: v } = ui;
  const { units, label } = MEASURES[v.measure];
  // One card per measure, kept: each listens for the company name as long as the page is open.
  let card = ui.cards[v.measure];
  if (card) {
    if (!card.card.isConnected) $('chart').replaceChildren(card.card);
  } else {
    $('chart').replaceChildren();
    card = ui.cards[v.measure] = buildIndicatorCard($('chart'), {
      chartId: `winnipeg_mls_hpi_${v.measure}`,
      title: `Winnipeg MLS® HPI ${label}`.replace('HPI Home Price Index', 'Home Price Index'),
      sourceLabel: sourceText(), sourceInCaption: true, captionPt: 9, filePrefix: 'crea',
      table: true, toggleLegend: false, axisFormat: { index: (x, _i, ticks) => Number(x).toFixed(distinctPlaces(ticks, 0)) },
    });
    card.card.querySelector('[data-role="plot"]').addEventListener('click', onPlotClick);
  }
  const meta = v.types.map((t) => {
    const map = series[v.measure][t.key];
    const last = [...map.keys()].pop();
    return { id: t.key, chartLabel: t.label, units, frequency: 'monthly', latestDate: `${last}-01`, latestValue: map.get(last) };
  });
  const records = v.types.flatMap((t) => [...series[v.measure][t.key]]
    .filter(([m]) => m >= v.from && m <= v.to)
    .map(([m, value]) => ({ id: t.key, date: `${m}-01`, value })));
  card.render(records, meta, {
    seriesColours: COLOUR,
    singleSeriesInSubtitle: true, rangeSubtitle: 'month', subtitle: adjustedText(),
    sources: { label: sourceText() },
    // Room for the labels: two lines, or more with several types (up to a point).
    insetTop: 36 + 14 * Math.min(v.types.length - 1, 4), insetBottom: 34,
    extraMarks: labelMarks,
  });
}

/**
 * A dot on every line at each labelled month, and one label per month: the
 * month, then each line's value, highest first and in the line's colour.
 * placeLabels keeps the labels off each other.
 */
function labelMarks() {
  const { series, view: v } = ui;
  const fmt = indicatorFmt(MEASURES[v.measure].units);
  const span = v.months.length - 1;
  const several = v.types.length > 1;
  const groups = v.labels.map((m) => {
    const pts = v.types
      .filter((t) => series[v.measure][t.key].has(m))
      .map((t) => ({ date: toDate(m), value: series[v.measure][t.key].get(m), fill: COLOUR[t.key] }))
      .sort((a, b) => b.value - a.value);
    const at = v.months.indexOf(m) / span;
    return {
      pts,
      lines: [{ text: monthLabel(m) }, ...pts.map((p) => ({ text: fmt(p.value), fill: several ? p.fill : null }))],
      below: !several && pts.length > 0 && labelBelow(series[v.measure][v.types[0].key], m),
      // Keep the text inside the frame at either edge.
      anchor: at > 0.94 ? 'end' : at < 0.06 ? 'start' : 'middle',
    };
  }).filter((g) => g.pts.length);
  return [
    Plot.dot(groups.flatMap((g) => g.pts), { x: 'date', y: 'value', fill: 'fill', r: 4, stroke: '#18181b', strokeWidth: 1.2 }),
    (_index, scales, _values, dims) => labelText(groups, scales, dims),
  ];
}

const LABEL_LINE = 14;   // px per line of 12px text

function labelText(groups, scales, dims) {
  const el = (name, attrs, text) => {
    const n = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [k, val] of Object.entries(attrs)) n.setAttribute(k, val);
    if (text != null) n.textContent = text;
    return n;
  };
  const items = groups.map((g) => ({
    x: scales.x(g.pts[0].date), y: scales.y(g.pts[0].value), low: scales.y(g.pts[g.pts.length - 1].value),
    anchor: g.anchor, below: g.below,
    w: Math.max(...g.lines.map((l) => l.text.length)) * 7.2, h: g.lines.length * LABEL_LINE,
  }));
  const spots = placeLabels(items, { top: dims.marginTop + 1, bottom: dims.height - dims.marginBottom - 1 });
  const out = el('g', { 'font-size': 12, 'font-weight': 600 });
  const texts = groups.map((g, i) => {
    const { x, y, low, w, h } = items[i];
    const { left, top } = spots[i];
    // A label moved well away from its points gets a line back to them.
    const [from, to] = top > low ? [low, top] : [y, top + h];
    if (Math.abs(to - from) > 12) out.append(el('line', { x1: x, y1: from, x2: x, y2: to, stroke: '#71717a', 'stroke-width': 1 }));
    const tx = g.anchor === 'end' ? left + w : g.anchor === 'middle' ? left + w / 2 : left;
    const text = el('text', { 'text-anchor': g.anchor, stroke: 'white', 'stroke-width': 4, 'stroke-linejoin': 'round', 'paint-order': 'stroke' });
    g.lines.forEach((l, k) => text.append(el('tspan', { x: tx, y: top + LABEL_LINE * (k + 1) - 3, fill: l.fill || '#18181b' }, l.text)));
    return text;
  });
  out.append(...texts);
  return out;
}

/** A click anywhere in the plot labels (or clears) the nearest month. */
function onPlotClick(e) {
  const svg = e.target.closest('svg');
  const x = svg?.scale?.('x');
  if (!x) return;
  const box = svg.getBoundingClientRect();
  // A plot wider than its card is scaled down by the stylesheet.
  const px = (e.clientX - box.left) * (Number(svg.getAttribute('width')) / box.width);
  if (px < x.range[0] - 12 || px > x.range[1] + 12) return;
  const t = x.invert(px).getTime();
  const near = ui.view.months.reduce((a, m) => (Math.abs(toDate(m) - t) < Math.abs(toDate(a) - t) ? m : a));
  toggleLabel(near);
}

function drawTables() {
  const { $, view: v } = ui;
  $('tables').replaceChildren();
  for (const t of v.types) tableCard($('tables'), t);
}

const NOTE = 'Annualized = (end ÷ start)^(12 ÷ months) − 1. ';
const SEASONAL_NOTE = ': spans that are not whole years include seasonal movement';
const SHORT_NOTE = ' † Under 12 months: indicative only.';

function tableCard(container, type) {
  const { series, view: v } = ui;
  const { short, units, label } = MEASURES[v.measure];
  const fmt = indicatorFmt(units);
  const map = series[v.measure][type.key];
  const rows = changeRows(map, v.labels, v.end);
  const endLabel = monthLabel(v.end);
  const head = ['Start month', 'Months', short, `Change to ${endLabel}`, '% change', 'Annualized'];
  const body = rows.map((r) => [
    monthLabel(r.month), String(r.months), fmt(r.value), signed(r.change, fmt), pct(r.pct),
    `${pct(r.annualized)}${r.short ? '†' : ''}`,
  ]);
  const endRow = [`${endLabel} (end)`, '', fmt(map.get(v.end)), '', '', ''];
  const note = `${NOTE}${adjustedText()}${series.adjusted === false ? SEASONAL_NOTE : ''}.` + (rows.some((r) => r.short) ? SHORT_NOTE : '');
  const cells = (row, tag = 'td') => row.map((c) => `<${tag}>${escapeHtml(c)}</${tag}>`).join('');

  const card = document.createElement('section');
  card.className = 'chart-card cmhc-indicator-card';
  card.innerHTML = `
    <header class="chart-title">${escapeHtml(`${type.label} ${label}: Change to ${endLabel}`)}</header>
    <p class="chart-sub">Winnipeg Regional Real Estate Board</p>
    <div class="cmhc-chart-table-scroll" data-role="plot" style="min-height: 0">
      <table class="cmhc-table cmhc-table-compact"><thead><tr>${cells(head, 'th')}</tr></thead>
      <tbody>${body.length ? body.map((r) => `<tr>${cells(r)}</tr>`).join('')
    : `<tr><td colspan="${head.length}">${escapeHtml(map.has(v.end)
      ? `Label a month before ${endLabel} to see the change from it.`
      : `No ${type.label.toLowerCase()} figure for ${endLabel}: pick another end month.`)}</td></tr>`}
      <tr class="font-semibold cr-avg-row">${cells(endRow)}</tr></tbody>
      <tfoot><tr class="cr-footnote"><td colspan="${head.length}">${escapeHtml(note)}</td></tr></tfoot></table>
    </div>
    <div class="chart-caption chart-caption-sourced"><span class="chart-source" data-role="source">${escapeHtml(`Source: ${sourceText()}`)}</span></div>
    <div class="chart-actions">
      <button type="button" data-role="copy">Copy table</button>
      <button type="button" data-role="dl-png">Download PNG</button>
    </div>`;
  container.appendChild(card);
  const tsv = [head, ...body, endRow].map((r) => r.join('\t')).concat(note, `Source: ${sourceText()}`).join('\n');
  wireTableCard(card, { id: `crea_winnipeg_mls_hpi_change_${type.key}_${v.measure}`, tsv, logTag: '[mls-hpi png]' });
}
