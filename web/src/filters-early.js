/*
 * Rental Charts' Geography dropdowns, before main.js is up.
 *
 * main.js fills the three selects (filters.js) once the chart libraries have
 * downloaded, which on a hard reload is a second or two of empty boxes. This
 * module is small enough for nav-boot.js to run at once: it fetches
 * geographies.json (main.js then reuses the same request) and shows the
 * selection the URL opens on, one option per select. filters.js replaces
 * them with the full lists and owns every change; nothing here is wired.
 *
 * earlySelection mirrors how filters.js settles its first state (the URL's
 * area if it exists, else the saved home province, else Manitoba).
 */
import { decodeState } from './state.js';
import { resolveProvince } from './prefs.js';

const LEVEL_LABEL = {
  province:      'Entire province',
  cma:           'CMA / CA',
  csd:           'Census Subdivision',
  zone:          'Survey Zone',
  neighbourhood: 'Neighbourhood',
};
const LEVEL_ORDER = ['province', 'cma', 'csd', 'zone', 'neighbourhood'];
const DEFAULT_PROV = '46';  // Manitoba

let geographies = null;

/** One request for geographies.json, shared by nav-boot.js and main.js. */
export function loadGeographies() {
  if (!geographies) {
    geographies = fetch('./data/geographies.json').then((r) => {
      if (!r.ok) throw new Error(`./data/geographies.json: HTTP ${r.status}`);
      return r.json();
    });
  }
  return geographies;
}

/**
 * The labels the three selects open on. `area` is null for a whole province
 * (the Area select is hidden then); the result is null if there is no data.
 */
export function earlySelection(geo, initialState, savedHome = (provs, fallback) => resolveProvince(provs, fallback)) {
  const levels = geo?.levels || {};
  const provinces = levels.province || [];
  if (!provinces.length) return null;
  const provExists = (p) => provinces.some((it) => it.prov === p);
  const itemsFor = (level, prov) => (levels[level] || []).filter((it) => it.prov === prov);
  const fallback = provExists(DEFAULT_PROV) ? DEFAULT_PROV : provinces[0].prov;
  const home = savedHome(provinces.map((it) => it.prov), fallback);

  const uid = initialState.geoUid;
  const savedProv = uid
    ? LEVEL_ORDER.flatMap((l) => levels[l] || []).find((it) => it.uid === uid)?.prov
    : null;
  const province = savedProv && provExists(savedProv) ? savedProv : home;
  const avail = LEVEL_ORDER.filter((l) => itemsFor(l, province).length > 0);
  let level = initialState.geoLevel || 'province';
  if (!avail.includes(level)) level = avail.includes('province') ? 'province' : avail[0];

  let area = null;
  if (level !== 'province') {
    const items = itemsFor(level, province);
    const it = items.find((x) => x.uid === (uid || home)) || items[0];
    if (it) {
      const withParent = it.parentName && (level === 'zone' || level === 'neighbourhood');
      area = withParent ? `${it.name} — ${it.parentName}` : it.name;
    }
  }
  return {
    province: provinces.find((it) => it.prov === province)?.name ?? '',
    level: LEVEL_LABEL[level] ?? level,
    area,
  };
}

function showOnly(select, label) {
  const opt = document.createElement('option');
  opt.textContent = label;
  select.replaceChildren(opt);
}

/** Fill the selects, unless filters.js got there first. */
export async function fillGeographyEarly() {
  const $province = document.getElementById('geo-province');
  const $level = document.getElementById('geo-level');
  const $name = document.getElementById('geo-name');
  if (!$province || !$level) return;
  const geo = await loadGeographies();
  if ($province.options.length > 0) return;      // main.js is already up
  const sel = earlySelection(geo, decodeState(window.location.search));
  if (!sel) return;
  showOnly($province, sel.province);
  showOnly($level, sel.level);
  const $wrap = document.getElementById('geo-name-wrap');
  if ($wrap) $wrap.hidden = sel.area == null;
  if ($name && sel.area != null) showOnly($name, sel.area);
}
