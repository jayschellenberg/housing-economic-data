/*
 * Agricultural tab — a curated view of the agricultural indicators an appraiser
 * uses for farm and farmland work: farm cash receipts, farmland value per acre,
 * crop / livestock / supply-managed (poultry, egg, milk) prices, and the Farm
 * Input Price Index. A sidebar of province checkboxes (BC / AB / SK / MB)
 * scopes every chart, with Canada as a fifth box for the national line where a
 * chart has one; check several and the charts compare them side by side.
 *
 * It is NOT a second copy of the Market Indicators renderer (which is coupled to
 * its own `mi-` DOM and sidebar). Instead it reuses the shared chart component
 * (buildIndicatorCard) over an explicit chart spec, pulling series from the same
 * indicator shards. Farm cash receipts is referenced from the existing "economy"
 * shard (it lives in both tabs — a genuine economic *and* agricultural series);
 * the other families are catalog groups tagged `tab: "agriculture"`, which keeps
 * them off the Market Indicators tab.
 */

import { buildIndicatorCard, readOpenPanels, aggregateDashedIds, geoQualifiedLabels } from './indicator-chart.js';
import { getPref, setPref, resolveProvince, rememberProvince } from './prefs.js';
import { initAgMap } from './ag-map.js';
import { withBusy } from './busy.js';
import { chartSources } from './indicator-sources.js';

const loadJson = (path) =>
  fetch(path).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status)))).catch(() => null);

// Only modern history is useful for appraisal context; older data compresses the
// axis without adding signal. All ag series comfortably cover this window.
// The four covered provinces, keyed by SGC code (what prefs.js stores as the
// shared "home province"), mapped to the series `geo` abbreviation and a label.
const PROVS = [
  { sgc: '46', abbr: 'MB', name: 'Manitoba' },
  { sgc: '47', abbr: 'SK', name: 'Saskatchewan' },
  { sgc: '48', abbr: 'AB', name: 'Alberta' },
  { sgc: '59', abbr: 'BC', name: 'British Columbia' },
];

// Which provinces are checked, remembered per browser so a comparison set
// survives a reload. The shared "home province" pref (used by every other
// province-scoped tab) still tracks the FIRST of them, so switching tabs lands
// on the province this one is centred on.
const PROV_PREF = 'agProvinces';

// The national line is a checkbox of its own rather than a rule in the code,
// and it starts on: farmland value per acre is read against Canada, so the
// benchmark is what you want on screen before you decide otherwise.
const CANADA_PREF = 'agCanada';

/**
 * Whether the Canada box is checked, from the saved pref. Absent means "never
 * touched it", which is on; only an explicit `false` turns it off.
 *
 * @param {*} saved
 * @returns {boolean}
 */
export function resolveCanada(saved) {
  return saved !== false;
}

/**
 * The checked provinces, in PROVS order — never empty. A saved selection is
 * filtered to provinces this tab actually covers, so a stale or hand-edited
 * pref can't blank the page; with nothing usable saved, the home province is
 * the selection.
 *
 * @param {string[]|null} saved  sgc codes
 * @returns {Array<{sgc:string, abbr:string, name:string}>}
 */
export function resolveProvinces(saved) {
  const wanted = new Set(Array.isArray(saved) ? saved.map(String) : []);
  const picked = PROVS.filter((p) => wanted.has(p.sgc));
  if (picked.length) return picked;
  const home = resolveProvince(PROVS.map((p) => p.sgc), '46');
  return PROVS.filter((p) => p.sgc === home);
}

/**
 * The series a chart shows: exactly the checked geographies.
 *
 * Every chart obeys the sidebar, Canada included — it is the fifth checkbox,
 * not a rule in the code. Only farmland value per acre publishes a national
 * series today, so Canada shows up there and nowhere else; a chart that gains
 * one later will follow the same box without anything here changing.
 *
 * @param {Array<{geo?:string}>} meta   the chart's series
 * @param {Set<string>} geos            checked geographies, as 'MB'/'CA'/…
 * @returns {Array<object>}
 */
export function scopedSeries(meta, geos) {
  return (meta || []).filter((s) => geos.has(s.geo));
}

/**
 * How a selection reads in a chart title: "Manitoba", "Manitoba &
 * Saskatchewan", "Manitoba, Saskatchewan & Alberta". Written out rather than
 * counted ("3 provinces") because these titles are read in a report, where
 * naming the provinces is the point.
 *
 * @param {Array<{name:string}>} provs
 * @returns {string}
 */
export function provincesLabel(provs) {
  const names = (provs || []).map((p) => p.name);
  if (names.length <= 1) return names[0] || '';
  return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
}

// Curated charts, in display order. `chartId` names a catalog chart; its series
// are filtered to the checked geographies (see scopedSeries), so there is no
// per-chart scope to set. `title`/`subtitle` are
// functions of the selection: `name` reads as one province ("Manitoba") or as
// the list ("Manitoba & Saskatchewan"), so the specs below are written the same
// way whether one province is checked or four, and `canada` says whether the
// national line is on — the one subtitle that mentions it has to stop when it
// is off; `desc` optionally overrides the catalog
// description (used for farm cash, to read as prairie rather than provincial
// context on this tab).
const AG_CHARTS = [
  { chartId: 'farm_cash',
    title: (p) => `Farm cash receipts — ${p.name}`,
    subtitle: (p) => `${p.name} • annual, by receipt type`,
    desc: 'Annual farm cash receipts (StatsCan table 32-10-0045), split into total, crop, and livestock. Agriculture is a pillar of the prairie economy; crop and livestock receipts swing with commodity prices and trade access (e.g. canola tariffs).' },
  { chartId: 'farmland_value',
    title: (p) => `Farmland value per acre — ${p.name}`,
    subtitle: (p) => `${p.name}${p.canada ? ' vs Canada' : ''} • annual • value per acre` },
  // No national series exists for the year-over-year change (the catalog
  // derives it per province), so the Canada box has nothing to add here and
  // the subtitle must not promise a line the chart cannot draw.
  { chartId: 'farmland_yoy',
    title: (p) => `Farmland value — year-over-year % change — ${p.name}`,
    subtitle: (p) => `${p.name} • annual % change • official analogue of the FCC report` },
  { chartId: 'crop_prices',
    title: (p) => `Crop prices — ${p.name}`,
    subtitle: (p) => `${p.name} • monthly • $/tonne` },
  { chartId: 'livestock_prices',
    title: (p) => `Livestock prices — ${p.name}`,
    subtitle: (p) => `${p.name} • monthly • $/cwt` },
  { chartId: 'poultry_prices',
    title: (p) => `Poultry meat prices — ${p.name}`,
    subtitle: (p) => `${p.name} • monthly • $/kg (supply-managed)` },
  { chartId: 'egg_price',
    title: (p) => `Egg prices — ${p.name}`,
    subtitle: (p) => `${p.name} • monthly • $/dozen (supply-managed)` },
  { chartId: 'milk_price',
    title: (p) => `Milk price — ${p.name}`,
    subtitle: (p) => `${p.name} • monthly • $/kL, ÷10 = $/hL (supply-managed)` },
  { chartId: 'farm_input_index',
    title: (p) => `Farm Input Price Index — ${p.name}`,
    subtitle: (p) => `${p.name} • quarterly • rebased index` },
  // Farm-structure charts run on Census-of-Agriculture data (5-year steps back
  // to 1921). Range is controlled by the tab's global year selectors.
  { chartId: 'farm_count',
    title: (p) => `Number of farms — ${p.name}`,
    subtitle: (p) => `${p.name} • Census of Agriculture, every 5 years since 1921` },
  { chartId: 'farm_size',
    title: (p) => `Average farm size — ${p.name}`,
    subtitle: (p) => `${p.name} • acres per farm • Census of Agriculture since 1921` },
  { chartId: 'operator_age',
    title: (p) => `Average operator age — ${p.name}`,
    subtitle: (p) => `${p.name} • years • Census of Agriculture, 1991–2021` },
  { chartId: 'farms_by_type',
    title: (p) => `Farms by type — ${p.name}`,
    subtitle: (p) => `${p.name} • number of farms by NAICS type • 2001–2021` },
  // Farm Financial Survey (StatsCan 32-10-0102), average per farm, annual.
  { chartId: 'farm_income',
    title: (p) => `Farm income & expenses — ${p.name}`,
    subtitle: (p) => `${p.name} • avg per farm • annual, 2009–2023` },
  { chartId: 'farm_balance',
    title: (p) => `Farm balance sheet — ${p.name}`,
    subtitle: (p) => `${p.name} • avg per farm • annual, 2009–2023` },
];

// Section grouping + display order for the charts, with a matching jump-link
// bar. The map is a fixed section (rendered separately) appended at the end.
const SECTIONS = [
  { key: 'land',      label: 'Farmland values',     charts: ['farmland_value', 'farmland_yoy'] },
  { key: 'prices',    label: 'Commodity prices',    charts: ['crop_prices', 'livestock_prices', 'poultry_prices', 'egg_price', 'milk_price'] },
  { key: 'finances',  label: 'Receipts & finances', charts: ['farm_cash', 'farm_income', 'farm_balance'] },
  { key: 'inputs',    label: 'Input costs',         charts: ['farm_input_index'] },
  { key: 'structure', label: 'Farm structure',      charts: ['farm_count', 'farm_size', 'operator_age', 'farms_by_type'] },
];
const SPEC_BY_ID = Object.fromEntries(AG_CHARTS.map((s) => [s.chartId, s]));

let done = false;

export async function initAgriculture() {
  if (done) return;
  done = true;

  const $grid = document.getElementById('ag-chart-grid');
  const $provToggles = document.getElementById('ag-prov-toggles');
  if (!$grid) return;

  const [catalog, manifest] = await Promise.all([
    loadJson('./data/indicators/_catalog.json'),
    loadJson('./data/indicators-manifest.json'),
  ]);
  if (!catalog) {
    $grid.innerHTML = '<p class="text-sm text-red-700">Indicator catalog not found. Re-run r/14_build_indicators.R.</p>';
    return;
  }

  // Load every indicator shard, then index series metadata + records by id. The
  // shard series carry the computed latestValue/latestDate the card chip needs,
  // so use those (not catalog.series). catalog.series is used only for ordering.
  const groups = (manifest?.groups || []).map((g) => g.group);
  const shardPairs = await Promise.all(groups.map(async (g) => [g, await loadJson(`./data/indicators/${g}.json`)]));
  const shards = Object.fromEntries(shardPairs.filter(([, d]) => d));

  const seriesById = {};
  const recordsById = {};
  for (const sh of Object.values(shards)) {
    for (const s of sh.series || []) seriesById[s.id] = s;
    for (const r of sh.records || []) (recordsById[r.id] ||= []).push(r);
  }
  const orderOf = new Map((catalog.series || []).map((s, i) => [s.id, i]));

  // Within-province Census-of-Agriculture choropleth (below the charts).
  const agMap = initAgMap({ host: 'ag-map' });

  // Global year-range control — applies to every chart, default "all data" (no
  // bounds). Options span the actual data range across all ag series.
  const $yearFrom = document.getElementById('ag-year-from');
  const $yearTo = document.getElementById('ag-year-to');
  // Year bounds from the ag charts' own series (not every indicator shard).
  // Track min/max in a loop — the record set is large, so spreading it into
  // Math.min/max would blow the call stack.
  const agChartIds = new Set(AG_CHARTS.map((s) => s.chartId));
  let minYear = Infinity;
  let maxYear = -Infinity;
  for (const s of Object.values(seriesById)) {
    if (!agChartIds.has(s.chartId)) continue;
    for (const r of recordsById[s.id] || []) {
      const y = +String(r.date).slice(0, 4);
      if (Number.isFinite(y)) { if (y < minYear) minYear = y; if (y > maxYear) maxYear = y; }
    }
  }
  if (!Number.isFinite(minYear)) { minYear = 1990; maxYear = new Date().getFullYear(); }
  const yearOpts = ['<option value="">All</option>'];
  for (let y = maxYear; y >= minYear; y--) yearOpts.push(`<option value="${y}">${y}</option>`);
  if ($yearFrom && $yearTo) {
    $yearFrom.innerHTML = yearOpts.join('');
    $yearTo.innerHTML = yearOpts.join('');
    // Re-render on change; the map is a 2021 snapshot, so year changes only touch
    // the charts (renderCharts), not the choropleth.
    $yearFrom.addEventListener('change', renderCharts);
    $yearTo.addEventListener('change', renderCharts);
  }

  // Sidebar jump list (built once; section ids are stable across re-renders).
  const $jump = document.getElementById('ag-jump-list');
  if ($jump) {
    const targets = [...SECTIONS.map((s) => ({ id: `ag-sec-${s.key}`, label: s.label })),
                     { id: 'ag-sec-map', label: 'Within-province map' }];
    $jump.replaceChildren(...targets.map(({ id, label }) => {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = `#${id}`;
      a.className = 'cmhc-mi-jump-link';
      a.textContent = label;
      a.addEventListener('click', (e) => {
        e.preventDefault();
        document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      li.appendChild(a);
      return li;
    }));
  }

  // Geography checkboxes. The provinces are this tab's own pref; the first of
  // them is also written to the site-wide "home province" so the choice
  // carries to the other province-scoped tabs. Canada sits under them, set
  // apart because it is a benchmark rather than one of the four.
  let selected = resolveProvinces(getPref(PROV_PREF));
  let showCanada = resolveCanada(getPref(CANADA_PREF));
  const geoBox = (value, name, onChange, checked, className) => {
    const label = document.createElement('label');
    label.className = `flex items-center gap-2${className ? ` ${className}` : ''}`;
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.value = value;
    box.checked = checked;
    box.addEventListener('change', onChange);
    const text = document.createElement('span');
    text.textContent = name;
    label.append(box, text);
    return label;
  };
  if ($provToggles) {
    const $canada = geoBox('CA', 'Canada', onCanadaToggle, showCanada,
      'mt-1 pt-2 border-t border-neutral-200');
    $provToggles.replaceChildren(
      ...PROVS.map((p) => geoBox(p.sgc, p.name, onProvinceToggle,
        selected.some((sel) => sel.sgc === p.sgc))),
      $canada,
    );
  }
  // Excel (data): every chart as currently drawn — the checked geographies and
  // year range — one sheet each. renderCharts refreshes `exportCharts`.
  let exportCharts = [];
  const $xlsx = document.getElementById('ag-download-xlsx');
  $xlsx?.addEventListener('click', async () => {
    if (!exportCharts.length) return;
    const original = $xlsx.textContent;
    $xlsx.disabled = true;
    $xlsx.textContent = 'Preparing…';
    try {
      const { exportChartDataToExcel } = await import('./excel-export.js');
      await exportChartDataToExcel(exportCharts, {
        filename: `Agriculture_${selected.map((p) => p.abbr).join('-')}_${new Date().toISOString().slice(0, 10)}.xlsx`,
        heading: `Agriculture — ${provincesLabel(selected)}${showCanada ? ' and Canada' : ''}`,
      });
      $xlsx.textContent = original;
    } catch (err) {
      console.error('[agriculture excel]', err);
      $xlsx.textContent = 'Export failed';
      setTimeout(() => { $xlsx.textContent = original; }, 2000);
    } finally {
      $xlsx.disabled = false;
    }
  });

  render();

  /** The national line is independent of the provinces — charts only. */
  function onCanadaToggle(e) {
    showCanada = !!e.target.checked;
    setPref(CANADA_PREF, showCanada);
    renderCharts();
  }

  /**
   * Re-read the checkboxes. Unchecking the last one would leave every chart
   * empty, so that box goes back on: the selection is never empty (the same
   * guarantee resolveProvinces makes about a saved one).
   */
  function onProvinceToggle() {
    // Canada shares the group but is not one of the four, so it neither counts
    // towards the selection nor stands in for it when everything else is off.
    const boxes = [...($provToggles?.querySelectorAll('input[type=checkbox]') || [])]
      .filter((b) => b.value !== 'CA');
    const checked = boxes.filter((b) => b.checked).map((b) => b.value);
    if (!checked.length) {
      const keep = selected[0]?.sgc;
      const box = boxes.find((b) => b.value === keep);
      if (box) box.checked = true;
      return;
    }
    selected = resolveProvinces(checked);
    setPref(PROV_PREF, selected.map((p) => p.sgc));
    rememberProvince(selected[0].sgc);
    render();
  }

  // A selection change redraws both the choropleth and the charts.
  function render() {
    const first = selected[0];
    // The map section stays hidden until there is data (index.html); the map
    // then holds its height while it draws.
    document.getElementById('ag-sec-map')?.removeAttribute('hidden');
    withBusy(['ag-map'], agMap.render(first.sgc));
    const $mapTitle = document.getElementById('ag-map-title');
    // The map is one province at a time (it shades that province's own
    // subdivisions), so say which one is on screen when several are checked.
    if ($mapTitle) $mapTitle.textContent = `Within-province map — ${first.name}`;
    renderCharts();
  }

  // Charts only — re-run on a year-range change (the map is a fixed 2021 snapshot).
  function renderCharts() {
    // Titles and subtitles are written against a single `{ name }`, which
    // reads as the province or as the list of them (see provincesLabel).
    const prov = { name: provincesLabel(selected), canada: showCanada };
    const geos = new Set(selected.map((p) => p.abbr));
    if (showCanada) geos.add('CA');
    // Global year range; empty selectors ⇒ all data (no bound).
    const monthFrom = $yearFrom && $yearFrom.value ? `${$yearFrom.value}-01` : null;
    const monthTo   = $yearTo && $yearTo.value ? `${$yearTo.value}-12` : null;
    // Cards are rebuilt from scratch on every control change, which would
    // otherwise snap shut whatever the user had open — the data table they
    // just opened to read, or the explainer beneath it. Carry both across the
    // rebuild, keyed by chart.
    const openPanels = new Map(
      [...$grid.querySelectorAll('.cmhc-indicator-card')]
        .map((c) => [c.dataset.chartId, readOpenPanels(c)])
        .filter(([, panels]) => panels.length),
    );
    $grid.replaceChildren();
    exportCharts = [];
    const inRange = (d) => (!monthFrom || String(d).slice(0, 7) >= monthFrom)
      && (!monthTo || String(d).slice(0, 7) <= monthTo);
    let total = 0;
    // One <section> per group (header + 2-col grid), matching the jump bar.
    for (const sec of SECTIONS) {
      const section = document.createElement('section');
      section.id = `ag-sec-${sec.key}`;
      section.className = 'scroll-mt-16';
      section.innerHTML =
        `<h2 class="cmhc-mi-section-title">${sec.label}</h2>` +
        '<div class="cmhc-mi-section-grid grid md:grid-cols-2 gap-4"></div>';
      const $secGrid = section.querySelector('.cmhc-mi-section-grid');
      // Attached before the cards are built: each card measures its own width
      // to size its plot (plotWidth), and a detached section measures zero.
      // A section that ends up with no cards is removed again below.
      $grid.appendChild(section);
      let n = 0;
      for (const chartId of sec.charts) {
        const spec = SPEC_BY_ID[chartId];
        const cfg = (catalog.charts || {})[chartId];
        if (!spec || !cfg) continue;

        let meta = Object.values(seriesById).filter((s) => s.chartId === chartId);
        meta = scopedSeries(meta, geos);
        // Catalog order within a province, provinces in the order they are
        // checked: a scoped chart reads province by province ("Total — MB,
        // Crops — MB, Livestock — MB, Total — SK, …") rather than interleaved,
        // and the province the map follows comes first. A cross-province chart
        // (farmland) keeps the catalog's own order, which opens with Canada.
        // Canada leads (findIndex gives it -1), which is where the catalog has
        // it and where the benchmark line belongs; the provinces follow in the
        // order they are checked.
        const provRank = (s) => selected.findIndex((p) => p.abbr === s.geo);
        meta.sort((a, b) => (provRank(a) - provRank(b))
          || ((orderOf.get(a.id) ?? 1e9) - (orderOf.get(b.id) ?? 1e9)));
        if (!meta.length) continue;

        const records = meta.flatMap((s) => recordsById[s.id] || []);
        if (!records.length) continue;

        // Table numbers in the caption, the linked list in the explainer —
        // for just the provinces on this chart (cards rebuild on every change).
        const refs = chartSources(catalog, chartId, new Set(meta.map((s) => s.id)));
        const card = buildIndicatorCard($secGrid, {
          chartId,
          title: spec.title(prov),
          sourceLabel: refs.short || 'Statistics Canada',
          filePrefix: refs.filePrefix,
          sources: refs.items,
          description: spec.desc || cfg.description,
          // Every ag chart carries a data table (the hover tooltip comes with
          // buildIndicatorCard). AG_CHARTS is this tab's curated spec, so the
          // decision lives here rather than in each catalog chart def. The
          // table builds on open, which matters here: the year range defaults
          // to the full history — monthly crop prices back to 1985, farm
          // structure to 1921.
          table: true,
          // Company name bottom-left, "Source: …" bottom-right (site-wide).
          // Statistics Canada data: the source alone signs the card.
          sourceInCaption: true, signed: false, captionPt: 10,
          // Left-hand y axis only — no mirrored labels on the right.
          mirrorY: false,
        });
        // Components dashed, aggregate solid (see aggregateDashedIds): farm
        // cash receipts dash crops + livestock under Total, the input index
        // dashes fertilizer / feed / fuel / crop production under the farm
        // input total, and farmland value dashes the provinces under Canada.
        card.render(records, meta, {
          subtitle: spec.subtitle(prov), monthFrom, monthTo,
          dashedIds: aggregateDashedIds(meta),
          // Each line's compound annual change over the year range — chips
          // on screen, legend in the PNG (see buildIndicatorCard). Rate
          // charts (farmland YoY %) get none.
          annualized: meta.length > 0 && meta.every((s) => s.units !== 'percent'),
        });
        const shown = records.filter((r) => inRange(r.date));
        if (shown.length) {
          exportCharts.push({
            title: spec.title(prov), subtitle: spec.subtitle(prov), source: refs.short || 'Statistics Canada',
            sources: refs.items, series: geoQualifiedLabels(meta), records: shown,
          });
        }
        const panels = openPanels.get(chartId);
        if (panels) card.setOpenPanels(panels);
        n += 1; total += 1;
      }
      if (n === 0) section.remove();   // a section with no data shows nothing
    }

    if (!total) {
      $grid.innerHTML =
        '<p class="text-sm text-neutral-600">Agricultural series have not been built yet. They populate on the next data refresh (r/11 + r/14).</p>';
    }
  }
}
