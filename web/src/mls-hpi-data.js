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
 *     hpi: { … }, release, full, adjusted }
 * `adjusted` is whether CREA seasonally adjusted the figures (null: not known).
 * A file written before r/16 saved every type holds only the single-family
 * benchmark; that comes back with `full: false`. null when there is neither.
 */
export function winnipegSeries(data) {
  const w = data?.winnipeg;
  const out = { benchmark: {}, hpi: {}, months: [], release: w?.release || null, full: true, adjusted: false };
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
    out.adjusted = w.seasonallyAdjusted ?? null;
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

/** The saved end month if it can be one (any month after the first), else `to`. */
export const resolveEnd = (months, saved, to) => (months.indexOf(saved) > 0 ? saved : to);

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

/**
 * Where each label's box goes so none prints over another label or another
 * month's points. Items are in pixels: `x`, the highest and lowest point
 * labelled `y` and `low`, box `w`, `h`, `anchor` (start / middle / end) and
 * the `below` side it would rather sit on. Tries that side, then the other,
 * stepping away from the points inside [top, bottom], then the frame's edges;
 * with no free spot it takes the least crowded. Returns { left, top } per item.
 */
export function placeLabels(items, { top, bottom }, { gap = 8, step = 5, dot = 4 } = {}) {
  const placed = [];
  const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
    * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return items.map((it) => {
    const left = it.x - (it.anchor === 'end' ? it.w : it.anchor === 'middle' ? it.w / 2 : 0);
    const avoid = [...placed, ...items.filter((o) => o !== it).flatMap((o) => [o.y, o.low]
      .map((y) => ({ left: o.x - dot, right: o.x + dot, top: y - dot, bottom: y + dot })))];
    const tops = [];
    for (let d = 0; d <= bottom - top; d += step) {
      const over = it.y - gap - it.h - d, under = it.low + gap + d;
      tops.push(...(it.below ? [under, over] : [over, under]));
    }
    const spots = [...tops.filter((t) => t >= top && t + it.h <= bottom), top, Math.max(top, bottom - it.h)];
    let best = null;
    for (const t of spots) {
      const box = { left, right: left + it.w, top: t, bottom: t + it.h };
      const cost = avoid.reduce((sum, o) => sum + overlap(box, o), 0);
      if (!best || cost < best.cost) best = { cost, box };
      if (cost === 0) break;
    }
    placed.push(best.box);
    return { left: best.box.left, top: best.box.top };
  });
}
