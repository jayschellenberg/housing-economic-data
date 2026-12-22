/*
 * mls-hpi-data.js — the arithmetic behind the MLS HPI tab (mls-hpi.js), kept
 * free of the DOM so it can be tested. Months are 'YYYY-MM' strings throughout,
 * which sort and compare as text.
 */

export const HPI_TYPES = [
  { key: 'composite',     label: 'Composite' },
  { key: 'single_family', label: 'Single family' },
  { key: 'one_storey',    label: 'One storey' },
  { key: 'two_storey',    label: 'Two storey' },
  { key: 'townhouse',     label: 'Townhouse' },
  { key: 'apartment',     label: 'Apartment' },
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** '2022-05' → 'May 2022'. */
export const monthLabel = (m) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

const monthIndex = (m) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;

/** Whole months from `a` to `b`. */
export const monthsBetween = (a, b) => monthIndex(b) - monthIndex(a);

/** `m` moved by `n` months. */
export function addMonths(m, n) {
  const i = monthIndex(m) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
}

const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/**
 * Winnipeg's series out of mls_benchmark.json:
 *   { months: ['2005-01', …], benchmark: { composite: Map(month → value), … },
 *     hpi: { … }, release, full }
 * A file written before r/16 saved every type holds only the single-family
 * benchmark; that comes back with `full: false`. null when there is neither.
 */
export function winnipegSeries(data) {
  const w = data?.winnipeg;
  const out = { benchmark: {}, hpi: {}, months: [], release: w?.release || null, full: true };
  if (Array.isArray(w?.dates) && w.dates.length) {
    const months = w.dates.map((d) => String(d).slice(0, 7));
    for (const measure of ['benchmark', 'hpi']) {
      for (const { key } of HPI_TYPES) {
        const vals = w[measure]?.[key];
        if (!Array.isArray(vals)) continue;
        const map = new Map();
        months.forEach((m, i) => { const v = num(vals[i]); if (v != null) map.set(m, v); });
        if (map.size) out[measure][key] = map;
      }
    }
    out.months = months;
  } else {
    const map = new Map((data?.records || [])
      .filter((r) => r.id === 'mls.hpi.winnipeg.sf' && num(r.value) != null)
      .map((r) => [String(r.date).slice(0, 7), Number(r.value)]));
    if (map.size) out.benchmark.single_family = map;
    out.months = [...map.keys()].sort();
    out.full = false;
  }
  return out.months.length && (Object.keys(out.benchmark).length || Object.keys(out.hpi).length) ? out : null;
}

/** The months to label until the viewer picks their own: the high and the low. */
export function autoLabels(map, from, to) {
  let hi = null, lo = null;
  for (const [m, v] of map || []) {
    if (m < from || m > to) continue;
    // Ties go to the later month.
    if (!hi || v > hi[1] || (v === hi[1] && m > hi[0])) hi = [m, v];
    if (!lo || v < lo[1] || (v === lo[1] && m > lo[0])) lo = [m, v];
  }
  return [...new Set([hi?.[0], lo?.[0]].filter(Boolean))].sort();
}

/**
 * One row per start month before `end`: the change from it to `end`.
 * Annualized is the compound rate, (end ÷ start)^(12 ÷ months) − 1, as a
 * fraction; `short` marks spans under a year, where it is only indicative.
 */
export function changeRows(map, starts, end) {
  const last = map?.get(end);
  if (last == null) return [];
  return [...new Set(starts)].sort()
    .filter((m) => m < end && map.get(m) > 0)
    .map((m) => {
      const value = map.get(m);
      const months = monthsBetween(m, end);
      return {
        month: m, value, months,
        change: last - value,
        pct: last / value - 1,
        annualized: Math.pow(last / value, 12 / months) - 1,
        short: months < 12,
      };
    });
}

/** Whether a point's label goes under it: it sits below its neighbours' average. */
export function labelBelow(map, month, reach = 3) {
  const near = [];
  for (let k = 1; k <= reach; k++) {
    for (const m of [addMonths(month, -k), addMonths(month, k)]) if (map.has(m)) near.push(map.get(m));
  }
  return near.length > 0 && map.get(month) < near.reduce((a, b) => a + b, 0) / near.length;
}
