/*
 * Newmark (Canada) tab — Canadian investment rates from Newmark Valuation &
 * Advisory (formerly Newmark Knight Frank). Newmark does not survey Winnipeg;
 * Jason wants all its Canadian figures in one place (2026-12-02: broken out
 * of Brokerage Reports into its own tab under Commercial).
 *
 *   - Overall cap rates: the Canadian Investment Trends Survey's quarterly
 *     history (from 2006) for its four benchmark asset classes, their
 *     average and the BoC 10-year bond.
 *   - Per property type (Multi-Family, Industrial, Retail, Office): discount
 *     rate (IRR), terminal cap and going-in cap by city — each city's average
 *     across its classes — then the chosen city's three rates on one chart,
 *     then the chosen survey edition's full table by city and class.
 *   - Investor demand (momentum ratio), national figures the Trends Survey
 *     quotes, and its commentary, verbatim.
 *   - Each city, and the Canadian average, can be turned off (Jason,
 *     2026-12-02). Colliers' Winnipeg going-in cap rate (the Cap Rates tab's
 *     folder) can be overlaid, with Winnipeg's spread over each city per
 *     edition and on average.
 *
 * NO DATA SHIPS WITH THE SITE. The figures are in brokerage.json (sector
 * 'investment'), parsed by Brokerage-Reports/ingest/parse_brokerage.py and
 * published to AppMarketData-External\BrokerageReports — the same folder and
 * browser store as the Brokerage Reports tab.
 */

import { buildIndicatorCard, readOpenPanels } from './indicator-chart.js';
import { escapeHtml } from './escape.js';
import { getPref, setPref } from './prefs.js';
import { wireTableCard } from './table-card-export.js';
import { buildJumpBar } from './jump-bar.js';
import { createFolderPanel, panelFmt as pf } from './folder-panel.js';
import {
  seriesIndex, seriesKey, cardInput, overallCapLines, momentumGroups, latestTable, periodLabel, fmtValue,
  metricLabel, unitOfMetric, rateComparisonInput, mergeIdenticalSeries, INVESTMENT_PUBLISHER,
} from './brokerage-data.js';
import * as store from './brokerage-store.js';
import * as capStore from './cap-rates-store.js';
import { lowRiseOnce } from './cap-rates-data.js';
import { onSourcesUpdated } from './market-data-channel.js';
import { resetPrefs, wireResetButton } from './reset-defaults.js';

const PREF_KEY = 'newmark.v1';
const SOURCE_SURVEY = 'Newmark Valuation & Advisory, North American Market Survey (1Q and Mid-Year editions)';
const SOURCE_TRENDS = 'Newmark Valuation & Advisory, Canadian Investment Trends Survey';

// Newmark's type names -> the site's (Multi-Family is hyphenated, as on Cap
// Rates), in the Cap Rates tab's section order.
const TYPES = [
  { key: 'Multifamily', label: 'Multi-Family' },
  { key: 'Industrial', label: 'Industrial' },
  { key: 'Retail', label: 'Retail' },
  { key: 'Office', label: 'Office' },
];
// What the "Show" checklist can turn off, in page order.
const SECTIONS = [
  { key: 'overall', label: 'Overall cap rates (Canada)' },
  ...TYPES,
  { key: 'momentum', label: 'Investor demand (momentum)' },
  { key: 'national', label: 'National figures quoted' },
  { key: 'commentary', label: 'Commentary' },
];

// By-city charts, in the order Jason values them: discount rate, terminal cap, going-in cap.
const MEASURES = [
  { metric: 'discount_rate', label: 'Discount Rates (IRR)', short: 'Discount rate (IRR)' },
  { metric: 'terminal_cap_rate', label: 'Terminal Cap Rates', short: 'Terminal cap rate' },
  { metric: 'cap_rate', label: 'Going-In Cap Rates', short: 'Going-in cap rate' },
];
const COMPARE = 'compare';   // the chosen city's going-in vs terminal vs discount rate, one chart per class

// Table columns, in the survey's own reading order.
const COLUMNS = [
  { metric: 'cap_rate', label: 'Going-in cap', fmt: 'pct' },
  { metric: 'reversion_spread_bps', label: 'Reversion (bps)', fmt: 'bps' },
  { metric: 'terminal_cap_rate', label: 'Terminal cap', fmt: 'pct' },
  { metric: 'discount_rate', label: 'Discount rate', fmt: 'pct' },
  { metric: 'rent_growth', label: 'Rent growth', fmt: 'pct' },
  { metric: 'expense_growth', label: 'Expense growth', fmt: 'pct' },
  { metric: 'expected_trend', label: 'Cap trend', fmt: 'trend' },
];

// West to east, the Canadian average last (drawn in slate).
const CITY_ORDER = ['Vancouver', 'Calgary', 'Edmonton', 'Toronto', 'Montreal', 'Canada'];
const cityLabel = (g) => (g === 'Canada' ? 'Canada (average)' : g);
const AVERAGE_COLOUR = '#334155';
const SURVEY_SUB = 'Newmark V&A survey; Q1 = 1Q edition, Q3 = Mid-Year Update';
const SOURCE_COLLIERS = 'Colliers, Winnipeg cap rate reports';
const WINNIPEG = 'Winnipeg (Colliers)';
const WINNIPEG_COLOUR = '#b91c1c';

// The Colliers Winnipeg classes that stand against each Newmark type. Newmark
// surveys strip retail only (grocery-anchored and unanchored), so Winnipeg's
// malls and power centres are left out of its retail average.
const COLLIERS_TYPES = {
  Multifamily: { type: 'Multi-Family' },
  Industrial: { type: 'Industrial' },
  Office: { type: 'Office' },
  Retail: { type: 'Retail', classes: ['Strip (Anchored)', 'Strip (Non-Anchored)', 'Neighbourhood Strip', 'Grocery/Community Centre', 'Community Centre'] },
};

/** '2026Q3' -> 'Mid-Year 2026', '2025Q1' -> '1Q 2025'. */
export function editionLabel(period) {
  const m = /^(\d{4})Q([1-4])$/.exec(period || '');
  if (!m) return period || '';
  return m[2] === '3' ? `Mid-Year ${m[1]}` : `${m[2]}Q ${m[1]}`;
}

const fmt = (v, kind) => {
  if (v == null || !Number.isFinite(v)) return '**';
  if (kind === 'bps') return String(Math.round(v));
  if (kind === 'trend') return v > 0 ? '↑' : v < 0 ? '↓' : '↔';
  return `${v.toFixed(2)}%`;
};
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-');

// --- Data (pure) -----------------------------------------------------------------

/** Survey editions with rates, newest first (the 1Q 2026 edition has none: Canada was in the Trends Survey). */
export function surveyEditions(idx) {
  const ps = new Set();
  for (const s of idx.values()) {
    if (s.sector === 'investment' && s.metric === 'cap_rate') for (const p of s.points) if (p.value != null) ps.add(p.period);
  }
  return [...ps].sort().reverse();
}

/** The type's survey segments ('Office CBD Class A', …). */
export function typeSegments(idx, type) {
  const set = new Set();
  for (const s of idx.values()) {
    if (s.sector === 'investment' && s.metric === 'cap_rate' && s.segment.startsWith(`${type} `)) set.add(s.segment);
  }
  return [...set].sort();
}

/** Cities with rates for the type (or any type), west to east, Canada last. */
export function typeCities(idx, type = null) {
  const set = new Set();
  for (const s of idx.values()) {
    if (s.sector === 'investment' && s.metric === 'cap_rate' && s.points.length && (!type || s.segment.startsWith(`${type} `))) set.add(s.geo);
  }
  return CITY_ORDER.filter(g => set.has(g)).concat([...set].filter(g => !CITY_ORDER.includes(g)).sort());
}

const shortSegment = (seg, type) => (seg.startsWith(`${type} `) ? seg.slice(type.length + 1) : seg);
const series = (idx, geo, segment, metric) =>
  idx.get(seriesKey({ publisher: INVESTMENT_PUBLISHER, sector: 'investment', geo, segment, metric }, ''));

/**
 * One city's all-class average of a metric for a property type, per edition:
 * the mean of the classes Newmark printed that edition (a class printed
 * 'N/A' is left out, not counted as zero). [{ period, date, value }]
 */
export function cityAverage(idx, type, geo, metric) {
  const by = new Map();
  for (const seg of typeSegments(idx, type)) {
    for (const p of series(idx, geo, seg, metric)?.points || []) {
      if (p.value == null || !Number.isFinite(p.value)) continue;
      if (!by.has(p.period)) by.set(p.period, { period: p.period, date: p.date, sum: 0, n: 0 });
      const b = by.get(p.period);
      b.sum += p.value; b.n += 1;
    }
  }
  return [...by.values()].sort((a, b) => a.date.localeCompare(b.date))
    .map(b => ({ period: b.period, date: b.date, value: Math.round((b.sum / b.n) * 1e4) / 1e4 }));
}

const inFrom = (date, from) => !from || date.slice(0, 4) >= String(from);

/** One line per city (Canada average last) for a metric. */
export function measureInput(chartId, idx, type, metric, from = null, cities = null) {
  const records = [];
  const seriesMeta = [];
  for (const geo of typeCities(idx, type)) {
    if (cities && !cities.has(geo)) continue;
    const pts = cityAverage(idx, type, geo, metric).filter(p => inFrom(p.date, from));
    if (!pts.length) continue;
    const id = `${chartId}:${geo}`;
    for (const p of pts) records.push({ id, date: p.date, value: p.value });
    seriesMeta.push({ id, chartLabel: cityLabel(geo), units: 'percent', provider: 'local', frequency: 'quarterly', geo });
  }
  return { records, seriesMeta };
}

/**
 * One city and class: going-in cap, terminal cap (dashed) and discount rate
 * on one chart, as the Brokerage Reports tab drew them; identical lines merge.
 */
export function compareInput(chartId, idx, geo, segment, from = null) {
  return mergeIdenticalSeries({ ...rateComparisonInput(chartId, idx, { geo, segment }, { from, to: null }), flags: [] });
}

/** The edition's table for a type: rows [{ geo, segment, label, cells }] grouped by city. */
export function editionTable(idx, type, period, cities = null) {
  const rows = [];
  for (const geo of typeCities(idx, type)) {
    if (cities && !cities.has(geo)) continue;
    for (const seg of typeSegments(idx, type)) {
      const cells = {};
      let any = false;
      for (const c of COLUMNS) {
        const p = series(idx, geo, seg, c.metric)?.points.find(x => x.period === period);
        cells[c.metric] = p?.value ?? null;
        if (p && c.metric === 'cap_rate') any = true;
      }
      if (any) rows.push({ geo, segment: seg, label: shortSegment(seg, type), cells });
    }
  }
  return { rows };
}

/**
 * Colliers' Winnipeg going-in cap rate for a Newmark type, per quarter: the
 * mean of its class mid-points (a low-rise figure carried as both (A) and (B)
 * counts once), in percent. [{ period: '2025Q3', date, value }]
 */
export function colliersWinnipeg(capData, type) {
  const map = COLLIERS_TYPES[type];
  if (!map || !capData?.rows) return [];
  const by = new Map();
  for (const r of lowRiseOnce(capData.rows)) {
    if (r.firm !== 'Colliers' || (r.market && r.market !== 'Winnipeg') || r.type !== map.type || r.mid == null) continue;
    if (map.classes && !map.classes.includes(r.subtype)) continue;
    const period = String(r.quarter || '').replace(/\s+/g, '');
    if (!by.has(period)) by.set(period, { period, date: r.date, sum: 0, n: 0 });
    const b = by.get(period);
    b.sum += r.mid; b.n += 1;
  }
  return [...by.values()].sort((a, b) => a.date.localeCompare(b.date))
    .map(b => ({ period: b.period, date: b.date, value: Math.round((b.sum / b.n) * 1e6) / 1e4 }));
}

/**
 * Winnipeg minus a city, in basis points, for each Newmark edition that has
 * a Colliers figure for the same quarter (1Q edition vs Q1, Mid-Year vs Q3).
 * Positive = Winnipeg's going-in cap is higher. [{ period, date, value }]
 */
export function spreadSeries(wpg, city) {
  const w = new Map(wpg.map(p => [p.period, p.value]));
  return city.filter(p => w.has(p.period) && p.value != null)
    .map(p => ({ period: p.period, date: p.date, value: Math.round((w.get(p.period) - p.value) * 100) }));
}

/**
 * A city and class's typical spreads over its going-in cap rate, in basis
 * points, over the editions from `from`: terminal cap minus going-in (Newmark's
 * reversion spread) and discount rate minus going-in. Each is spreadSummary()
 * of the per-edition differences; null when no edition has both rates.
 */
export function rateSpreads(idx, geo, segment, from = null) {
  const cap = new Map((series(idx, geo, segment, 'cap_rate')?.points || [])
    .filter(p => p.value != null && inFrom(p.date, from)).map(p => [p.period, p]));
  const over = (metric) => spreadSummary((series(idx, geo, segment, metric)?.points || [])
    .filter(p => p.value != null && cap.has(p.period))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(p => ({ period: p.period, date: p.date, value: Math.round((p.value - cap.get(p.period).value) * 100) })));
  return { terminal: over('terminal_cap_rate'), discount: over('discount_rate') };
}

const sign = (v) => `${v > 0 ? '+' : ''}${v}`;
const signedBps = (v) => `${sign(v)} bps`;
/** '+75 bps (+50 to +100)', or '+50 bps' when every edition agrees. */
export function spreadText(sum) {
  if (!sum) return '**';
  return sum.low === sum.high ? signedBps(sum.average) : `${signedBps(sum.average)} (${sign(sum.low)} to ${sign(sum.high)})`;
}

/** Latest, average, low and high of a spread series; null when empty. */
export function spreadSummary(spread) {
  if (!spread.length) return null;
  const vals = spread.map(p => p.value);
  const last = spread[spread.length - 1];
  return {
    latest: last.value, latestPeriod: last.period,
    average: Math.round(vals.reduce((a, b) => a + b, 0) / vals.length),
    low: Math.min(...vals), high: Math.max(...vals), n: vals.length,
  };
}

// --- Tab ---------------------------------------------------------------------------

let ui = null;

function loadPrefs() {
  const p = getPref(PREF_KEY);
  return p && typeof p === 'object' ? p : {};
}
function savePrefs(patch) {
  const next = { ...loadPrefs(), ...patch };
  setPref(PREF_KEY, next);
  return next;
}

export async function initNewmark() {
  const $grid = document.getElementById('nm-chart-grid');
  if (!$grid) return;
  const $ = (id) => document.getElementById(id);
  ui = {
    $grid, $empty: $('nm-empty'), $controls: $('nm-controls'),
    $edition: $('nm-edition'), $city: $('nm-city'), $types: $('nm-types'), $measures: $('nm-measures'),
    $jump: $('nm-jump-list'), $yearFrom: $('nm-year-from'), $xlsx: $('nm-download-xlsx'),
    $cities: $('nm-cities'), $wpg: $('nm-wpg'), $wpgNote: $('nm-wpg-note'),
    data: null, idx: null, capData: null, cards: new Map(), prefs: loadPrefs(),
  };
  if (!store.storeAvailable()) {
    $('nm-folder-error').textContent = 'This browser cannot hold the data locally (IndexedDB is unavailable).';
    $('nm-folder-error').hidden = false;
    return;
  }
  ui.panel = createFolderPanel({
    prefix: 'nm', store, what: 'Newmark survey data', folder: 'BrokerageReports',
    headline: () => {
      const eds = ui.idx ? surveyEditions(ui.idx) : [];
      return eds.length
        ? `${eds.length} survey editions · ${pf.span(editionLabel(eds[eds.length - 1]), editionLabel(eds[0]))}`
        : 'No Newmark rates in this data';
    },
    facts: () => {
      const eds = ui.idx ? surveyEditions(ui.idx) : [];
      return [
        ['Survey editions', pf.count(eds.length)],
        ['Covers', eds.length ? pf.span(editionLabel(eds[eds.length - 1]), editionLabel(eds[0])) : ''],
      ];
    },
    note: () => ((ui.idx ? surveyEditions(ui.idx) : []).length ? ''
      : 'Brokerage Reports data loaded, but it has no Newmark rates — re-run Brokerage-Reports\\ingest\\run.bat.'),
    reload: load,
    announce: ['brokerage'],
  });
  ui.$edition.addEventListener('change', () => { ui.prefs = savePrefs({ edition: ui.$edition.value }); render(); });
  ui.$city.addEventListener('change', () => { ui.prefs = savePrefs({ city: ui.$city.value }); render(); });
  ui.$yearFrom.addEventListener('change', () => { ui.prefs = savePrefs({ yearFrom: ui.$yearFrom.value || null }); render(); });
  ui.$wpg.addEventListener('change', () => { ui.prefs = savePrefs({ winnipeg: ui.$wpg.checked }); render(); });
  // Reset to defaults: latest edition, Canada, every city, type and chart, no Winnipeg overlay.
  wireResetButton('nm', () => {
    ui.prefs = resetPrefs(PREF_KEY);
    renderControls();
    renderWinnipegControl();
    render();
  });
  ui.$xlsx?.addEventListener('click', () => exportData().catch((err) => {
    console.error('[newmark excel]', err);
    ui.panel.showError('Excel export failed: ' + (err?.message || err));
  }));
  await ui.panel.refresh();
  // Refill when the Local Data strip (or the Brokerage Reports tab) loads the folder.
  onSourcesUpdated(['brokerage'], () => ui.panel.refresh());
  // The Winnipeg overlay reads the Cap Rates tab's store.
  onSourcesUpdated(['caprates'], () => loadColliers().then(() => { renderWinnipegControl(); render(); }));
  window.addEventListener('hed:cap-rates-updated', () => loadColliers().then(() => { renderWinnipegControl(); render(); }));
  await ui.panel.autoRefresh();
}

async function loadColliers() {
  try { ui.capData = (await capStore.getData()) || null; } catch { ui.capData = null; }
}

function renderWinnipegControl() {
  const has = !!ui.capData?.rows?.some(r => r.firm === 'Colliers');
  ui.$wpg.disabled = !has || !hasRates();
  ui.$wpg.checked = has && !!ui.prefs.winnipeg;
  ui.$wpgNote.textContent = has
    ? 'Colliers’ Winnipeg average for each property type (retail: strip and community centres, as Newmark surveys strips only), against Newmark’s city averages for the same quarter.'
    : 'No Colliers cap rates are loaded. Choose the AppMarketData folder on the Cap Rates tab (or in the Local Data strip) to use this.';
}

async function load() {
  ui.data = (await store.getData()) || null;
  ui.idx = ui.data ? seriesIndex(ui.data) : null;
  await loadColliers();
  renderControls();
  renderWinnipegControl();
  render();
  return !!ui.data;
}

const hasRates = () => !!ui.idx && surveyEditions(ui.idx).length > 0;
const enabled = (prefKey, all) => new Set(Array.isArray(ui.prefs[prefKey]) ? ui.prefs[prefKey] : all);
const yearFrom = () => (ui.prefs.yearFrom ? Number(ui.prefs.yearFrom) : null);

function renderControls() {
  const ok = hasRates();
  for (const el of [ui.$edition, ui.$city]) el.disabled = !ok;
  ui.$yearFrom.value = ui.prefs.yearFrom || '';
  if (!ok) {
    for (const el of [ui.$edition, ui.$city, ui.$types, ui.$measures, ui.$cities]) el.replaceChildren();
    return;
  }

  const eds = surveyEditions(ui.idx);
  ui.$edition.replaceChildren(...eds.map(p => new Option(editionLabel(p), p)));
  ui.$edition.value = eds.includes(ui.prefs.edition) ? ui.prefs.edition : eds[0];
  const cities = typeCities(ui.idx);
  ui.$city.replaceChildren(...cities.map(g => new Option(cityLabel(g), g)));
  ui.$city.value = cities.includes(ui.prefs.city) ? ui.prefs.city : (cities.includes('Canada') ? 'Canada' : cities[0]);

  const checklist = ($box, items, prefKey) => {
    $box.replaceChildren();
    const on = enabled(prefKey, items.map(x => x.key));
    for (const it of items) {
      const label = document.createElement('label');
      label.className = 'flex items-center gap-1 text-sm cursor-pointer';
      const cb = document.createElement('input');
      cb.type = 'checkbox'; cb.checked = on.has(it.key);
      cb.addEventListener('change', () => {
        if (cb.checked) on.add(it.key); else on.delete(it.key);
        ui.prefs = savePrefs({ [prefKey]: items.map(x => x.key).filter(k => on.has(k)) });
        render();
      });
      const span = document.createElement('span'); span.textContent = it.label;
      label.append(cb, span);
      $box.appendChild(label);
    }
  };
  checklist(ui.$cities, cities.map(g => ({ key: g, label: cityLabel(g) })), 'cities');
  checklist(ui.$types, SECTIONS, 'sections');
  checklist(ui.$measures, [...MEASURES.map(m => ({ key: m.metric, label: `${m.short} by city` })),
    { key: COMPARE, label: 'Chosen city: three rates per class' }], 'measures');
}

function render() {
  if (!ui) return;
  const { $grid } = ui;
  const open = new Map();
  for (const [id, c] of ui.cards) open.set(id, readOpenPanels(c.card));
  $grid.replaceChildren();
  ui.cards.clear();
  ui.$jump.replaceChildren();
  ui.$empty.hidden = !!ui.data;
  if (!ui.data) return;
  if (!hasRates()) {
    const p = document.createElement('p');
    p.className = 'text-sm text-neutral-600';
    p.textContent = 'The loaded BrokerageReports data has no Newmark rates. Re-run Brokerage-Reports\\ingest\\run.bat, then Reload folder.';
    $grid.appendChild(p);
    return;
  }

  const sections = enabled('sections', SECTIONS.map(s => s.key));
  const measures = enabled('measures', [...MEASURES.map(m => m.metric), COMPARE]);
  const edition = ui.$edition.value;
  const city = ui.$city.value;
  const cities = enabled('cities', typeCities(ui.idx));
  const wpgOn = ui.prefs.winnipeg && !ui.$wpg.disabled;
  const from = yearFrom();
  const monthFrom = from ? `${from}-01` : null;
  const drawn = [];

  const newSection = (id, heading, jumpLabel = heading) => {
    const section = document.createElement('section');
    section.className = 'cmhc-mi-section';
    section.id = id;
    section.innerHTML = '<h2 class="cmhc-mi-section-title"></h2><div class="grid md:grid-cols-2 gap-4 items-start" data-role="cards"></div>';
    section.querySelector('h2').textContent = heading;
    $grid.appendChild(section);
    drawn.push({ id, label: jumpLabel });
    return section.querySelector('[data-role="cards"]');
  };
  const chart = ($cards, id, title, input, { source, subtitle, dashedIds = [], colours = {}, layered = false, signed = false }) => {
    const card = buildIndicatorCard($cards, {
      chartId: id, fileStem: id, title, sourceLabel: source, table: true, zeroBased: true,
      // As on Cap Rates: "Source: …" alone, bottom-right, 10 pt; no company
      // name on a figure that reproduces a publisher's survey.
      sourceInCaption: true, signed, captionPt: 10, mirrorY: false,
      description: 'Newmark Valuation & Advisory survey figures (and Colliers’ Winnipeg cap rates when overlaid), read from files on your computer and not published with this site.',
    });
    // `layered`: coinciding lines stay visible (thick-under-thin), as on Brokerage Reports.
    card.render(input.records, input.seriesMeta, { rangeSubtitle: 'month', monthFrom, subtitle, dashedIds, seriesColours: colours, layered });
    card.setOpenPanels(open.get(id) || []);
    ui.cards.set(id, { card: card.card });
  };

  if (sections.has('overall')) {
    const lines = overallCapLines(ui.idx);
    const id = 'newmark_canada_overall_cap_rate';
    const input = cardInput(id, ui.idx, 'investment', 'overall_cap_rate', lines, { from, to: null });
    if (input.records.length) {
      const $cards = newSection('nm-section-overall', 'Canada — Overall Cap Rates', 'Overall cap rates');
      chart($cards, id, 'Canada Overall Capitalization Rates by Asset Class', input, {
        source: SOURCE_TRENDS,
        subtitle: 'Quarterly, read off the Trends Survey chart',
        dashedIds: input.seriesMeta.filter(m => /bond|average/i.test(m.chartLabel)).map(m => m.id),
      });
      const t = latestTable(ui.idx, 'investment', 'overall_cap_rate', lines, 6);
      simpleTable($cards, 'newmark_canada_overall_cap_rate_latest', 'Canada Overall Capitalization Rates — Latest Quarters',
        'As read off the Trends Survey chart; ** = not shown', ['Asset class', ...t.periods.map(periodLabel)],
        t.rows.map(r => [r.label, ...r.values.map(v => fmt(v, 'pct'))]), SOURCE_TRENDS);
    }
  }

  for (const t of TYPES) {
    if (!sections.has(t.key) || !typeSegments(ui.idx, t.key).length) continue;
    const $cards = newSection(`nm-section-${slug(t.key)}`, `Canada — ${t.label}`, t.label);
    for (const m of MEASURES) {
      if (!measures.has(m.metric)) continue;
      const id = `newmark_${slug(t.key)}_${m.metric}`;
      const input = measureInput(id, ui.idx, t.key, m.metric, from, cities);
      // Winnipeg starts with Newmark's first edition, not Colliers' 2010 history.
      const first = input.records.reduce((d, r) => (!d || r.date < d ? r.date : d), null);
      const overlay = wpgOn && m.metric === 'cap_rate' ? winnipegLine(id, t.key, from, first) : null;
      if (overlay) { input.records.push(...overlay.records); input.seriesMeta.push(overlay.meta); }
      if (!input.records.length) continue;
      const avg = input.seriesMeta.find(s => s.geo === 'Canada');
      const colours = avg ? { [avg.id]: AVERAGE_COLOUR } : {};
      if (overlay) colours[overlay.meta.id] = WINNIPEG_COLOUR;
      chart($cards, id, `Canadian ${t.label} ${m.label}${overlay ? ' vs Winnipeg' : ''}`, input, {
        source: overlay ? `${SOURCE_SURVEY}; ${SOURCE_COLLIERS}` : SOURCE_SURVEY,
        subtitle: `${SURVEY_SUB}; each city's average across its classes${m.metric === 'terminal_cap_rate' ? '; terminal = going-in + reversion spread' : ''}`
          + (overlay ? '; Winnipeg = Colliers, every quarter, dashed' : ''),
        colours, dashedIds: overlay ? [overlay.meta.id] : [],
      });
    }
    if (wpgOn) renderSpreads($cards, t, cities, from);
    if (measures.has(COMPARE)) {
      for (const seg of typeSegments(ui.idx, t.key)) {
        const id = `newmark_${slug(seg)}_${slug(city)}_compare`;
        const input = compareInput(id, ui.idx, city, seg, from);
        if (!input.records.length) continue;
        const sp = rateSpreads(ui.idx, city, seg, from);
        const typical = sp.terminal || sp.discount
          ? `. Typical spread over going-in: terminal ${spreadText(sp.terminal)}, discount ${spreadText(sp.discount)}`
          : '';
        chart($cards, id, `${cityLabel(city)} ${t.label} ${shortSegment(seg, t.key)}: Going-In vs Terminal Cap vs Discount Rate`, input, {
          source: SOURCE_SURVEY, subtitle: `${SURVEY_SUB}; terminal = going-in + reversion spread${typical}`,
          dashedIds: input.dashedIds, layered: true,
        });
      }
      renderRateSpreadTable($cards, t, city, from);
    }
    editionCard($cards, `newmark_${slug(t.key)}_table`, `Canadian ${t.label} Investment Rates — ${editionLabel(edition)}`,
      'By city and class, as printed in Newmark’s survey', editionTable(ui.idx, t.key, edition, cities));
  }

  if (sections.has('momentum')) renderMomentum(newSection);
  if (sections.has('national')) renderNational(newSection);
  if (sections.has('commentary')) renderCommentary(drawn);

  for (const d of drawn) {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = `#${d.id}`; a.className = 'underline text-accent-600'; a.textContent = d.label;
    a.addEventListener('click', (e) => { e.preventDefault(); document.getElementById(d.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    li.appendChild(a); ui.$jump.appendChild(li);
  }
  if (drawn.length > 1) $grid.prepend(buildJumpBar(drawn));
  if (!drawn.length) {
    const p = document.createElement('p');
    p.className = 'text-sm text-neutral-600';
    p.textContent = 'Nothing selected under Show.';
    $grid.appendChild(p);
  }
}

/** The chosen city's typical spreads over going-in cap, one row per class. */
function renderRateSpreadTable($cards, t, city, from) {
  const rows = [];
  for (const seg of typeSegments(ui.idx, t.key)) {
    const sp = rateSpreads(ui.idx, city, seg, from);
    if (!sp.terminal && !sp.discount) continue;
    const n = Math.max(sp.terminal?.n || 0, sp.discount?.n || 0);
    rows.push([shortSegment(seg, t.key), spreadText(sp.terminal), spreadText(sp.discount), String(n)]);
  }
  simpleTable($cards, `newmark_${slug(t.key)}_${slug(city)}_rate_spreads`,
    `${cityLabel(city)} ${t.label}: Typical Spreads over Going-In Cap Rate`,
    'Average over the editions charted, basis points, with the range; terminal − going-in = Newmark’s reversion spread',
    ['Class', 'Terminal − going-in', 'Discount − going-in', 'Editions'], rows, SOURCE_SURVEY);
}

/** Colliers' Winnipeg line for a by-city going-in cap chart; null when there is none. */
function winnipegLine(chartId, type, from, firstDate = null) {
  const pts = colliersWinnipeg(ui.capData, type).filter(p => inFrom(p.date, from) && (!firstDate || p.date >= firstDate));
  if (!pts.length) return null;
  const id = `${chartId}:Winnipeg`;
  return {
    records: pts.map(p => ({ id, date: p.date, value: p.value })),
    meta: { id, chartLabel: WINNIPEG, units: 'percent', provider: 'local', frequency: 'quarterly', geo: 'Winnipeg' },
  };
}

/** Winnipeg's going-in cap spread over each city: a chart per edition, then the summary table. */
function renderSpreads($cards, t, cities, from) {
  const wpg = colliersWinnipeg(ui.capData, t.key);
  if (!wpg.length) return;
  const id = `newmark_${slug(t.key)}_winnipeg_spread`;
  const records = [];
  const seriesMeta = [];
  const rows = [];
  for (const geo of typeCities(ui.idx, t.key)) {
    if (!cities.has(geo)) continue;
    const spread = spreadSeries(wpg, cityAverage(ui.idx, t.key, geo, 'cap_rate')).filter(p => inFrom(p.date, from));
    const sum = spreadSummary(spread);
    if (!sum) continue;
    const sid = `${id}:${geo}`;
    for (const p of spread) records.push({ id: sid, date: p.date, value: p.value });
    seriesMeta.push({ id: sid, chartLabel: cityLabel(geo), units: 'bps', provider: 'local', frequency: 'quarterly', geo });
    rows.push({ geo, ...sum });
  }
  if (!rows.length) return;
  const avg = seriesMeta.find(s => s.geo === 'Canada');
  const buildCard = buildIndicatorCard($cards, {
    chartId: id, fileStem: id, title: `Winnipeg ${t.label} Going-In Cap Spread over Canadian Cities`,
    sourceLabel: `${SOURCE_COLLIERS}; ${SOURCE_SURVEY}`, table: true, zeroBased: true,
    sourceInCaption: true, signed: true, captionPt: 10, mirrorY: false,
    description: 'Colliers’ Winnipeg going-in cap rate minus each city’s Newmark going-in cap rate, read from files on your computer and not published with this site.',
  });
  buildCard.render(records, seriesMeta, {
    rangeSubtitle: 'month', monthFrom: from ? `${from}-01` : null,
    subtitle: 'Winnipeg (Colliers) minus city (Newmark), basis points; positive = Winnipeg higher. Colliers quarter matching each edition (1Q = Q1, Mid-Year = Q3)',
    seriesColours: avg ? { [avg.id]: AVERAGE_COLOUR } : {},
  });
  ui.cards.set(id, { card: buildCard.card });
  const bps = (v) => `${v > 0 ? '+' : ''}${v} bps`;
  const head = ['City', `Latest (${editionLabel(rows[0].latestPeriod)})`, 'Average', 'Low', 'High', 'Editions'];
  const allAvg = Math.round(rows.filter(r => r.geo !== 'Canada').reduce((a, r) => a + r.average, 0) / Math.max(1, rows.filter(r => r.geo !== 'Canada').length));
  const body = rows.map(r => [cityLabel(r.geo), r.latestPeriod === rows[0].latestPeriod ? bps(r.latest) : `${bps(r.latest)} (${editionLabel(r.latestPeriod)})`,
    bps(r.average), bps(r.low), bps(r.high), String(r.n)]);
  if (rows.filter(r => r.geo !== 'Canada').length > 1) body.push(['Average of the cities shown', '', bps(allAvg), '', '', '']);
  simpleTable($cards, `${id}_table`, `Winnipeg ${t.label} Going-In Cap Spread — Summary`,
    'Winnipeg (Colliers) minus city (Newmark), basis points, over the editions charted; positive = Winnipeg higher',
    head, body, `${SOURCE_COLLIERS}; ${SOURCE_SURVEY}`);
}

function renderMomentum(newSection) {
  const g = momentumGroups(ui.idx);
  if (!g.location.length && !g.type.length && !g.combo.length) return;
  const $cards = newSection('nm-section-momentum', 'Investor Demand — Momentum Ratio (Buy % / Sell %)', 'Investor demand');
  const sub = 'Surveyed investors buying vs selling; positive = more buyers than sellers. Read off the report’s bar charts; ** = not in that edition';
  for (const [key, title, head] of [['location', 'Momentum Ratio by City, All Products', 'City'],
    ['type', 'Momentum Ratio by Property Type, Canada', 'Property type'],
    ['combo', 'Momentum Ratio — Top and Bottom 15 City / Product Combinations', 'City — product']]) {
    if (!g[key].length) continue;
    const t = latestTable(ui.idx, 'investment', 'momentum_ratio', g[key], 4);
    simpleTable($cards, `newmark_momentum_${key}`, title, sub, [head, ...t.periods.map(periodLabel)],
      t.rows.map(r => [r.label, ...r.values.map(v => (v == null ? '**' : fmtValue(v, 'ratio')))]), SOURCE_TRENDS, key === 'combo');
  }
}

function renderNational(newSection) {
  const want = ['investment_volume', 'availability_rate', 'leasing_sf'];
  const pts = (ui.data.obs || []).filter(o => o.publisher === INVESTMENT_PUBLISHER && want.includes(o.metric));
  if (!pts.length) return;
  const $cards = newSection('nm-section-national', 'Canada — National Figures Quoted in the Report', 'National figures');
  const periods = [...new Set(pts.map(o => o.period))].sort().reverse();
  const keyOf = (o) => `${o.metric}|${o.segment}`;
  const keys = [...new Set(pts.map(keyOf))].sort((a, b) => want.indexOf(a.split('|')[0]) - want.indexOf(b.split('|')[0]) || a.localeCompare(b));
  const rows = keys.map((k) => {
    const [metric, segment] = k.split('|');
    const by = new Map(pts.filter(o => keyOf(o) === k).map(o => [o.period, o]));
    return [`${metricLabel(ui.data, metric)} — ${segment}`, ...periods.map(p => (by.has(p) ? fmtValue(by.get(p).value, unitOfMetric(metric)) : '**'))];
  });
  simpleTable($cards, 'newmark_national', 'Investment Volume, Availability and Leasing — Canada',
    'As quoted in the Investment Trends Survey’s text (volumes by calendar year)', ['Figure', ...periods.map(periodLabel)], rows, SOURCE_TRENDS, true);
}

function renderCommentary(drawn) {
  const notes = (ui.data.commentary || []).filter(c => c.publisher === INVESTMENT_PUBLISHER);
  if (!notes.length) return;
  const s = document.createElement('section');
  s.className = 'cmhc-mi-section';
  s.id = 'nm-section-commentary';
  s.innerHTML = '<h2 class="cmhc-mi-section-title">Newmark Commentary — Canadian Investment Trends Survey</h2>';
  const editions = [...new Set(notes.map(c => c.period))].sort().reverse();
  editions.forEach((ed, i) => {
    const wrap = document.createElement('details');
    wrap.className = 'chart-card cmhc-indicator-card mb-3';
    wrap.open = i === 0;
    const summary = document.createElement('summary');
    summary.className = 'chart-title cursor-pointer';
    summary.textContent = `${periodLabel(ed)} edition`;
    wrap.appendChild(summary);
    let lastTitle = null;
    for (const c of notes.filter(n => n.period === ed)) {
      if (c.title && c.title !== lastTitle) {
        const h = document.createElement('h3');
        h.className = 'font-semibold text-neutral-800 mt-3';
        h.textContent = c.title;
        wrap.appendChild(h);
        lastTitle = c.title;
      }
      const para = document.createElement('p');
      para.className = 'text-sm text-neutral-700 mt-1';
      if (c.heading) { const b = document.createElement('strong'); b.textContent = `${c.heading}. `; para.appendChild(b); }
      para.appendChild(document.createTextNode(c.text));
      wrap.appendChild(para);
    }
    const src = document.createElement('p');
    src.className = 'text-xs text-neutral-500 mt-2';
    src.textContent = `Source: ${SOURCE_TRENDS}, ${periodLabel(ed)} — quoted verbatim.`;
    wrap.appendChild(src);
    s.appendChild(wrap);
  });
  ui.$grid.appendChild(s);
  drawn.push({ id: s.id, label: 'Commentary' });
}

// --- Table cards ------------------------------------------------------------------

function tableShell(container, { id, title, subtitle, thead, tbody, tfoot = '', source, wide = false }) {
  const card = document.createElement('section');
  card.className = `chart-card cmhc-indicator-card${wide ? ' md:col-span-2' : ''}`;
  card.dataset.chartId = id;
  card.innerHTML = `
    <header class="chart-title">${escapeHtml(title)}</header>
    <p class="chart-sub">${escapeHtml(subtitle)}</p>
    <div class="cmhc-chart-table-scroll" data-role="plot" style="max-height:none;min-height:0">
      <table class="cmhc-table cmhc-table-compact"><thead>${thead}</thead><tbody>${tbody}</tbody>${tfoot}</table>
    </div>
    <div class="chart-caption chart-caption-sourced"><span class="chart-source" data-role="source"></span></div>
    <div class="chart-actions">
      <button type="button" data-role="copy">Copy table</button>
      <button type="button" data-role="dl-png">Download PNG</button>
    </div>`;
  container.appendChild(card);
  card.querySelector('[data-role="source"]').textContent = `Source: ${source}`;
  ui.cards.set(id, { card });
  return card;
}

function simpleTable(container, id, title, subtitle, head, rows, source, wide = false) {
  if (!rows.length) return;
  const card = tableShell(container, {
    id, title, subtitle, source, wide,
    thead: `<tr>${head.map(h => `<th>${escapeHtml(h)}</th>`).join('')}</tr>`,
    tbody: rows.map(r => `<tr>${r.map(x => `<td>${escapeHtml(String(x))}</td>`).join('')}</tr>`).join(''),
  });
  wireTableCard(card, { id, tsv: [head, ...rows].map(r => r.join('\t')).join('\n'), logTag: '[newmark png]' });
}

const EDITION_NOTE = 'Terminal cap = going-in cap + Newmark’s reversion spread. Cap trend = Newmark’s expected direction of cap rates. ** = not printed in this edition.';

function editionCard(container, id, title, subtitle, table) {
  let prev = null;
  const tbody = table.rows.map((r) => {
    const first = r.geo !== prev;
    prev = r.geo;
    const n = table.rows.filter(x => x.geo === r.geo).length;
    const L = 'style="text-align:left;white-space:nowrap"';
    const cityCell = first ? `<td rowspan="${n}" ${L}>${escapeHtml(cityLabel(r.geo))}</td>` : '';
    return `<tr>${cityCell}<td ${L}>${escapeHtml(r.label)}</td>${COLUMNS.map(c => `<td>${fmt(r.cells[c.metric], c.fmt)}</td>`).join('')}</tr>`;
  }).join('');
  const card = tableShell(container, {
    id, title, subtitle, source: SOURCE_SURVEY, wide: true,
    thead: `<tr><th>Market</th><th>Class</th>${COLUMNS.map(c => `<th>${escapeHtml(c.label)}</th>`).join('')}</tr>`,
    tbody: tbody || '<tr><td colspan="99">No figures in this edition.</td></tr>',
    tfoot: tbody ? `<tfoot><tr class="cr-footnote"><td colspan="${2 + COLUMNS.length}">${escapeHtml(EDITION_NOTE)}</td></tr></tfoot>` : '',
  });
  const tsv = [
    ['Market', 'Class', ...COLUMNS.map(c => c.label)].join('\t'),
    ...table.rows.map(r => [cityLabel(r.geo), r.label, ...COLUMNS.map(c => fmt(r.cells[c.metric], c.fmt))].join('\t')),
    EDITION_NOTE,
  ].join('\n');
  wireTableCard(card, { id, tsv, logTag: '[newmark png]' });
}

// --- Excel (data) -------------------------------------------------------------------

async function exportData() {
  if (!ui?.data || !hasRates()) return;
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const edition = ui.$edition.value;
  const frac = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 1e4) / 1e6);
  for (const t of TYPES) {
    const table = editionTable(ui.idx, t.key, edition);
    if (!table.rows.length) continue;
    const ws = wb.addWorksheet(`${t.label} ${edition}`.slice(0, 31));
    ws.addRow([`Canadian ${t.label} Investment Rates — ${editionLabel(edition)}`]).font = { bold: true };
    ws.addRow([`Source: ${SOURCE_SURVEY}`]);
    ws.addRow([]);
    ws.addRow(['Market', 'Class', ...COLUMNS.map(c => c.label)]).font = { bold: true };
    for (const r of table.rows) {
      const row = ws.addRow([cityLabel(r.geo), r.label, ...COLUMNS.map((c) => {
        const v = r.cells[c.metric];
        if (c.fmt === 'pct') return frac(v);
        if (c.fmt === 'trend') return v == null ? null : fmt(v, 'trend');
        return v;
      })]);
      COLUMNS.forEach((c, i) => { if (c.fmt === 'pct') row.getCell(i + 3).numFmt = '0.00%'; });
    }
    ws.addRow([EDITION_NOTE.replace('** =', 'Blank =')]).font = { italic: true };
    ws.getColumn(1).width = 18; ws.getColumn(2).width = 26;
  }
  if (ui.prefs.winnipeg && !ui.$wpg.disabled) {
    const ws = wb.addWorksheet('Winnipeg spreads');
    ws.addRow(['Winnipeg (Colliers) going-in cap minus city (Newmark), basis points; positive = Winnipeg higher']).font = { bold: true };
    ws.addRow([`Source: ${SOURCE_COLLIERS}; ${SOURCE_SURVEY}`]);
    ws.addRow([]);
    ws.addRow(['Property type', 'City', 'Edition', 'Winnipeg cap', 'City cap', 'Spread (bps)']).font = { bold: true };
    const cities = enabled('cities', typeCities(ui.idx));
    for (const t of TYPES) {
      const wpg = colliersWinnipeg(ui.capData, t.key);
      const w = new Map(wpg.map(p => [p.period, p.value]));
      for (const geo of typeCities(ui.idx, t.key)) {
        if (!cities.has(geo)) continue;
        const cityPts = cityAverage(ui.idx, t.key, geo, 'cap_rate');
        const byPeriod = new Map(cityPts.map(p => [p.period, p.value]));
        for (const s of spreadSeries(wpg, cityPts)) {
          const r = ws.addRow([t.label, cityLabel(geo), editionLabel(s.period), frac(w.get(s.period)), frac(byPeriod.get(s.period)), s.value]);
          r.getCell(4).numFmt = '0.00%'; r.getCell(5).numFmt = '0.00%';
        }
      }
    }
    [16, 18, 16, 13, 11, 12].forEach((wd, i) => { ws.getColumn(i + 1).width = wd; });
  }
  const srcById = new Map((ui.data.sources || []).map(s => [s.id, s]));
  const all = wb.addWorksheet('All Newmark figures');
  all.addRow(['Edition', 'Date', 'Market', 'Segment', 'Measure', 'Value', 'Unit', 'Flag', 'Report file', 'Page']).font = { bold: true };
  const obs = ui.data.obs.filter(o => o.publisher === INVESTMENT_PUBLISHER)
    .sort((a, b) => a.date.localeCompare(b.date) || a.geo.localeCompare(b.geo) || a.segment.localeCompare(b.segment) || a.metric.localeCompare(b.metric));
  for (const o of obs) {
    const pct = o.unit === 'pct';
    const r = all.addRow([o.period, o.date, cityLabel(o.geo), o.segment, metricLabel(ui.data, o.metric), pct ? frac(o.value) : o.value,
      o.unit, o.flag || '', srcById.get(o.src)?.file || o.src, o.page]);
    if (pct) r.getCell(6).numFmt = '0.00%';
  }
  [10, 12, 18, 34, 44, 10, 8, 16, 60, 6].forEach((w, i) => { all.getColumn(i + 1).width = w; });
  const notes = (ui.data.commentary || []).filter(c => c.publisher === INVESTMENT_PUBLISHER);
  if (notes.length) {
    const wc = wb.addWorksheet('Commentary');
    wc.addRow(['Edition', 'Page', 'Page title', 'Heading', 'Text (verbatim)']).font = { bold: true };
    for (const c of notes) wc.addRow([c.period, c.page, c.title, c.heading, c.text]).getCell(5).alignment = { wrapText: true, vertical: 'top' };
    [9, 6, 40, 14, 110].forEach((w, i) => { wc.getColumn(i + 1).width = w; });
  }
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Newmark_Canada_${edition}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
