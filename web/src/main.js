/*
 * Entry point. Loads manifest + geographies + capabilities once, wires the
 * filter UI, then re-renders the 4 chart panels whenever filters change.
 *
 * Geography-shard JSONs are fetched lazily (one per active geography) and
 * cached in-memory for the session.
 */

import { initFilters } from './filters.js';
import { initChartsMap } from './charts-map.js';
import { buildChartCard } from './chart.js';
import { decodeState, syncURL } from './state.js';
import { initTables } from './tables.js';
import { shardUrl } from './shards.js';
import { initCompare } from './compare.js';
import { initStarts } from './starts.js';
import { initSecondary } from './secondary.js';
import { initIndicators } from './indicators.js';
import { initHousing } from './housing.js';
import { initCensus } from './census.js';
import { initEconomicUpdate } from './economic-update.js';
import { initAffordability } from './affordability.js';
import { initRtb } from './rtb.js';
import { initAgriculture } from './agriculture.js';
import { initConstruction, initLeasing } from './cost-lease-tabs.js';
import { initJohnson } from './johnson.js';
import { initCapRates } from './cap-rates.js';
import { initYardi, refreshYardi } from './yardi.js';
import { initRentalsCa, refreshRentalsCa } from './rentalsca.js';
import { initFcc } from './fcc.js';
import { initDiscountRates } from './discount-rates.js';
import { initApartmentComps } from './apartment-comps.js';
import { initAltusCosts } from './altus-costs.js';
import { initParade } from './parade.js';
import { initMlsHpi } from './mls-hpi.js';
import { initBrokerage } from './brokerage.js';
import { initNewmark } from './newmark.js';
import { initRentCompare, refreshRentCompare } from './rent-compare.js';
import { initCapVsInterestTab } from './cap-vs-interest-tab.js';
import { initZoning } from './zoning.js';
import { initNeighbourhood } from './neighbourhood.js';
import { initMarketDataBar, explainMissingTab } from './market-data-bar.js';
import { localLandingTab, localTabAvailable, TAB_SOURCES } from './local-tabs.js';
import { initNavMenus, syncNavMenus } from './nav-menus.js';
import { wireChartDocExports } from './doc-image-export.js';
import { getFirm, setFirm, onFirmChange } from './firm.js';
import { withBusy } from './busy.js';
import { loadGeographies } from './filters-early.js';

const SERIES_PANELS = [
  'Median Rent',
  'Average Rent',
  'Vacancy Rate',
  'Average Rent Change',
  'Rental Universe',
];

// Human-readable label for the geo level. Mirrors filters.js LEVEL_LABEL —
// kept in this file so the chart subtitle reads cleanly when the same name
// is used at multiple levels (e.g. "Winnipeg" CMA vs "Winnipeg (CY)" CSD).
const LEVEL_LABEL = {
  province:      'Province',
  cma:           'CMA/CA',
  csd:           'Census Subdivision',
  zone:          'Survey Zone',
  neighbourhood: 'Neighbourhood',
};

// Subtitle phrasing for the dwelling-type filter.
const DWELLING_LABEL = {
  All:       'All Types',
  Apartment: 'Apartments Only',
  Row:       'Row Only',
};

// Canonical legend order per breakdown. "Total" is always last so the line
// for the aggregate sits at the bottom of the colour stack. Strings must
// match the actual CMHC label exactly (probed against the cma_605.json shard).
const CATEGORY_ORDER = {
  'Bedroom Type':         ['Studio', '1 Bedroom', '2 Bedroom', '3 Bedroom +', 'Total'],
  'Year of Construction': ['Before 1960', '1960 - 1979', '1980 - 1999', '2000 or Later', 'Total'],
  'Structure Size':       ['3-5 Units', '6-19 Units', '20-49 Units', '50-199 Units', '200+ Units', 'Total'],
  'Rent Ranges':          ['Less Than $750', '$750 - $999', '$1,000 - $1,249', '$1,250 - $1,499', '$1,500 +', 'Non-Market/Unknown', 'Total'],
};

const shardCache = new Map();
async function loadShard(level, uid) {
  const key = `${level}_${uid}`;
  if (shardCache.has(key)) return shardCache.get(key);
  const url = shardUrl('series', key);
  // Cache the in-flight promise so concurrent callers share one request, but
  // evict on failure so a transient network blip doesn't poison the shard
  // forever (the user would otherwise have to reload the page to retry).
  const promise = fetch(url).then(r => {
    if (!r.ok) throw new Error(`shard ${url}: HTTP ${r.status}`);
    return r.json();
  }).catch(err => {
    console.warn('[shard]', err);
    shardCache.delete(key);
    return null;
  });
  shardCache.set(key, promise);
  return promise;
}

async function loadJson(path) {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.json();
}

function setEmptyState(showing) {
  const el = document.getElementById('empty-state');
  if (!el) return;
  el.hidden = !showing;
  el.classList.toggle('hidden', !showing);
}

function setDataAsOf(text) {
  const el = document.getElementById('data-as-of');
  if (el) el.textContent = text;
}

// Run `fn` at most once; later calls return the first call's result. Used to
// memoise per-tab initialisation so re-activating a tab doesn't re-init it.
function once(fn) {
  let ran = false, value;
  return () => { if (!ran) { ran = true; value = fn(); } return value; };
}

/*
 * The dashboards' own views (Map & listings / Summary / Analysis) are part of
 * the link, as the site's tabs are: #rental/analysis, #commercial/summary.
 * The view named in the URL is handed to the frame as its hash on first load;
 * after that the frame reports each view change (a same-origin postMessage,
 * see the dashboards' main.js) and the address bar follows it.
 */
const SUBAPP_TABS = { rental: 'subapp-rental', commercial: 'subapp-commercial' };
const subappView = { rental: null, commercial: null };
const SUBVIEW_RE = /^[a-z]{1,20}$/;
let onSubviewChange = () => {};

window.addEventListener('message', (e) => {
  if (e.origin !== window.location.origin) return;
  const d = e.data;
  if (!d || d.type !== 'hed:subview' || !(d.app in subappView) || !SUBVIEW_RE.test(d.view || '')) return;
  subappView[d.app] = d.view;
  onSubviewChange(d.app);
});

/** Point a sub-app frame at its page the first time its tab is shown. */
function loadSubapp(frameId, view) {
  const f = document.getElementById(frameId);
  if (f && !f.src && f.dataset.src) f.src = f.dataset.src + (view ? `#${view}` : '');
}

/**
 * Fit the visible sub-app frame to the viewport below the header and tab bar.
 * A fixed calc(100vh - 140px) was wrong whenever the header tagline wrapped
 * (narrower windows), leaving a second scrollbar and the site footer peeking
 * under the frame. Measured instead, on every activation and resize.
 */
function sizeSubappFrames() {
  for (const f of document.querySelectorAll('.cmhc-subapp-frame')) {
    if (f.offsetParent === null) continue;
    const top = f.getBoundingClientRect().top + window.scrollY;
    f.style.height = `${Math.max(600, window.innerHeight - top)}px`;
  }
}
window.addEventListener('resize', sizeSubappFrames);

function setupTabs(initial, onActivate) {
  const tabs = {
    charts:     { btn: document.getElementById('tab-btn-charts'),     panel: document.getElementById('tab-panel-charts') },
    tables:     { btn: document.getElementById('tab-btn-tables'),     panel: document.getElementById('tab-panel-tables') },
    compare:    { btn: document.getElementById('tab-btn-compare'),    panel: document.getElementById('tab-panel-compare') },
    starts:     { btn: document.getElementById('tab-btn-starts'),     panel: document.getElementById('tab-panel-starts') },
    secondary:  { btn: document.getElementById('tab-btn-secondary'),  panel: document.getElementById('tab-panel-secondary') },
    housing:    { btn: document.getElementById('tab-btn-housing'),    panel: document.getElementById('tab-panel-housing') },
    census:     { btn: document.getElementById('tab-btn-census'),     panel: document.getElementById('tab-panel-census') },
    snapshot:   { btn: document.getElementById('tab-btn-snapshot'),   panel: document.getElementById('tab-panel-snapshot') },
    indicators: { btn: document.getElementById('tab-btn-indicators'), panel: document.getElementById('tab-panel-indicators') },
    agriculture:{ btn: document.getElementById('tab-btn-agriculture'), panel: document.getElementById('tab-panel-agriculture') },
    construction:{ btn: document.getElementById('tab-btn-construction'), panel: document.getElementById('tab-panel-construction') },
    leasing:    { btn: document.getElementById('tab-btn-leasing'),    panel: document.getElementById('tab-panel-leasing') },
    economic:   { btn: document.getElementById('tab-btn-economic'),   panel: document.getElementById('tab-panel-economic') },
    affordability: { btn: document.getElementById('tab-btn-affordability'), panel: document.getElementById('tab-panel-affordability') },
    rtb:        { btn: document.getElementById('tab-btn-rtb'),        panel: document.getElementById('tab-panel-rtb') },
    johnson:    { btn: document.getElementById('tab-btn-johnson'),    panel: document.getElementById('tab-panel-johnson') },
    caprates:   { btn: document.getElementById('tab-btn-caprates'),   panel: document.getElementById('tab-panel-caprates') },
    yardi:      { btn: document.getElementById('tab-btn-yardi'),      panel: document.getElementById('tab-panel-yardi') },
    rentalsca:  { btn: document.getElementById('tab-btn-rentalsca'),  panel: document.getElementById('tab-panel-rentalsca') },
    fcc:        { btn: document.getElementById('tab-btn-fcc'),        panel: document.getElementById('tab-panel-fcc') },
    brokerage:  { btn: document.getElementById('tab-btn-brokerage'),  panel: document.getElementById('tab-panel-brokerage') },
    newmark:    { btn: document.getElementById('tab-btn-newmark'),    panel: document.getElementById('tab-panel-newmark') },
    rentcompare:{ btn: document.getElementById('tab-btn-rentcompare'), panel: document.getElementById('tab-panel-rentcompare') },
    aptcomps:   { btn: document.getElementById('tab-btn-aptcomps'),   panel: document.getElementById('tab-panel-aptcomps') },
    capvsint:   { btn: document.getElementById('tab-btn-capvsint'),   panel: document.getElementById('tab-panel-capvsint') },
    discount:   { btn: document.getElementById('tab-btn-discount'),   panel: document.getElementById('tab-panel-discount') },
    altus:      { btn: document.getElementById('tab-btn-altus'),      panel: document.getElementById('tab-panel-altus') },
    hpi:        { btn: document.getElementById('tab-btn-hpi'),        panel: document.getElementById('tab-panel-hpi') },
    parade:     { btn: document.getElementById('tab-btn-parade'),     panel: document.getElementById('tab-panel-parade') },
    zoning:     { btn: document.getElementById('tab-btn-zoning'),     panel: document.getElementById('tab-panel-zoning') },
    neighbourhood: { btn: document.getElementById('tab-btn-neighbourhood'), panel: document.getElementById('tab-panel-neighbourhood') },
    rental:     { btn: document.getElementById('tab-btn-rental'),     panel: document.getElementById('tab-panel-rental') },
    commercial: { btn: document.getElementById('tab-btn-commercial'), panel: document.getElementById('tab-panel-commercial') },
    folders:    { btn: document.getElementById('tab-btn-folders'),    panel: document.getElementById('tab-panel-folders') },
  };

  // Which top-level group each tab belongs to. The header shows one group
  // link as active and one menu bar (#nav-housing / #nav-local) at a time;
  // everything not listed here is Housing & Economic Data. Within a bar the
  // tabs sit in category menus (index.html, nav-menus.js).
  const TAB_GROUP = { johnson: 'local', yardi: 'local', rentalsca: 'local', rentcompare: 'local', aptcomps: 'local', fcc: 'local', parade: 'local', hpi: 'local', brokerage: 'local', newmark: 'local', caprates: 'local', capvsint: 'local', discount: 'local', altus: 'local', zoning: 'local', neighbourhood: 'local', rental: 'local', commercial: 'local', folders: 'local' };
  const groupOf = (name) => TAB_GROUP[name] || 'housing';

  function showGroup(group) {
    for (const g of ['housing', 'local']) {
      const on = g === group;
      document.getElementById(`nav-${g}`)?.toggleAttribute('hidden', !on);
      document.getElementById(`group-link-${g}`)?.classList.toggle('cmhc-group-link-active', on);
      document.getElementById(`group-link-${g}`)?.setAttribute('aria-current', on ? 'page' : 'false');
      const tag = document.getElementById(`group-tagline-${g}`);
      if (tag) tag.hidden = !on;
    }
    for (const el of document.querySelectorAll('[data-show-group]')) el.hidden = el.dataset.showGroup !== group;
    // The site footer cites the public CMHC / StatsCan / BoC sources. Each
    // Local Data tab carries its own source line instead, so the footer would
    // only mislead there.
    const footer = document.getElementById('site-footer');
    if (footer) footer.hidden = group === 'local';
  }

  let activeTab = null;

  function activate(name) {
    showGroup(groupOf(name));
    for (const [key, t] of Object.entries(tabs)) {
      const isActive = key === name;
      t.btn?.classList.toggle('cmhc-tab-active', isActive);
      if (isActive) t.btn?.setAttribute('aria-current', 'page');
      else t.btn?.removeAttribute('aria-current');
      if (t.panel) t.panel.hidden = !isActive;
    }
    syncNavMenus(name);
    activeTab = name;
    syncHash();
    // First-activation init for the tab's view. The `once` wrappers dedupe, and
    // async inits swallow their own errors, so a try/catch here only guards the
    // synchronous inits (tables/compare/starts) — one failing tab must not wedge
    // tab switching.
    try { onActivate?.(name); } catch (e) { console.error('[tab init]', name, e); }
    // Local Data tabs re-check their folder for new data on each visit (folder-panel.js).
    window.dispatchEvent(new CustomEvent('hed:tab-activated', { detail: { name } }));
    sizeSubappFrames();
  }

  // URL fragment so the active tab (and a dashboard's view) is link-shareable.
  function syncHash() {
    const name = activeTab;
    const view = subappView[name];
    const hash = name === 'charts' ? '' : `#${name}${view ? `/${view}` : ''}`;
    if (window.location.hash !== hash) {
      const url = new URL(window.location.href);
      url.hash = hash;
      window.history.replaceState(null, '', url.toString());
    }
  }
  onSubviewChange = (app) => { if (app === activeTab) syncHash(); };

  initNavMenus();
  for (const [key, t] of Object.entries(tabs)) {
    t.btn?.addEventListener('click', () => activate(key));
  }
  // Tab clicks are handled here from now on (nav-boot.js stops standing in).
  window.dispatchEvent(new CustomEvent('hed:tabs-ready'));
  // The "Local Data" header link opens the first tab a viewer has data for, and
  // Folders (which explains the section) for anyone without. The
  // housing link keeps its plain href="./" so it still resets the filters.
  document.getElementById('group-link-local')?.addEventListener('click', (e) => {
    e.preventDefault();
    activate(localLandingTab());
  });
  document.getElementById('md-about-discount')?.addEventListener('click', (e) => {
    e.preventDefault();
    activate('discount');
  });
  activate(initial);
}

/**
 * The header's Company box: signs every indicator chart's caption (firm.js).
 * Seeded from the saved value and saved as it is typed, so the name is on the
 * chart by the time the PNG is downloaded. The Cap vs Interest section has a
 * box on the same value, so each follows the other.
 */
function wireFirmInput() {
  const $firm = document.getElementById('app-firm');
  if (!$firm) return;
  $firm.value = getFirm();
  $firm.addEventListener('input', () => setFirm($firm.value));
  onFirmChange((name) => { if (document.activeElement !== $firm) $firm.value = name; });
}

async function bootstrap() {
  wireFirmInput();
  const localTabsReady = initMarketDataBar();

  const [manifest, geographies, capabilities] = await Promise.all([
    loadJson('./data/manifest.json').catch(() => ({ shards: [], lastUpdated: null, cmhcMaxYear: null })),
    loadGeographies().catch(() => ({ levels: {} })),   // shared with nav-boot.js's early fill
    loadJson('./data/capabilities.json').catch(() => ({ series: {} })),
  ]);

  // Footer "Data as of …"
  if (manifest.lastUpdated) {
    const d = new Date(manifest.lastUpdated);
    const asOf = manifest.cmhcMaxYear
      ? `${manifest.cmhcMaxYear} (refreshed ${d.toISOString().slice(0,10)})`
      : d.toISOString().slice(0,10);
    setDataAsOf(asOf);
    // Sitewide footer citation date — "Month Year" of the latest refresh.
    const citeEl = document.getElementById('site-citation-date');
    if (citeEl) {
      citeEl.textContent = d.toLocaleDateString('en-CA',
        { year: 'numeric', month: 'long' });
    }
    // Sitewide footer "Data last refreshed" — ISO date plus relative age.
    const lastEl = document.getElementById('site-last-refreshed');
    if (lastEl) {
      const iso = d.toISOString().slice(0, 10);
      const ageDays = Math.floor((Date.now() - d.getTime()) / 86_400_000);
      const rel = ageDays < 1   ? 'today'
              : ageDays === 1 ? '1 day ago'
              : ageDays < 30  ? `${ageDays} days ago`
                              : `${Math.round(ageDays / 7)} weeks ago`;
      lastEl.textContent = `${iso} (${rel})`;
    }
  }

  // Build chart cards once; render() will be called per filter change.
  const grid = document.getElementById('chart-grid');
  grid.replaceChildren();
  const cards = SERIES_PANELS.map(series =>
    ({ series, ...buildChartCard(grid, { series }) })
  );

  const initialState = decodeState(window.location.search);

  // Survey-zone/neighbourhood picker map (bottom of the charts page). Clicking
  // a polygon routes through filters.setGeo, so the dropdowns + URL stay in sync.
  const chartsMap = initChartsMap({
    geographies,
    onSelect: (level, uid) => filters.setGeo(level, uid),
  });

  const filters = initFilters({
    geographies,
    capabilities,
    categoryOrder: CATEGORY_ORDER,
    initialState,
    onChange: (s) => { withBusy(['chart-grid'], renderAll(s)); chartsMap.render(s); },
  });

  // Copy-link button
  document.getElementById('copy-link')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(window.location.href);
  });

  // ── Tab switching ──
  // Resolve initial tab from the URL hash. Section-anchor hashes
  // (#mi-section-<group>) belong to the Market Indicators tab; treat them
  // as a synonym for the bare #indicators hash so deep links from the
  // sidebar TOC work after a hard refresh.
  const fullHash = window.location.hash.replace('#', '');
  // #rental/analysis → the Rental Dashboard tab, opened on its Analysis view.
  const [hashTab, hashView] = fullHash.split('/');
  const rawHash = hashTab in SUBAPP_TABS && SUBVIEW_RE.test(hashView || '') ? hashTab : fullHash;
  if (rawHash === hashTab && hashView) subappView[hashTab] = hashView;
  let initialTab = 'charts';
  if (['charts', 'tables', 'compare', 'starts', 'secondary', 'housing', 'census', 'affordability', 'rtb', 'johnson', 'yardi', 'rentalsca', 'rentcompare', 'aptcomps', 'fcc', 'brokerage', 'newmark', 'caprates', 'capvsint', 'discount', 'altus', 'parade', 'hpi', 'zoning', 'neighbourhood', 'rental', 'commercial', 'folders', 'snapshot', 'indicators', 'construction', 'leasing', 'agriculture', 'economic'].includes(rawHash)) {
    initialTab = rawHash;
  } else if (rawHash.startsWith('mi-section-')) {
    initialTab = 'indicators';
    // Defer the scroll until after initIndicators has rendered the section.
    setTimeout(() => {
      document.getElementById(rawHash)
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 1000);
  }
  // Lazy first-activation init. Each non-charts view is built the first time its
  // tab is shown, so first paint only pays for the charts landing view — not the
  // ~7MB of JSON the census/housing/indicators tabs pull. `once` dedupes repeat
  // activations; async inits log-and-swallow so one failing tab can't wedge the
  // rest. The charts tab (the default) has no entry — it's rendered by renderAll
  // below. The snapshot tab's KPIs live in the indicators view, so it shares that
  // init.
  const initIndicatorsOnce = once(() =>
    withBusy(['mi-snapshot', 'mi-chart-grid'], initIndicators())
      .catch(err => console.error('[indicators bootstrap]', err)));
  const tabInit = {
    tables:        once(() => initTables({ geographies, manifest, loadShard })),
    compare:       once(() => initCompare({ geographies, capabilities, manifest, categoryOrder: CATEGORY_ORDER, loadShard })),
    starts:        once(() => withBusy(['hs-chart-grid'], initStarts({ manifest })).catch(err => console.error('[starts bootstrap]', err))),
    secondary:     once(() => initSecondary({ manifest }).catch(err => console.error('[secondary bootstrap]', err))),
    indicators:    initIndicatorsOnce,
    snapshot:      initIndicatorsOnce,
    housing:       once(() => withBusy(['hsk-chart-grid', 'hsk-map'], initHousing()).catch(err => console.error('[housing bootstrap]', err))),
    census:        once(() => initCensus().catch(err => console.error('[census bootstrap]', err))),
    economic:      once(() => initEconomicUpdate().catch(err => console.error('[economic bootstrap]', err))),
    affordability: once(() => initAffordability().catch(err => console.error('[affordability bootstrap]', err))),
    rtb:           once(() => initRtb().catch(err => console.error('[rtb bootstrap]', err))),
    agriculture:   once(() => withBusy(['ag-chart-grid'], initAgriculture()).catch(err => console.error('[agriculture bootstrap]', err))),
    construction:  once(() => withBusy(['cc-chart-grid'], initConstruction()).catch(err => console.error('[construction bootstrap]', err))),
    leasing:       once(() => withBusy(['cl-chart-grid'], initLeasing()).catch(err => console.error('[leasing bootstrap]', err))),
    johnson:       once(() => initJohnson().catch(err => console.error('[johnson bootstrap]', err))),
    caprates:      once(() => initCapRates().catch(err => console.error('[cap-rates bootstrap]', err))),
    yardi:         once(() => initYardi().catch(err => console.error('[yardi bootstrap]', err))),
    rentalsca:     once(() => initRentalsCa().catch(err => console.error('[rentalsca bootstrap]', err))),
    fcc:           once(() => initFcc().catch(err => console.error('[fcc bootstrap]', err))),
    brokerage:     once(() => initBrokerage().catch(err => console.error('[brokerage bootstrap]', err))),
    newmark:       once(() => initNewmark().catch(err => console.error('[newmark bootstrap]', err))),
    rentcompare:   once(() => initRentCompare({ loadShard }).catch(err => console.error('[rent-compare bootstrap]', err))),
    aptcomps:      once(() => initApartmentComps().catch(err => console.error('[apartment-comps bootstrap]', err))),
    capvsint:      once(() => initCapVsInterestTab().catch(err => console.error('[cap-vs-interest bootstrap]', err))),
    discount:      once(() => initDiscountRates().catch(err => console.error('[discount-rates bootstrap]', err))),
    altus:         once(() => initAltusCosts().catch(err => console.error('[altus-costs bootstrap]', err))),
    hpi:           once(() => initMlsHpi().catch(err => console.error('[mls-hpi bootstrap]', err))),
    parade:        once(() => initParade().catch(err => console.error('[parade bootstrap]', err))),
    zoning:        once(() => initZoning().catch(err => console.error('[zoning bootstrap]', err))),
    neighbourhood: once(() => initNeighbourhood().catch(err => console.error('[neighbourhood bootstrap]', err))),
    // The two sub-app tabs are same-origin pages in a frame; loading the
    // frame is the whole init, deferred to the first visit.
    rental:        once(() => loadSubapp('subapp-rental', subappView.rental)),
    commercial:    once(() => loadSubapp('subapp-commercial', subappView.commercial)),
  };
  // Trigger the initial tab's init (charts → no-op); wiring runs it on click too.
  // The three rental tabs share the RentalData stores: re-read them on every
  // visit after the first (the init covers that one), so a folder loaded on
  // one tab shows on the others without a page reload.
  const tabRefresh = { yardi: refreshYardi, rentalsca: refreshRentalsCa, rentcompare: refreshRentCompare };
  const seen = new Set();
  // A link to a Local Data tab whose folder is not linked here opens Folders,
  // which says what to link. The check reads only this browser's records; if
  // it stalls, open the tab as asked.
  if (TAB_SOURCES[initialTab]) {
    await Promise.race([localTabsReady, new Promise((r) => setTimeout(r, 2000))]);
    if (!localTabAvailable(initialTab)) {
      explainMissingTab(initialTab);
      initialTab = 'folders';
    }
  }
  setupTabs(initialTab, (name) => {
    if (seen.has(name)) tabRefresh[name]?.();
    seen.add(name);
    tabInit[name]?.();
  });

  // Per-tab "Download Word/Excel (charts)" exports — every rendered chart in
  // the active tab captured as a PNG and embedded one per page / worksheet.
  // The Tables tab keeps its own table-based exports.
  const hasPlot = (n) =>
    (n.querySelector('[data-role="plot"]')?.childElementCount ?? 0) > 0;
  wireChartDocExports({
    docxBtnId: 'charts-download-docx',
    xlsxBtnId: 'charts-download-xlsx',
    baseName:  'RentalCharts',
    getNodes:  () => [...document.querySelectorAll('#chart-grid .chart-card')].filter(hasPlot),
  });
  wireChartDocExports({
    docxBtnId: 'hs-download-docx-charts',
    xlsxBtnId: 'hs-download-xlsx-charts',
    baseName:  'HousingStarts',
    getNodes:  () => [...document.querySelectorAll('#hs-chart-grid .chart-card')].filter(hasPlot),
  });
  wireChartDocExports({
    docxBtnId: 'hsk-download-docx-charts',
    xlsxBtnId: 'hsk-download-xlsx-charts',
    baseName:  'HousingStock',
    getNodes:  () => [...document.querySelectorAll('#hsk-chart-grid .chart-card')].filter(hasPlot),
  });
  wireChartDocExports({
    docxBtnId: 'sr-download-docx-charts',
    xlsxBtnId: 'sr-download-xlsx-charts',
    baseName:  'SecondaryRental',
    getNodes:  () => [...document.querySelectorAll('#sr-chart-grid .chart-card')].filter(hasPlot),
  });
  wireChartDocExports({
    docxBtnId: 'mi-download-docx-charts',
    xlsxBtnId: 'mi-download-xlsx-charts',
    baseName:  'MarketIndicators',
    getNodes:  () => [...document.querySelectorAll('#mi-chart-grid .chart-card')].filter(hasPlot),
  });
  wireChartDocExports({
    docxBtnId: 'census-download-docx-charts',
    xlsxBtnId: 'census-download-xlsx-charts',
    baseName:  'CensusProfile',
    getNodes:  () => [...document.querySelectorAll('#census-chart-grid .chart-card')].filter(hasPlot),
  });
  wireChartDocExports({
    docxBtnId: 'cvi-download-docx-charts',
    xlsxBtnId: 'cvi-download-xlsx-charts',
    baseName:  'CapRatesVsInterest',
    getNodes:  () => [...document.querySelectorAll('#cvi-grid .chart-card')].filter(hasPlot),
  });
  wireChartDocExports({
    docxBtnId: 'cr-download-docx-charts',
    xlsxBtnId: 'cr-download-xlsx-charts',
    baseName:  'CapRates',
    getNodes:  () => [...document.querySelectorAll('#cr-chart-grid .chart-card')].filter(hasPlot),
  });
  wireChartDocExports({
    docxBtnId: 'dr-download-docx-charts',
    xlsxBtnId: 'dr-download-xlsx-charts',
    baseName:  'MarketDiscountRates',
    getNodes:  () => [...document.querySelectorAll('#dr-chart-grid .chart-card, #dr-perf-grid .chart-card')].filter(hasPlot),
  });
  wireChartDocExports({
    docxBtnId: 'nm-download-docx-charts',
    xlsxBtnId: 'nm-download-xlsx-charts',
    baseName:  'Newmark_Canada',
    getNodes:  () => [...document.querySelectorAll('#nm-chart-grid .chart-card')].filter(hasPlot),
  });
  wireChartDocExports({
    docxBtnId: 'jr-download-docx-charts',
    xlsxBtnId: 'jr-download-xlsx-charts',
    baseName:  'JohnsonReport',
    getNodes:  () => [...document.querySelectorAll('#jr-chart-grid .chart-card')].filter(hasPlot),
  });
  wireChartDocExports({
    docxBtnId: 'yr-download-docx-charts',
    xlsxBtnId: 'yr-download-xlsx-charts',
    baseName:  'YardiRental',
    getNodes:  () => [...document.querySelectorAll('#yr-chart-grid .chart-card')].filter(hasPlot),
  });
  wireChartDocExports({
    docxBtnId: 'rc-download-docx-charts',
    xlsxBtnId: 'rc-download-xlsx-charts',
    baseName:  'RentalsCa',
    getNodes:  () => [...document.querySelectorAll('#rc-chart-grid .chart-card')].filter(hasPlot),
  });
  wireChartDocExports({
    docxBtnId: 'fc-download-docx-charts',
    xlsxBtnId: 'fc-download-xlsx-charts',
    baseName:  'FCCFarmland',
    getNodes:  () => [...document.querySelectorAll('#fc-chart-grid .chart-card')].filter(hasPlot),
  });
  wireChartDocExports({
    docxBtnId: 'bk-download-docx-charts',
    xlsxBtnId: 'bk-download-xlsx-charts',
    baseName:  'BrokerageReports',
    getNodes:  () => [...document.querySelectorAll('#bk-chart-grid .chart-card')].filter(hasPlot),
  });
  wireChartDocExports({
    docxBtnId: 'rx-download-docx-charts',
    xlsxBtnId: 'rx-download-xlsx-charts',
    baseName:  'RentComparison',
    getNodes:  () => [...document.querySelectorAll('#rx-chart-grid .chart-card')].filter(hasPlot),
  });
  wireChartDocExports({
    docxBtnId: 'cc-download-docx-charts',
    xlsxBtnId: 'cc-download-xlsx-charts',
    baseName:  'ConstructionCost',
    getNodes:  () => [...document.querySelectorAll('#cc-chart-grid .chart-card')].filter(hasPlot),
  });
  wireChartDocExports({
    docxBtnId: 'cl-download-docx-charts',
    xlsxBtnId: 'cl-download-xlsx-charts',
    baseName:  'CommercialLeasing',
    getNodes:  () => [...document.querySelectorAll('#cl-chart-grid .chart-card')].filter(hasPlot),
  });
  wireChartDocExports({
    docxBtnId: 'ag-download-docx-charts',
    xlsxBtnId: 'ag-download-xlsx-charts',
    baseName:  'Agriculture',
    getNodes:  () => [...document.querySelectorAll('#ag-chart-grid .chart-card')].filter(hasPlot),
  });
  // Snapshot is a 22-tile KPI grid, not a chart grid — capture each tile
  // individually so the export stays under a few MB and Excel gets one
  // sheet per KPI. Lower pixel ratio because each tile is text-heavy and
  // doesn't benefit from print-grade rasterisation.
  wireChartDocExports({
    docxBtnId:  'snap-download-docx',
    xlsxBtnId:  'snap-download-xlsx',
    baseName:   'CurrentSnapshot',
    pixelRatio: 2,
    getNodes:   () => [...document.querySelectorAll('#mi-snapshot .cmhc-kpi')],
  });

  // Settling this clears the "Loading…" the grid starts with in index.html.
  await withBusy(['chart-grid'], renderAll(filters.getState()));
  chartsMap.render(filters.getState());

  async function renderAll(state) {
    syncURL(state);
    if (!state.geoUid) { setEmptyState(true); cards.forEach(c => c.render(null, '')); return; }

    const shard = await loadShard(state.geoLevel, state.geoUid);
    if (!shard) { setEmptyState(true); cards.forEach(c => c.render(null, '')); return; }

    const yearFrom = state.yearFrom ?? Math.max((manifest.cmhcMaxYear ?? new Date().getFullYear()) - 5, 1990);
    const yearTo   = state.yearTo   ?? (manifest.cmhcMaxYear ?? new Date().getFullYear());

    let anyData = false;
    for (const card of cards) {
      // Use the selected breakdown directly. A series that doesn't publish it
      // (e.g. Median Rent has no "Rent Ranges") simply has no matching records,
      // so the panel renders "No data" for that breakdown — rather than silently
      // falling back to a different dimension, which read as "not updating".
      const dim = state.breakdown;
      const hiddenForDim = new Set(state.hiddenCategories?.[dim] || []);
      const filtered = (shard.records || []).filter(r =>
        r.series === card.series &&
        r.dimension === dim &&
        r.dwellingType === state.dwellingType &&
        // CMHC RMS for these geographies is published only for the October
        // snapshot — the season control was removed, so filter to October
        // explicitly (guards against any stray April rows a future refresh
        // might introduce).
        r.season === 'October' &&
        r.year >= yearFrom && r.year <= yearTo &&
        !hiddenForDim.has(r.category)
      );
      if (filtered.length) anyData = true;
      const levelLabel = LEVEL_LABEL[shard.geoLevel] || shard.geoLevel;
      const dwellingLabel = DWELLING_LABEL[state.dwellingType] || state.dwellingType;
      const sub = `${levelLabel}: ${shard.geoName} — ${dwellingLabel}, by ${dim}`;
      // Season is fixed to October (the only RMS snapshot CMHC publishes for
      // these areas); kept in the caption so the survey vintage stays visible.
      card.render(filtered, sub, CATEGORY_ORDER[dim] || [], { season: 'October' });
    }
    setEmptyState(!anyData);
  }
}

bootstrap().catch(err => {
  console.error('[bootstrap]', err);
  const grid = document.getElementById('chart-grid');
  grid?.removeAttribute('aria-busy');
  if (grid) grid.innerHTML = `<div class="text-red-700 text-sm">Failed to load data: ${err.message}</div>`;
});
