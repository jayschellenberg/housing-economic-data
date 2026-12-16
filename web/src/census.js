/*
 * Census Profile view — Population & Dwelling Trends (2006–2021) plus a 2021
 * Demographics comparison (subject vs a comparison area vs Manitoba), for every
 * Manitoba geography (province / CMA-CA / census division / municipality) and
 * the City-of-Winnipeg virtual geographies (Community Area / Cluster /
 * Neighbourhood). This is the web port of the MBCensusData Shiny app / Excel
 * report; data is pre-built by r/12_census_profile.R into
 * web/public/data/housing/census_profile.json.
 *
 * Tables mirror the appraisal report layout exactly; two charts per section are
 * rendered as Observable Plot cards so the tab-level "Download Word/Excel
 * (charts)" buttons (wired in main.js) capture them.
 */

import * as Plot from '@observablehq/plot';
import { themed, gridMarks, frameMark, mirrorYMarks, MIRROR_Y_MARGIN, PALETTE, plotFitted, GRID_STROKE, GRID_DASHARRAY, yearTipMarks, BAR_TIP } from './plot-theme.js';
import { populationGrowth, formatGrowth, centreOnBand } from './census-growth.js';
import { downloadCard, mountCardPlot } from './chart.js';
import { mapCard, quantileChoropleth } from './map.js';
import { provinceGeo, hasProvinceGeo } from './geo.js';
import { resolveProvince, rememberProvince } from './prefs.js';
import { escapeHtml } from './escape.js';
import { fInt, fUsd, fDec1, fPctFrac0, fPctFrac1, fPctInt } from './format.js';
import { PROV_LABEL, PROV_ORDER, provOfUid, cleanName } from './geography.js';
import { loadCensusProfile } from './census-profile.js';
import { loadPopulationEstimates } from './population-estimates.js';
import { buildCensusNarrative } from './census-narrative.js';
import { loadCensusIndustry } from './census-industry.js';
import { loadCsdHighways } from './csd-highways.js';
import { loadWpgNbhdContext } from './wpg-nbhd-context.js';
import { AMENITY_GROUPS, classifyServices } from './service-tier.js';

// Geography levels, in dropdown group order.
const LEVEL_GROUPS = [
  { tag: 'PR',          label: 'Province' },
  { tag: 'CMA',         label: 'CMA / CA' },
  { tag: 'CD',          label: 'Census Divisions' },
  { tag: 'CSD',         label: 'Municipalities (CSD)' },
  { tag: 'WPG_CA',      label: 'Winnipeg — Community Areas' },
  { tag: 'WPG_Cluster', label: 'Winnipeg — Clusters' },
  { tag: 'WPG_Nbhd',    label: 'Winnipeg — Neighbourhoods' },
];

// Province scoping for the area cascade — PROV_LABEL/PROV_ORDER/provOfUid come
// from ./geography.js. `provOf` adapts the shared uid helper to a region object.
const provOf = (r) => provOfUid(r.uid);

// Trends table layout (mirrors MBCensusData display_trends). `key` reads from a
// year's trend object; `popchg` is computed; `header` is a section divider.
const TREND_ROWS = [
  { label: 'Population',                key: 'population', fmt: 'int' },
  { label: 'Population % Change',       popchg: true,      fmt: 'pct' },
  { label: 'Total Private Dwellings*',  key: 'households', fmt: 'int' },
  { header: 'Occupied Dwellings by Type*' },
  { label: 'Single-Detached House',     key: 'single_detached', fmt: 'int' },
  { label: 'Apartment (<5 Storeys)',    key: 'apt_lt5',         fmt: 'int' },
  { label: 'Apartment (5+ Storeys)',    key: 'apt_ge5',         fmt: 'int' },
  { label: 'Semi-Detached House',       key: 'semi_detached',   fmt: 'int' },
  { label: 'Row House',                 key: 'row_house',       fmt: 'int' },
  { label: 'Apt or Flat in a Duplex',   key: 'apt_duplex',      fmt: 'int' },
  { label: 'Movable Dwelling',          key: 'movable',         fmt: 'int' },
  { label: 'Other',                     key: 'other_attached',  fmt: 'int' },
];

// Dwelling-type rows used by the trends stacked-bar chart (short labels).
const TYPE_SERIES = [
  ['single_detached', 'Single-detached'], ['apt_lt5', 'Apt <5'],
  ['apt_ge5', 'Apt 5+'], ['semi_detached', 'Semi-detached'],
  ['row_house', 'Row'], ['apt_duplex', 'Duplex'],
  ['movable', 'Movable'], ['other_attached', 'Other'],
];

// Demographics table layout (mirrors MBCensusData display_demographics).
const DEMO_SECTIONS = [
  { header: 'Age Range', rows: [
    { label: 'Total Counted',           key: 'population',   denom: 'population', fmt: 'int' },
    { label: '0 to 14 years',           key: 'age_0_14',     denom: 'population', fmt: 'int' },
    { label: '15 to 64 years',          key: 'age_15_64',    denom: 'population', fmt: 'int' },
    { label: '65 years and over',       key: 'age_65_plus',  denom: 'population', fmt: 'int' },
    { label: 'Median Age of Population', key: 'median_age',  denom: null,         fmt: 'dec1' },
  ]},
  { header: 'Household Size', rows: [
    { label: '1 person',             key: 'hh_size_1',     denom: 'hh_size_total', fmt: 'int' },
    { label: '2 persons',            key: 'hh_size_2',     denom: 'hh_size_total', fmt: 'int' },
    { label: '3 persons',            key: 'hh_size_3',     denom: 'hh_size_total', fmt: 'int' },
    { label: '4 persons',            key: 'hh_size_4',     denom: 'hh_size_total', fmt: 'int' },
    { label: '5 or more persons',    key: 'hh_size_5plus', denom: 'hh_size_total', fmt: 'int' },
    { label: 'Average household size', key: 'avg_hh_size',  denom: null,           fmt: 'dec1' },
  ]},
  { header: 'Occupied Dwellings by Bedrooms (25% Sample)', rows: [
    { label: 'No bedrooms (bachelor)', key: 'bed_0',     denom: 'bed_total', fmt: 'int' },
    { label: '1 bedroom',              key: 'bed_1',     denom: 'bed_total', fmt: 'int' },
    { label: '2 bedrooms',             key: 'bed_2',     denom: 'bed_total', fmt: 'int' },
    { label: '3 bedrooms',             key: 'bed_3',     denom: 'bed_total', fmt: 'int' },
    { label: '4 or more bedrooms',     key: 'bed_4plus', denom: 'bed_total', fmt: 'int' },
  ]},
  { header: 'Age of Dwellings (25% Sample)', rows: [
    { label: '1960 or before', key: 'built_1960',      denom: 'period_total', fmt: 'int' },
    { label: '1961 to 1980',   key: 'built_1961_1980', denom: 'period_total', fmt: 'int' },
    { label: '1981 to 1990',   key: 'built_1981_1990', denom: 'period_total', fmt: 'int' },
    { label: '1991 to 2000',   key: 'built_1991_2000', denom: 'period_total', fmt: 'int' },
    { label: '2001 to 2005',   key: 'built_2001_2005', denom: 'period_total', fmt: 'int' },
    { label: '2006 to 2010',   key: 'built_2006_2010', denom: 'period_total', fmt: 'int' },
    { label: '2011 to 2015',   key: 'built_2011_2015', denom: 'period_total', fmt: 'int' },
    { label: '2016 to 2021',   key: 'built_2016_2021', denom: 'period_total', fmt: 'int' },
  ]},
  { header: 'Dwelling Tenure (25% sample)', rows: [
    { label: 'Owner',  key: 'owner',  denom: 'tenure_total', fmt: 'int' },
    { label: 'Renter', key: 'renter', denom: 'tenure_total', fmt: 'int' },
  ]},
  { header: 'Median Shelter Values/Costs (2020)', rows: [
    { label: 'Median Value of Dwellings',  key: 'median_dwelling_val', denom: null, fmt: 'usd' },
    { label: 'Median Monthly Rental Cost', key: 'median_rent',         denom: null, fmt: 'usd' },
  ]},
  { header: 'Median Income Levels (2020)', rows: [
    { label: 'Median Individual Income', key: 'median_ind_income', denom: null, fmt: 'usd' },
    { label: 'Median Household Income',  key: 'median_hh_income',  denom: null, fmt: 'usd' },
  ]},
  { header: 'Shelter-Cost Stress', rows: [
    { label: 'Tenants spending 30%+ on shelter', key: 'tenant_stir_30', denom: null, fmt: 'stir' },
  ]},
];

// ---- formatters ------------------------------------------------------------
// fInt/fUsd/fDec1 and the percent helpers live in ./format.js. Census rows hold
// FRACTIONS, so the percent columns use fPctFrac0/fPctFrac1 (×100); the shelter
// STIR column is already 0–100 so it uses fPctInt. See format.js for the gotcha.
const fmtVal = (v, kind) => kind === 'usd' ? fUsd(v) : kind === 'dec1' ? fDec1(v)
                          : kind === 'stir' ? fPctInt(v) : fInt(v);

// Census periods offered by the Demographics period selector.
const DEMO_PERIODS = ['2021', '2016', '2011'];

// ---- Map (choropleth) config ----------------------------------------------
// Metrics the Manitoba-municipality choropleth can shade by. `kind` drives the
// value/legend formatting; `renter_share` is derived from renter / tenure_total.
// Ordered to match the Demographics table top-to-bottom (Age Range → Tenure →
// Shelter Values → Income), so the Map-metric picker reads the same as the page.
const MAP_METRICS = [
  { key: 'population',          label: 'Population',              kind: 'int' },
  { key: 'median_age',          label: 'Median age',             kind: 'dec1' },
  { key: 'renter_share',        label: 'Renter share',           kind: 'pct' },
  { key: 'median_dwelling_val', label: 'Median dwelling value',  kind: 'usd' },
  { key: 'median_rent',         label: 'Median monthly rent',    kind: 'usd' },
  { key: 'median_hh_income',    label: 'Median household income', kind: 'usd' },
];

const metricValue = (region, key, period) => {
  const d = demoFor(region, period);
  if (!d) return null;
  if (key === 'renter_share') {
    const r = Number(d.renter), t = Number(d.tenure_total);
    return (Number.isFinite(r) && Number.isFinite(t) && t > 0) ? (r / t) * 100 : null;
  }
  const v = Number(d[key]);           // census suppression is `{}` → Number({}) = NaN → null
  return Number.isFinite(v) ? v : null;
};
const mapLabel = (kind, v) => !Number.isFinite(v) ? 'No data'
  : kind === 'usd'  ? `$${Math.round(v).toLocaleString()}`
  : kind === 'pct'  ? `${v.toFixed(1)}%`
  : kind === 'dec1' ? v.toFixed(1)
  : Math.round(v).toLocaleString();
const mapCompact = (kind, v) => !Number.isFinite(v) ? '**'
  : kind === 'usd'  ? (Math.abs(v) >= 1000 ? `$${Math.round(v / 1000)}k` : `$${Math.round(v)}`)
  : kind === 'pct'  ? `${Math.round(v)}%`
  : kind === 'dec1' ? v.toFixed(1)
  : (Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : String(Math.round(v)));


// Read a region's demographics object for a given census period. The rebuilt
// data keys `demo` by year ({ "2021": {…}, "2016": {…}, "2011": {…} }); the
// current (pre-rebuild) file ships a single flat object that represents 2021.
// Handle both so the tab keeps working until r/12_census_profile.R is re-run.
function demoFor(region, period) {
  const d = region && region.demo;
  if (!d) return null;
  const yearKeyed = ['2006', '2011', '2016', '2021'].some(y => Object.prototype.hasOwnProperty.call(d, y));
  if (yearKeyed) return d[period] || null;
  return period === '2021' ? d : null;   // legacy flat shape = 2021 only
}

export async function initCensus() {
  const $area    = [1, 2, 3].map(i => document.getElementById(`census-area${i}`));
  const $prov    = [1, 2, 3].map(i => document.getElementById(`census-prov${i}`));
  const $period  = document.getElementById('census-period');
  const $headline = document.getElementById('census-headline');
  const $narr     = document.getElementById('census-narrative');
  const $charts   = document.getElementById('census-chart-grid');
  const $tables   = document.getElementById('census-tables');
  if (!$area[0] || !$tables) return;

  // Sidebar jump link. The URL hash routes tabs, so scroll instead of
  // following the anchor.
  document.getElementById('census-jump-narrative')?.addEventListener('click', (e) => {
    e.preventDefault();
    $narr?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // popEst (annual-estimates chart), industry and highways (narrative
  // paragraphs) are optional garnish — census profile data is the hard
  // requirement, so a missing file for any of them must not block init.
  const [data, popEst, industry, highways, wpgContext] = await Promise.all([
    loadCensusProfile(), loadPopulationEstimates(), loadCensusIndustry(), loadCsdHighways(), loadWpgNbhdContext()]);
  if (!data || !Array.isArray(data.regions)) {
    $tables.innerHTML = '<p class="text-sm text-red-700">Census profile data not found. Run r/12_census_profile.R.</p>';
    return;
  }

  // Clean cancensus type codes for display (see cleanName in ./geography.js).
  for (const r of data.regions) r.name = cleanName(r.name, r.level);

  const years  = (data.censusYears || []).map(String);
  const byUid  = new Map(data.regions.map(r => [r.uid, r]));

  // Province + area cascade for each of the three pickers. The area <select> is
  // grouped by level (optgroups) but scoped to the chosen province, so the
  // ~1,400 SK/AB/BC municipalities only appear under their own province rather
  // than swamping one flat list. Manitoba additionally carries the Winnipeg
  // virtual geographies.
  const provsPresent = PROV_ORDER.filter(p => data.regions.some(r => provOf(r) === p));
  const fillProv = (sel, prov) => {
    sel.innerHTML = provsPresent
      .map(p => `<option value="${p}">${escapeHtml(PROV_LABEL[p] || p)}</option>`).join('');
    sel.value = prov;
  };
  const fillArea = (sel, prov, defaultUid) => {
    const opt = (r) => `<option value="${escapeHtml(r.uid)}">${escapeHtml(r.name)}</option>`;
    sel.innerHTML = LEVEL_GROUPS.map(g => {
      const arr = data.regions.filter(r => r.level === g.tag && provOf(r) === prov)
        .sort((a, b) => a.name.localeCompare(b.name));
      return arr.length ? `<optgroup label="${escapeHtml(g.label)}">${arr.map(opt).join('')}</optgroup>` : '';
    }).join('');
    if (defaultUid && data.regions.some(r => r.uid === defaultUid && provOf(r) === prov)) sel.value = defaultUid;
  };

  // Defaults mirror the old subject / comparison / Manitoba layout while leaving
  // all three pickers free: Area 1 = first Winnipeg cluster if the rebuilt data
  // has them, else RM of Springfield (the sample report) / first MB CSD; Area 2 =
  // Winnipeg CMA; Area 3 = Manitoba (PR). All three start scoped to Manitoba.
  const manitoba    = data.regions.find(r => r.level === 'PR' && r.uid === '46');
  const wpgCma      = data.regions.find(r => r.level === 'CMA' && /^winnipeg/i.test(r.name));
  const firstCsd    = data.regions.find(r => r.level === 'CSD' && provOf(r) === '46');
  const firstClust  = data.regions.filter(r => r.level === 'WPG_Cluster')
    .sort((a, b) => a.name.localeCompare(b.name))[0];
  const area1Def = firstClust?.uid || (byUid.has('4612047') ? '4612047' : firstCsd?.uid);
  const areaDefs = [area1Def, wpgCma?.uid, manitoba?.uid];
  // Area 1 (the subject) opens on the shared "home" province; the two comparison
  // pickers stay on Manitoba. Non-MB home → area defaults fall back to the first
  // area in that province (the MB-specific uids above simply won't match).
  const startProv = resolveProvince(provsPresent);
  $prov.forEach((psel, i) => {
    const prov = i === 0 ? startProv : '46';
    fillProv(psel, prov); fillArea($area[i], prov, areaDefs[i]);
  });
  if ($period && !DEMO_PERIODS.includes($period.value)) $period.value = '2021';

  // ---- Map: Manitoba municipality choropleth that drives Area 1 ------------
  // Shown only when Area 1's province is Manitoba (the level the PoC ships
  // boundaries for) and the boundary file loaded. A metric picker sits above it.
  const $mapHost = document.getElementById('census-map');
  let censusMap = null, $mapMetric = null, censusMapToken = 0;
  if ($mapHost) {
    const controls = document.createElement('div');
    controls.className = 'census-map-controls';
    controls.innerHTML = `<label for="census-map-metric" class="text-sm text-neutral-600">Map metric:</label>
      <select id="census-map-metric" class="border border-neutral-300 rounded px-2 py-1 text-sm">
        ${MAP_METRICS.map(m => `<option value="${m.key}">${escapeHtml(m.label)}</option>`).join('')}
      </select>`;
    $mapHost.appendChild(controls);
    $mapMetric = controls.querySelector('#census-map-metric');
    censusMap = mapCard($mapHost);
    $mapMetric.addEventListener('change', renderCensusMap);
  }

  async function renderCensusMap() {
    if (!censusMap) return;
    const prov = $prov[0]?.value;
    if (!prov || !hasProvinceGeo(prov)) { censusMap.card.style.display = 'none'; return; }
    const token = ++censusMapToken;
    const geojson = await provinceGeo(prov, 'csd');
    if (token !== censusMapToken) return;           // a newer render superseded this one
    if (!geojson) { censusMap.card.style.display = 'none'; return; }
    censusMap.card.style.display = '';
    const provName = PROV_LABEL[prov] || '';
    const metric = MAP_METRICS.find(m => m.key === $mapMetric.value) || MAP_METRICS[0];
    const period = $period?.value || '2021';
    const entries = [];
    for (const r of data.regions) {
      if (r.level !== 'CSD' || provOf(r) !== prov) continue;
      entries.push({ uid: r.uid, name: r.name, value: metricValue(r, metric.key, period) });
    }
    const { values, legend } = quantileChoropleth(entries, {
      label:   (v) => mapLabel(metric.kind, v),
      compact: (v) => mapCompact(metric.kind, v),
    });
    const selId = byUid.get($area[0].value)?.level === 'CSD' ? $area[0].value : null;
    censusMap.render({
      geojson, values, selectedId: selId,
      onSelect: (id) => {
        if (!byUid.has(id)) return;
        fillProv($prov[0], prov);           // ensure Area 1 province matches the map
        fillArea($area[0], prov, id);       // scope Area 1 list + select the clicked CSD
        render();
      },
      title: `${provName} municipalities — ${metric.label.toLowerCase()} (${period} Census)`,
      sub: 'Click a municipality to set it as Area 1 (subject).',
      source: 'Boundaries: Statistics Canada 2021 (OGL–Canada) · Data: StatsCan Census',
      legend,
      filename: `census_map_${provName}_${metric.key}_${period}.png`.replace(/\s+/g, '-'),
    });
  }

  // Ensure the two table containers exist before the first render.
  $tables.innerHTML = '<section class="cmhc-table-block" id="census-trends"></section>' +
                      '<section class="cmhc-table-block" id="census-demo"></section>';

  let lastTrendTables = [];
  let lastDemoTable   = null;

  function render() {
    renderCensusMap();
    const period = $period?.value || '2021';
    // The three chosen areas, de-duped (picking the same area twice collapses
    // it rather than repeating a table/column).
    const cols = [];
    for (const sel of $area) {
      const r = byUid.get(sel.value);
      if (r && !cols.some(c => c.uid === r.uid)) cols.push(r);
    }
    if (!cols.length) return;
    const subject = cols[0];

    renderHeadline(subject, period);
    renderNarrative(subject, cols.slice(1), period);
    renderServices(subject);
    renderCharts(subject, cols, period);
    // Trends for Area 1 only — the same table once per area repeated the
    // page (Jason, 2026-10-21); the demographics table still compares all three.
    lastTrendTables = renderTrends([subject]);
    lastDemoTable   = renderDemographics(cols, period);
  }

  // ---- Headline -----------------------------------------------------------
  function renderHeadline(subject, period) {
    const t = subject.trends || {};
    const demo = demoFor(subject, period);
    const trendY = years.filter(y => t[y]?.population != null);
    const lastY  = trendY[trendY.length - 1];
    const prevY  = trendY[trendY.length - 2];
    // Prefer the selected period's population; fall back to the latest census
    // the area has trend data for (Winnipeg areas only carry 2021).
    const pop     = demo?.population ?? (lastY ? t[lastY].population : null);
    const popYear = demo?.population != null ? period : lastY;
    let chg = '';
    if (lastY && prevY && t[prevY].population) {
      const d = (t[lastY].population - t[prevY].population) / t[prevY].population * 100;
      chg = ` <span>(${d >= 0 ? '+' : ''}${d.toFixed(1)}% ${prevY}→${lastY})</span>`;
    }
    $headline.innerHTML = `
      <div class="cmhc-hsk-title">${escapeHtml(subject.name)} — census profile</div>
      <div class="cmhc-hsk-stats">
        <span><strong>${pop == null ? '—' : pop.toLocaleString()}</strong> population (${popYear || '—'})${chg}</span>
        <span><strong>${fInt(demo?.households)}</strong> private dwellings (${escapeHtml(period)})</span>
      </div>`;
  }

  // ---- Community-profile narrative ----------------------------------------
  // Area 1 read against Areas 2/3 as benchmarks, in selection order. The blocks
  // render on screen and go unchanged to the Word export, RTB-style; the
  // supporting-figures table sits beneath the prose it interprets.
  let lastNarrative = null;
  let lastNarrativeArgs = null;
  function renderNarrative(subject, others, period) {
    if (!$narr) return;
    const benchmarks = others;   // selection order (Area 2, then 3) for prose and tables
    lastNarrativeArgs = { subject, others, period };
    const nar = buildCensusNarrative({ subject, benchmarks, years, period, industry, highways, wpgContext,
                                       services: subject.level === 'CSD' ? loadServices(subject.uid) : null });
    lastNarrative = nar;

    let body = '', inList = false;
    for (const b of nar.blocks) {
      if (b.type === 'bullet') {
        if (!inList) { body += '<ul class="list-disc pl-6 mb-2 space-y-0.5">'; inList = true; }
        body += `<li>${escapeHtml(b.text)}</li>`;
        continue;
      }
      if (inList) { body += '</ul>'; inList = false; }
      if (b.type === 'heading') body += `<h4 class="font-semibold mt-3 mb-1">${escapeHtml(b.text)}</h4>`;
      else if (b.type === 'para') body += `<p class="mb-2">${escapeHtml(b.text)}</p>`;
    }
    if (inList) body += '</ul>';

    const tableHtml = [nar.table, nar.industryTable].filter(Boolean).map(tbl => `
      <div class="cmhc-table-title mt-3">${escapeHtml(tbl.title)}</div>
      <table class="cmhc-table">
        <thead><tr><th></th>${tbl.columns.map(c => `<th>${escapeHtml(c)}</th>`).join('')}</tr></thead>
        <tbody>${tbl.rows.map(r => `<tr><td>${escapeHtml(r.area)}</td>${r.values.map(v => `<td>${escapeHtml(v)}</td>`).join('')}</tr>`).join('')}</tbody>
      </table>${tbl.note ? `<p class="text-sm mt-1 rounded border border-amber-300 bg-amber-50 text-amber-900 px-2 py-1">${escapeHtml(tbl.note)}</p>` : ''}`).join('');

    $narr.innerHTML = `
      <section class="cmhc-table-block">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <div class="cmhc-table-title">Community profile — narrative (${escapeHtml(subject.name)})</div>
          <button id="census-narrative-docx" type="button"
            class="text-sm bg-accent-500 hover:bg-accent-600 text-white rounded px-3 py-1.5">Download Word (narrative)</button>
        </div>
        <div class="text-sm text-neutral-800 leading-relaxed mt-2 max-w-3xl">${body}</div>
        ${tableHtml}
        <p class="text-xs text-neutral-500 mt-2">Auto-written from the census figures above, in general terms; the tables carry the numbers. Areas 2 and 3 serve as the benchmarks. Growth is read from the annual rate over the census span; incomes, values and rents use broad bands ("below", "broadly in line with"…) so the wording reads the same across reports.${
          nar.industryTable ? ' Industry shares are of the labour force aged 15+ (NAICS sectors).' : ''}${
          highways && subject.level === 'CSD' ? ' Highways: Manitoba Road Network 2023; the Winnipeg distance is straight-line from the main town (OpenStreetMap; named when it differs from the municipality) to the city limits, rounded to 5 km, not driving distance.' : ''}${
          wpgContext && subject.level.startsWith('WPG_') ? ' Location: City of Winnipeg neighbourhood boundaries and road network, OpenStreetMap rivers and rail (© OpenStreetMap contributors), and a curated list of major streets; downtown distance is from Portage and Main, straight-line. Land use: City of Winnipeg zoning by-law parcels (current zoning — the permitted use, not a land-use survey). Development plan: OurWinnipeg / Complete Communities urban structure (City of Winnipeg). Housing vintage: City of Winnipeg assessment roll, middle half of houses, duplexes, row housing and condos by year built (rental apartment blocks have no year built on the roll). Schools and hospitals: OpenStreetMap (© OpenStreetMap contributors); hospital distance is straight-line. Recent development: City of Winnipeg building permits issued in the last five years (dwelling units created and lost), against 2021 census households.' : ''} Laid out under the area-narrative headings (Location; Governmental, Social and Economic, Environmental forces; Demographic and Housing Overview, which introduces the census table; Land Use and Life Cycle; Conclusion), with Assumptions, Sources and Data gaps for the work-file. Growth, age, incomes, values and rents are left to the table. Edit freely after download; the Data gaps and the conclusion are left for local knowledge.</p>
      </section>`;

    $narr.querySelector('#census-narrative-docx')?.addEventListener('click', async () => {
      if (!lastNarrative) return;
      const { exportNarrativeToWord } = await import('./word-export.js');
      // exportNarrativeToWord has no bullet type — "•"-prefixed paragraphs
      // survive in Word (same workaround as rtb.js).
      const wblocks = lastNarrative.blocks.map(b => b.type === 'bullet' ? { type: 'para', text: `•  ${b.text}` } : b);
      wblocks.push({ type: 'heading', text: 'Supporting figures' }, { type: 'table', table: lastNarrative.table });
      if (lastNarrative.table.note) wblocks.push({ type: 'para', text: lastNarrative.table.note });
      if (lastNarrative.industryTable)
        wblocks.push({ type: 'heading', text: 'Labour force by industry' }, { type: 'table', table: lastNarrative.industryTable });
      const slug = subject.name.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
      await exportNarrativeToWord(wblocks, {
        filename: `Community_Profile_${slug}_${period}.docx`,
        description: `${subject.name} — community profile (Census ${period})`,
      });
    });
  }

  // ---- Local inputs: major employers + services checklist ----------------
  // Manual input for the narrative's "Services and amenities" paragraph —
  // rural POI data is too patchy to automate, so the appraiser ticks what the
  // municipality has and the rubric makes the full/limited-service call.
  // Stored per municipality in this browser only (localStorage).
  const $svc = document.getElementById('census-services');
  const SVC_KEY = (uid) => `censusServices:${uid}`;
  function loadServices(uid) {
    try { return JSON.parse(localStorage.getItem(SVC_KEY(uid))) || { checked: [], nearest: null }; }
    catch { return { checked: [], nearest: null }; }
  }
  function saveServices(uid, v) {
    try { localStorage.setItem(SVC_KEY(uid), JSON.stringify(v)); } catch { /* private mode etc. */ }
  }

  function renderServices(subject) {
    if (!$svc) return;
    if (subject.level !== 'CSD') { $svc.innerHTML = ''; return; }
    const st = loadServices(subject.uid);
    const checked = new Set(st.checked);
    // Latest census population — the regional-centre test needs 5,000+.
    const pop = (() => {
      const t = subject.trends || {};
      const y = Object.keys(t).filter(k => t[k]?.population > 0).sort().pop();
      return y ? t[y].population : null;
    })();
    const { tier, missing } = classifyServices(checked, { pop });
    const groups = AMENITY_GROUPS.map(g => `
      <fieldset class="min-w-0"><legend class="text-xs font-semibold text-neutral-500 uppercase tracking-wider mb-1">${escapeHtml(g.group)}</legend>
        ${g.items.map(a => `<label class="flex items-center gap-1.5 text-sm"><input type="checkbox" data-key="${escapeHtml(a.key)}" ${checked.has(a.key) ? 'checked' : ''}/> ${escapeHtml(a.label)}</label>`).join('')}
      </fieldset>`).join('');
    $svc.innerHTML = `
      <section class="cmhc-table-block">
        <div class="cmhc-table-title">Local inputs — ${escapeHtml(subject.name)}</div>
        <p class="text-xs text-neutral-500 mt-1 mb-2">Local knowledge the census can't supply. Saved in this browser per municipality.</p>
        <label class="block text-sm mb-3">Major local employers <span class="text-neutral-500">(one per line or comma-separated; added to the "Local economy" paragraph)</span>
          <textarea id="census-svc-employers" rows="2" placeholder="e.g. district hospital, school division, processing plant" class="mt-1 w-full border border-neutral-300 rounded px-2 py-1">${escapeHtml((st.employers || []).join('\n'))}</textarea></label>
        <div class="text-sm font-semibold mb-1">Services checklist <span class="font-normal text-neutral-500">— full-service = all four; a regional centre also has a hospital and 5,000+ people. Writes the "Services and amenities" paragraph</span></div>
        <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-2">${groups}</div>
        <div class="flex flex-wrap items-center gap-2 mt-3 text-sm">
          <label>Nearest larger centre: <input id="census-svc-nearest" type="text" value="${escapeHtml(st.nearest?.name || '')}" placeholder="e.g. Steinbach" class="border border-neutral-300 rounded px-2 py-0.5 w-40"/></label>
          <label>km: <input id="census-svc-km" type="number" min="0" step="1" value="${st.nearest?.km ?? ''}" class="border border-neutral-300 rounded px-2 py-0.5 w-20"/></label>
          <button id="census-svc-clear" type="button" class="text-accent-600 hover:underline">Clear</button>
        </div>
        <p class="text-sm mt-2"><strong>Rubric call:</strong> ${escapeHtml(tier.label)}${
          missing.length ? ` <span class="text-neutral-500">— next tier needs ${escapeHtml(missing.join('; '))}</span>` : ''}</p>
      </section>`;

    const persist = () => {
      const v = {
        checked: [...$svc.querySelectorAll('input[type=checkbox]:checked')].map(el => el.dataset.key),
        nearest: (() => {
          const name = $svc.querySelector('#census-svc-nearest').value.trim();
          const km = Number($svc.querySelector('#census-svc-km').value);
          return name ? { name, km: Number.isFinite(km) && km > 0 ? km : null } : null;
        })(),
        employers: $svc.querySelector('#census-svc-employers').value
          .split(/[\n,;]+/).map(x => x.trim()).filter(Boolean),
      };
      saveServices(subject.uid, v);
      // Re-render the narrative only; the checklist keeps its own DOM/focus
      // except for the rubric-call line, which needs the new classification.
      if (lastNarrativeArgs) renderNarrative(lastNarrativeArgs.subject, lastNarrativeArgs.others, lastNarrativeArgs.period);
      const { tier: t2, missing: m2 } = classifyServices(v.checked, { pop });
      $svc.querySelector('p.text-sm.mt-2').innerHTML = `<strong>Rubric call:</strong> ${escapeHtml(t2.label)}${
        m2.length ? ` <span class="text-neutral-500">— next tier needs ${escapeHtml(m2.join('; '))}</span>` : ''}`;
    };
    $svc.querySelectorAll('input[type=checkbox]').forEach(el => el.addEventListener('change', persist));
    $svc.querySelector('#census-svc-nearest').addEventListener('change', persist);
    $svc.querySelector('#census-svc-km').addEventListener('change', persist);
    $svc.querySelector('#census-svc-employers').addEventListener('change', persist);
    $svc.querySelector('#census-svc-clear').addEventListener('click', () => {
      saveServices(subject.uid, { checked: [], nearest: null, employers: [] });
      renderServices(subject);
      if (lastNarrativeArgs) renderNarrative(lastNarrativeArgs.subject, lastNarrativeArgs.others, lastNarrativeArgs.period);
    });
  }

  // ---- Trends table (Area 1) ----------------------------------------------
  function renderTrends(cols) {
    const models = [];
    // Skip areas with no multi-census trend data (SK/AB/BC municipalities carry
    // demographics only) so they don't render an all-blank Trends table.
    const html = cols.filter(c => Object.keys(c.trends || {}).length).map(subject => {
      const { tableHtml, model } = trendTableFor(subject);
      models.push(model);
      return tableHtml;
    }).join('');
    $tables.querySelector('#census-trends').innerHTML = html ||
      '<p class="text-sm text-neutral-600">No multi-census population &amp; dwelling trends for Area 1. Municipalities (CSDs) outside Manitoba currently carry demographics only — pick a province, CMA/CA or census division for trend history.</p>';
    return models;
  }

  // Build one Population & Dwelling Trends table (all censuses) for an area,
  // returning both the HTML and the export model.
  function trendTableFor(subject) {
    const t = subject.trends || {};
    const pop = (y) => t[y]?.population;
    const cell = (row, y) => {
      if (row.popchg) {
        const i = years.indexOf(y);
        if (i <= 0) return '';
        const prev = pop(years[i - 1]), cur = pop(y);
        return (prev && cur != null) ? fPctFrac1((cur - prev) / prev) : '';
      }
      return fmtVal(t[y]?.[row.key], row.fmt);
    };

    let body = '';
    for (const row of TREND_ROWS) {
      if (row.header) {
        body += `<tr><td colspan="${years.length + 1}" style="font-weight:600;background:#f3f4f6">${escapeHtml(row.header)}</td></tr>`;
        continue;
      }
      body += `<tr><td>${escapeHtml(row.label)}</td>${years.map(y => `<td>${cell(row, y)}</td>`).join('')}</tr>`;
    }
    const tableHtml = `
      <div class="cmhc-table-title">Population &amp; Dwelling Trends — ${escapeHtml(subject.name)}</div>
      <table class="cmhc-table">
        <thead><tr><th></th>${years.map(y => `<th>${y}</th>`).join('')}</tr></thead>
        <tbody>${body}</tbody>
      </table>
      <p class="text-xs text-neutral-500 mt-1 mb-3">* Occupied by usual residents.${(() => {
        const isWpg = subject.level.startsWith('WPG_');
        if (!isWpg) return '';
        const nYears = years.filter(y => t[y]?.population != null).length;
        return nYears <= 1
          ? ' Shown for 2021 only — earlier censuses use different dissemination-area boundaries for this Winnipeg geography.'
          : ' Pre-2021 Winnipeg figures are from City of Winnipeg census profiles (custom tabulation); 2021 is from CensusMapper, so a 2016→2021 step can be partly a source difference.';
      })()}</p>`;

    const rows = TREND_ROWS.map(row => row.header
      ? { area: row.header, values: years.map(() => '') }
      : { area: row.label, values: years.map(y => cell(row, y)) });
    return { tableHtml, model: { title: `Population & Dwelling Trends — ${subject.name}`, columns: years.slice(), rows } };
  }

  // ---- Demographics comparison table --------------------------------------
  function renderDemographics(cols, period) {
    const val = (r, key) => demoFor(r, period)?.[key];
    const amt = (r, row) => fmtVal(val(r, row.key), row.fmt);
    const pct = (r, row) => {
      if (!row.denom) return '';                          // row has no % (e.g. averages) — leave blank
      const d = val(r, row.denom), v = val(r, row.key);
      return (d && v != null) ? fPctFrac0(v / d) : '**';      // % row but no data for this area → "**"
    };

    // Income/shelter section headers carry the income reference year, which is
    // the census year minus one (2021→2020, 2016→2015, 2011→2010) — rewrite the
    // hardcoded "(2020)" so earlier periods aren't mislabelled.
    const refYear = { '2021': '2020', '2016': '2015', '2011': '2010' }[period] || period;
    // Drop any row with no Amount for this period across every chosen area, then
    // drop any section left with no rows.
    const rowHasData = (row) => cols.some(r => amt(r, row) !== '');
    const sections = DEMO_SECTIONS
      .map(sec => ({ header: sec.header.replace('(2020)', `(${refYear})`), rows: sec.rows.filter(rowHasData) }))
      .filter(sec => sec.rows.length);

    const nCols = 1 + cols.length * 2;
    let body = '';
    for (const sec of sections) {
      body += `<tr><td colspan="${nCols}" style="font-weight:600;background:#f3f4f6">${escapeHtml(sec.header)}</td></tr>`;
      for (const row of sec.rows) {
        body += `<tr><td>${escapeHtml(row.label)}</td>` +
          cols.map(r => `<td>${amt(r, row)}</td><td>${pct(r, row)}</td>`).join('') + '</tr>';
      }
    }
    const regionHead = cols.map(r => `<th colspan="2">${escapeHtml(r.name)}</th>`).join('');
    const subHead    = cols.map(() => '<th>Amount</th><th>%</th>').join('');
    // Areas with no demographics for the chosen period (e.g. a Winnipeg cluster
    // when 2016/2011 is selected, or any area before the data rebuild).
    const noData = cols.filter(r => !demoFor(r, period)).map(r => r.name);
    const note = (period !== '2021' || noData.length) ? `
      <p class="text-xs text-neutral-500 mt-1">Demographics shown for ${escapeHtml(period)}.${
        period !== '2021' ? ' 2016/2011 are best-effort — rows whose fields differ across censuses (period-of-construction, income) are omitted.' : ''}${
        noData.length ? ` No ${escapeHtml(period)} demographics for: ${escapeHtml(noData.join(', '))}.` : ''}</p>` : '';
    const tableHtml = sections.length
      ? `<table class="cmhc-table">
          <thead>
            <tr><th></th>${regionHead}</tr>
            <tr><th>Category</th>${subHead}</tr>
          </thead>
          <tbody>${body}</tbody>
        </table>`
      : `<p class="text-sm text-neutral-600">No demographics available for ${escapeHtml(period)} for the selected areas.</p>`;
    $tables.querySelector('#census-demo').innerHTML = `
      <div class="cmhc-table-title">Demographics (${escapeHtml(period)}) — ${cols.map(r => escapeHtml(r.name)).join(' vs ')}</div>
      ${tableHtml}${note}`;

    // Export model mirrors the visible table — omitted rows/sections excluded.
    const columns = cols.flatMap(r => [r.name, '%']);
    const rows = [];
    for (const sec of sections) {
      rows.push({ area: sec.header, values: columns.map(() => '') });
      for (const row of sec.rows)
        rows.push({ area: row.label, values: cols.flatMap(r => [amt(r, row), pct(r, row)]) });
    }
    return { title: `Demographics (${period}) — ${cols.map(r => r.name).join(' vs ')}`, columns, rows };
  }

  // ---- Charts -------------------------------------------------------------
  function renderCharts(subject, cols, period) {
    $charts.replaceChildren();
    const t = subject.trends || {};
    const regionNames = cols.map(r => r.name);
    // Time-series charts stop at the selected census period — picking 2016
    // shows 2006/2011/2016 but not 2021.
    const shownYears = years.filter(y => Number(y) <= Number(period));

    // 1. Population trend — one line per chosen area, up to the selected census.
    const popRows = [];
    for (const r of cols) {
      const tr = r.trends || {};
      // A zero population is a census where the area had no figures (Thompson
      // (CA) has none for 2006/2011), not an empty town — plotting it drew a
      // false line along the floor.
      for (const y of shownYears) if (tr[y]?.population > 0)
        popRows.push({ region: r.name, year: +y, value: tr[y].population });
    }
    if (popRows.length) {
      // Fit the x-axis to the census years actually present across the selected
      // areas (within the period cap) — so an area that only has 2016+2021
      // (e.g. SK/AB) doesn't render an empty 2006–2011 stretch.
      const yrs = [...new Set(popRows.map(d => d.year))].sort((a, b) => a - b);
      const loY = Math.min(...yrs), hiY = Math.max(...yrs);
      const maxV = Math.max(...popRows.map(d => d.value));
      // Only legend the areas that actually have a trend line (SK/AB/BC
      // municipalities have no trends), but keep each area's colour aligned with
      // the demographic charts by indexing PALETTE off the full area order.
      const popRegions = regionNames.filter(n => popRows.some(d => d.region === n));
      const popRange = popRegions.map(n => PALETTE[regionNames.indexOf(n) % PALETTE.length]);
      const svg = (width, height) => plotFitted(themed({
        width, height,
        marginRight: MIRROR_Y_MARGIN,
        marginBottom: 52,
        x: { domain: [loY - 0.5, hiY + 0.5], ticks: yrs, tickFormat: 'd', label: 'Year', labelOffset: 42 },
        y: { label: null, tickFormat: v => Number(v).toLocaleString(), domain: [0, maxV * 1.12] },
        color: { domain: popRegions, range: popRange, legend: popRegions.length > 1 },
        marks: [
          ...gridMarks(),
          ...mirrorYMarks(v => Number(v).toLocaleString(), { label: 'Population', labelOffset: 72 }),
          Plot.lineY(popRows, { x: 'year', y: 'value', stroke: 'region', strokeWidth: 1.8 }),
          Plot.dot(popRows,  { x: 'year', y: 'value', fill: 'region', r: 3 }),
          frameMark(),
          ...yearTipMarks(popRows, { z: 'region', format: v => Number(v).toLocaleString(), order: popRegions }),
        ],
      }));
      appendCard('Population trend', `${loY}–${hiY} — ${regionNames.join(' vs ')}`, svg);

      // 1a. Population growth — % change over each census period, one bar per
      // area. On the trend chart a small town is a flat line along the floor
      // beside Winnipeg and Manitoba (Thompson, Jason 2026-10-21); as rates the
      // areas compare on the same footing.
      const growth = populationGrowth(popRows, popRegions);
      if (growth.length) {
        const periods = [...new Set(growth.map(d => d.period))].sort();
        const lo = Math.min(0, ...growth.map(d => d.value));
        const hi = Math.max(0, ...growth.map(d => d.value));
        const pad = Math.max((hi - lo) * 0.15, 0.5);
        const growthSvg = (width, height) => plotFitted(themed({
          width, height,
          marginBottom: 34,
          fx: { label: null, domain: periods },
          x: { axis: null, label: null, domain: popRegions },
          y: { label: '% change', tickFormat: v => `${v}%`, domain: [lo < 0 ? lo - pad : 0, hi + pad] },
          color: { domain: popRegions, range: popRange, legend: popRegions.length > 1 },
          marks: [
            Plot.gridY({ stroke: GRID_STROKE, strokeDasharray: GRID_DASHARRAY }),
            Plot.ruleY([0], { stroke: '#52525b', strokeWidth: 0.8 }),
            Plot.barY(growth, { fx: 'period', x: 'region', y: 'value', fill: 'region',
                                title: d => `${d.region} · ${d.period}: ${formatGrowth(d.value)}`, ...BAR_TIP }),
            // The rate on each bar, centred on it: above a rise, below a fall.
            ...[[d => d.value >= 0, 'bottom', -3], [d => d.value < 0, 'top', 3]].map(([keep, lineAnchor, dy]) =>
              Plot.text(growth.filter(keep), {
                fx: 'period', x: 'region', y: 'value', text: d => formatGrowth(d.value),
                lineAnchor, dy, fontSize: 10.5, fill: '#3f3f46', render: centreOnBand,
              })),
            frameMark(),
          ],
        }));
        appendCard('Population growth',
          `% change over each census period — ${popRegions.join(' vs ')}`, growthSvg);
      }
    }

    // 1b. Population — ANNUAL estimates (StatsCan July 1 estimates, 2021
    // boundaries): the between-censuses trend the 5-yearly chart above can't
    // show. Only provinces + municipalities carry estimates — areas without an
    // entry (CMAs, CDs, Winnipeg virtual geos) simply contribute no line, and
    // the card is skipped entirely when no selected area has one. Deliberately
    // NOT capped to the selected census period: the annual series is about the
    // current trajectory.
    if (popEst?.series) {
      const estRows = [];
      for (const r of cols) {
        for (const [y, v] of popEst.series[r.uid] || []) {
          if (Number.isFinite(v)) estRows.push({ region: r.name, year: y, value: v });
        }
      }
      if (estRows.length) {
        const loY = Math.min(...estRows.map(d => d.year));
        const hiY = Math.max(...estRows.map(d => d.year));
        const maxV = Math.max(...estRows.map(d => d.value));
        const estRegions = regionNames.filter(n => estRows.some(d => d.region === n));
        const estRange = estRegions.map(n => PALETTE[regionNames.indexOf(n) % PALETTE.length]);
        const svg = (width, height) => plotFitted(themed({
          width, height,
          marginRight: MIRROR_Y_MARGIN,
          marginBottom: 52,
          x: { domain: [loY - 0.5, hiY + 0.5], tickFormat: 'd', label: 'Year', labelOffset: 42 },
          y: { label: null, tickFormat: v => Number(v).toLocaleString(), domain: [0, maxV * 1.12] },
          color: { domain: estRegions, range: estRange, legend: estRegions.length > 1 },
          marks: [
            ...gridMarks(),
            ...mirrorYMarks(v => Number(v).toLocaleString(), { label: 'Population', labelOffset: 72 }),
            Plot.lineY(estRows, { x: 'year', y: 'value', stroke: 'region', strokeWidth: 1.8 }),
            frameMark(),
            ...yearTipMarks(estRows, { z: 'region', format: v => Number(v).toLocaleString(), order: estRegions }),
          ],
        }));
        appendCard('Population — annual estimates',
          `${loY}–${hiY} July 1 estimates — undercoverage-adjusted, so they differ from census counts`,
          svg, 'StatsCan table 17-10-0155');
      }
    }

    // 2. Occupied dwellings by type — stacked bar by census year (Area 1), up
    //    to the selected census.
    const typeOrder = TYPE_SERIES.map(([, lbl]) => lbl);
    const barData = [];
    for (const y of shownYears) {
      const yr = t[y]; if (!yr) continue;
      for (const [key, lbl] of TYPE_SERIES) {
        if (yr[key] != null) barData.push({ year: y, type: lbl, value: yr[key] });
      }
    }
    if (barData.length) {
      const svg = (width, height) => plotFitted(themed({
        width, height, marginBottom: 30,
        x: { type: 'band', label: null },
        y: { label: 'Occupied dwellings', tickFormat: v => Number(v).toLocaleString() },
        color: { domain: typeOrder, range: categorical(typeOrder.length), legend: true },
        marks: [
          Plot.barY(barData, { x: 'year', y: 'value', fill: 'type', order: typeOrder,
                               title: d => `${d.year} · ${d.type}: ${Number(d.value).toLocaleString()}`, ...BAR_TIP }),
          frameMark(),
        ],
      }));
      appendCard('Dwelling type mix', `${subject.name} — occupied dwellings by structural type`, svg);
    }

    // 3 & 4. Comparison grouped bars (% share) at the selected period.
    appendGroupedBar('Age structure', '% of population', cols, regionNames, [
      ['age_0_14', '0–14'], ['age_15_64', '15–64'], ['age_65_plus', '65+'],
    ], 'population', period);
    appendGroupedBar('Household size', '% of households', cols, regionNames, [
      ['hh_size_1', '1'], ['hh_size_2', '2'], ['hh_size_3', '3'],
      ['hh_size_4', '4'], ['hh_size_5plus', '5+'],
    ], 'hh_size_total', period);
  }

  function appendGroupedBar(title, yLabel, cols, regionNames, cats, denomKey, period) {
    const rows = [];
    for (const r of cols) {
      const demo = demoFor(r, period);
      const denom = demo?.[denomKey];
      if (!denom) continue;
      for (const [key, catLabel] of cats) {
        const v = demo?.[key];
        if (v != null) rows.push({ region: r.name, cat: catLabel, value: v / denom * 100 });
      }
    }
    if (!rows.length) return;
    const maxV = Math.max(...rows.map(d => d.value));
    const svg = (width, height) => plotFitted(themed({
      width, height, marginBottom: 34,
      // Pin the facet (category) order to the noted sequence and the within-group
      // bar order to regionNames so both match the legend — otherwise Plot sorts
      // each band domain alphabetically (e.g. Manitoba before Winnipeg (CMA)).
      fx: { label: null, domain: cats.map(([, lbl]) => lbl) },
      x: { axis: null, label: null, domain: regionNames },
      y: { label: yLabel, tickFormat: v => `${v}%`, domain: [0, maxV * 1.15] },
      color: { domain: regionNames, range: PALETTE, legend: true },
      marks: [
        Plot.barY(rows, { fx: 'cat', x: 'region', y: 'value', fill: 'region',
                          title: d => `${d.region} · ${d.cat}: ${d.value.toFixed(1)}%`, ...BAR_TIP }),
        frameMark(),
      ],
    }));
    appendCard(title, period + ' — ' + regionNames.join(' vs '), svg);
  }

  // `build(width, height)` returns the plot. The card is attached first so the
  // plot is drawn at the card's real width and in the shape of its PNG export
  // (mountCardPlot).
  function appendCard(title, sub, build, source = 'StatsCan Census') {
    const card = document.createElement('section');
    card.className = 'chart-card';
    card.innerHTML = `<header class="chart-title">${escapeHtml(title)}</header>
      <p class="chart-sub">${escapeHtml(sub)}</p>
      <div data-role="plot"></div>
      <div class="chart-caption"><span class="chart-caption-left"></span>
        <span class="chart-source">Source: ${escapeHtml(source)}</span></div>
      <div class="chart-actions"><button type="button" data-role="dl-png">Download PNG</button></div>`;
    const slug = String(title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const fname = `census-${slug}-${new Date().toISOString().slice(0, 10)}.png`;
    card.querySelector('[data-role="dl-png"]').onclick = () => downloadCard(card, fname);
    $charts.appendChild(card);
    mountCardPlot(card, build);
  }

  // ---- Find by address ----------------------------------------------------
  // Winnipeg only — the Community Area / Cluster / Neighbourhood geographies
  // exist nowhere else in the app's coverage. A match loads the CLUSTER as
  // Area 1 (the level that always has a usable sample size) and lists all three
  // levels so the neighbourhood and community area are one click away.
  //
  // The index is fetched on first use rather than at tab init: it is ~120 KB
  // and most visits never type an address.
  const $addr    = document.getElementById('census-address');
  const $addrGo  = document.getElementById('census-address-go');
  const $addrOut = document.getElementById('census-address-result');

  const ADDR_LEVELS = [
    { key: 'neighbourhood', level: 'WPG_Nbhd',    label: 'Neighbourhood' },
    { key: 'cluster',       level: 'WPG_Cluster', label: 'Cluster' },
    { key: 'communityArea', level: 'WPG_CA',      label: 'Community area' },
  ];

  // The region for a Winnipeg level+name, or null when the census build has no
  // profile there — 26 of the City's 237 neighbourhoods are newer or finer than
  // the 2021 dissemination-area vintage r/12 builds from.
  const wpgRegion = (level, name) =>
    data.regions.find(r => r.level === level && r.name === name) || null;

  function loadAsArea1(uid) {
    rememberProvince('46');
    fillProv($prov[0], '46');
    fillArea($area[0], '46', uid);
    render();
  }

  const ADDR_MESSAGES = {
    empty:      'Type a Winnipeg street address.',
    'no-number': 'Include the house number — e.g. <strong>514 Corydon Ave</strong>.',
    'no-data':  'Address lookup is unavailable — run <code>r/25_build_wpg_address_index.R</code>.',
  };

  function renderAddressResult(res, typed) {
    if (!res.ok) {
      const msg = ADDR_MESSAGES[res.reason];
      if (msg) { $addrOut.innerHTML = `<p class="text-neutral-600">${msg}</p>`; return; }
      const lead = res.reason === 'ambiguous'
        ? 'Several streets match — which one?'
        : `No Winnipeg street matches “${escapeHtml(typed)}”.`;
      const chips = (res.suggestions || []).map(s =>
        `<button type="button" data-street="${escapeHtml(s)}"
           class="border border-neutral-300 rounded px-1.5 py-0.5 hover:bg-neutral-100">${escapeHtml(s)}</button>`
      ).join(' ');
      $addrOut.innerHTML = `<p class="text-neutral-600">${lead}</p>` +
        (chips ? `<div class="flex flex-wrap gap-1 mt-1">${chips}</div>` : '');
      $addrOut.querySelectorAll('button[data-street]').forEach(b =>
        b.addEventListener('click', () => {
          $addr.value = `${res.number ?? ''} ${b.dataset.street}`.trim();
          runAddressLookup();
        }));
      return;
    }

    const rows = ADDR_LEVELS.map(({ key, level, label }) => {
      const name = res[key];
      if (!name) return '';
      const reg = wpgRegion(level, name);
      const action = reg
        ? `<button type="button" data-uid="${escapeHtml(reg.uid)}"
             class="shrink-0 text-accent-600 hover:underline">Load</button>`
        : '<span class="shrink-0 text-neutral-400" title="Not published as a separate census area">no profile</span>';
      return `<div class="flex items-baseline justify-between gap-2">
          <span class="truncate"><span class="text-neutral-500">${label}:</span>
            <strong>${escapeHtml(name)}</strong></span>${action}</div>`;
    }).join('');

    $addrOut.innerHTML =
      `<div class="border border-neutral-200 rounded p-2 space-y-1">
         <div class="text-neutral-500">${res.number} ${escapeHtml(res.street)}</div>
         ${rows}
       </div>`;
    $addrOut.querySelectorAll('button[data-uid]').forEach(b =>
      b.addEventListener('click', () => loadAsArea1(b.dataset.uid)));

    // Load the cluster straight away — that's what the box is for.
    const cluster = res.cluster && wpgRegion('WPG_Cluster', res.cluster);
    if (cluster) loadAsArea1(cluster.uid);
  }

  let addrBusy = false;
  async function runAddressLookup() {
    if (!$addrOut || addrBusy) return;
    const typed = $addr.value;
    if (!typed.trim()) { $addrOut.innerHTML = ''; return; }
    addrBusy = true;
    $addrOut.innerHTML = '<p class="text-neutral-500">Looking up…</p>';
    try {
      const { loadWpgAddressIndex, lookupAddress } = await import('./wpg-address.js');
      const idx = await loadWpgAddressIndex();
      renderAddressResult(lookupAddress(idx, typed), typed);
    } finally {
      addrBusy = false;
    }
  }

  $addrGo?.addEventListener('click', runAddressLookup);
  $addr?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); runAddressLookup(); }
  });

  // Changing a picker's province repopulates its area list (first item selected).
  // The subject picker (Area 1) also records the shared "home" province.
  $prov.forEach((psel, i) => psel.addEventListener('change', () => {
    if (i === 0) rememberProvince(psel.value);
    fillArea($area[i], psel.value);
    render();
  }));
  $area.forEach(sel => sel.addEventListener('change', render));
  $period?.addEventListener('change', render);
  render();

  // ---- Exports (tables) ---------------------------------------------------
  document.getElementById('census-download-xlsx')?.addEventListener('click', async () => {
    const tables = [...lastTrendTables, lastDemoTable].filter(Boolean);
    if (!tables.length) return;
    const { exportTablesToExcel } = await import('./excel-export.js');
    await exportTablesToExcel(
      tables.map(t => ({ ...t, dwellingSuffix: '' })),
      { filename: `Census_Profile_${new Date().toISOString().slice(0, 10)}.xlsx`,
        titleNote: '— Census of Population (StatsCan / CensusMapper)' });
  });
  document.getElementById('census-copy')?.addEventListener('click', () => {
    const tbl = (t) => !t ? '' :
      `<h4>${escapeHtml(t.title)}</h4>` +
      `<table border="1" cellspacing="0" cellpadding="3"><tr><th></th>${t.columns.map(c => `<th>${escapeHtml(c)}</th>`).join('')}</tr>` +
      t.rows.map(r => `<tr><td>${escapeHtml(r.area)}</td>${r.values.map(v => `<td>${escapeHtml(v)}</td>`).join('')}</tr>`).join('') +
      '</table>';
    copyHtml([...lastTrendTables, lastDemoTable].map(tbl).join('<br>'));
  });
}

// A categorical palette that stays distinct for up to 8 dwelling types.
function categorical(n) {
  const base = ['#1e3a8a', '#dc2626', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#be185d', '#65a30d'];
  return base.slice(0, n);
}

function copyHtml(html) {
  const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  try {
    navigator.clipboard.write([new ClipboardItem({
      'text/html':  new Blob([html], { type: 'text/html' }),
      'text/plain': new Blob([text], { type: 'text/plain' }),
    })]);
  } catch { navigator.clipboard?.writeText(text); }
}
