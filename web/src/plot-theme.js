/*
 * Observable Plot theme — mirrors the firm's reference appraisal chart:
 * bold dark-red title (handled in HTML, not the Plot SVG), framed plot
 * area, dashed light-grey grid lines, bold axis labels, grey tick labels.
 */

import * as Plot from '@observablehq/plot';

// No red/green pair (the commonest colour-blind confusion): slot 3 was a
// mid green that read as the same olive as the red beside it to many viewers.
// Teal reads blue to them; the red is deeper so it stays clear of the amber.
// Dashes (DASH_PATTERNS) carry the rest. Every colour is at least 3:1 against
// white.
export const PALETTE = [
  '#1e3a8a', // navy
  '#b91c1c', // deep red
  '#0f766e', // teal
  '#d97706', // amber
  '#7c3aed', // violet
  '#0891b2', // cyan
  '#be185d', // pink
  '#65a30d', // lime
];

/**
 * Dash patterns for the dashed series of one chart, handed out in legend
 * order, so no two dashed lines look alike: dash, dot, dash-dot, long dash,
 * short dash, long-dot. The aggregate (Total / All) stays solid.
 */
export const DASH_PATTERNS = ['7 4', '2 3', '10 3 2 3', '13 4', '4 3', '13 3 2 3 2 3'];

/** Map each dashed label (in the order given) to its own DASH_PATTERNS entry. */
export function dashPatternsFor(labels) {
  return new Map([...labels].map((l, i) => [l, DASH_PATTERNS[i % DASH_PATTERNS.length]]));
}

/**
 * Legend swatch for a line series: a short stroke in the series colour and,
 * when dashed, its own dash pattern, so the legend shows exactly the line the
 * chart draws. Inline SVG, so the PNG export keeps it.
 */
export function lineSwatchHtml(colour, dash = null) {
  const safe = (v) => String(v).replace(/[^#\w\s.,()%-]/g, '');
  return `<svg class="cmhc-plot-legend-line" width="30" height="10" viewBox="0 0 30 10" aria-hidden="true">`
    + `<line x1="1" y1="5" x2="29" y2="5" stroke="${safe(colour)}" stroke-width="3"${dash ? ` stroke-dasharray="${safe(dash)}"` : ''}/></svg>`;
}

/**
 * Unit-type colours as the CMHC Rental Charts draw them (PALETTE in category
 * order: Studio, 1 Bedroom, 2 Bedroom, 3 Bedroom +, Total), so a unit type is
 * the same colour on every rental tab. Keys cover each source's unit ids
 * (Yardi "bachelor", Rentals.ca "0br"). Use with unitLineStyle().
 */
export const UNIT_COLOURS = {
  bachelor: PALETTE[0], '0br': PALETTE[0],
  '1br': PALETTE[1], '2br': PALETTE[2], '3br': PALETTE[3],
  total: PALETTE[4],
};

/**
 * Card render options that style a unit-type breakdown the CMHC way: each
 * unit in its UNIT_COLOURS colour, the bedroom lines dashed and the
 * all-units total solid (dashed even when the total is unticked, as on
 * the CMHC tabs). `unitOf` maps a series id to its unit id.
 */
export function unitLineStyle(seriesMeta, unitOf) {
  const seriesColours = {};
  const dashedIds = [];
  for (const s of seriesMeta) {
    const unit = unitOf(s.id);
    if (!(unit in UNIT_COLOURS)) continue;
    seriesColours[s.id] = UNIT_COLOURS[unit];
    if (unit !== 'total') dashedIds.push(s.id);
  }
  return { seriesColours, dashedIds };
}

export const GRID_STROKE      = '#d4d4d8';
export const GRID_DASHARRAY   = '3,3';
export const FRAME_STROKE     = '#18181b';

/**
 * Merge a Plot spec with the shared theme defaults. The caller controls
 * marks, scale domains, height, etc.
 */
export function themed(spec = {}) {
  const merged = {
    className: 'cmhc-plot',
    style: { background: 'white', fontSize: '13.5px', color: '#3f3f46' },
    marginLeft:   86,   // room for rotated y-axis label + currency ticks
    marginRight:  18,
    marginTop:    6,    // tighten the gap between subtitle and plot area
    marginBottom: 28,   // just enough for x-tick labels (no x-axis title)
    grid: false, // explicit grid marks are added per-spec for dashed style
    ...spec,
    x: {
      label: null,
      tickFormat: 'd',
      labelAnchor: 'center',
      labelArrow: 'none',
      labelOffset: 34,
      inset: 16,         // breathing room on the left + right edges
      grid: false,
      ...(spec.x || {}),
    },
    y: {
      labelAnchor: 'center',
      labelOffset: 72,   // push the title left of "$1,500"-width tick labels
      labelArrow: 'none',
      insetTop: 14,      // keep the top tick value inside the plot area
      nice: true,        // round the domain to nice tick values
      grid: false,
      ...(spec.y || {}),
    },
    color: {
      range: PALETTE,
      legend: true,
      label: null,
      ...(spec.color || {}),
    },
  };
  return merged;
}

/**
 * Per-chart helpers for the dashed grid + frame. Call from `marks: [...]`.
 */
export function gridMarks({ yTicks } = {}) {
  return [
    Plot.gridX({ stroke: GRID_STROKE, strokeDasharray: GRID_DASHARRAY, strokeOpacity: 1 }),
    Plot.gridY({ stroke: GRID_STROKE, strokeDasharray: GRID_DASHARRAY, strokeOpacity: 1, ...(yTicks ? { ticks: yTicks } : {}) }),
  ];
}

export function frameMark() {
  return Plot.frame({ stroke: FRAME_STROKE, strokeWidth: 1 });
}

/**
 * The y axis, left side only. Charts used to mirror the scale on the right
 * edge (the reference chart's ggplot `sec_axis`); Jason dropped that on every
 * page on 2026-10-21, so this now draws the left axis alone. The names are
 * kept so the call sites read the same; `MIRROR_Y_MARGIN` is just the theme's
 * ordinary right gutter now.
 */
export const MIRROR_Y_MARGIN = 18;

export function mirrorYMarks(tickFormat, { label = null, labelOffset, ticks } = {}) {
  const opts = {
    anchor: 'left', tickFormat, tickSize: 3,
    label, labelOffset, labelAnchor: 'center', labelArrow: 'none',
    ...(ticks ? { ticks } : {}),
  };
  const mark = Plot.axisY(opts);
  mark[AXIS_OPTS] = opts;   // so plotFitted can move the title clear of the ticks
  return [mark];
}

// ---- Y-axis title clearance ------------------------------------------------
// A fixed labelOffset put the rotated y title on top of wide tick labels
// ("1,800,000" under "Population"). plotFitted renders, measures the widest
// y tick label, and if the title or the labels would not fit, renders again
// with the title moved out and the left margin widened — enough for values
// up to 99,999,999 ("99,000,000", "$99,000,000").

const AXIS_OPTS = Symbol('axisOpts');
const TICK_FONT_PX = 13.5;   // themed() style fontSize
const TICK_GAP = 8.5;        // frame edge -> right end of a tick label, as Plot draws it
const TITLE_HEIGHT = 18;     // the rotated title's glyphs (~0.71em + descent) plus a gap
const EDGE = 4;              // white between the title and the chart's edge

/** Width of a tick label in px, from character classes. A generous estimate
 *  (no DOM needed, so it also runs under tests and before the chart is in
 *  the page): digits and letters 0.6em, separators 0.3em, % and — wider. */
export function estimateTickWidth(text, fontPx = TICK_FONT_PX) {
  let em = 0;
  for (const ch of String(text)) {
    if (/[,.\s'’]/.test(ch)) em += 0.3;
    else if (/[%—–mMwW]/.test(ch)) em += 0.9;
    else em += 0.6;
  }
  return Math.ceil(em * fontPx);
}

/** Widest y-axis tick label in a rendered Plot chart. */
export function widestYTick(el) {
  let w = 0;
  for (const t of el.querySelectorAll('g[aria-label="y-axis tick label"] text')) {
    w = Math.max(w, estimateTickWidth(t.textContent));
  }
  return w;
}

/** The offsets the y title and left margin need for tick labels `w` px wide. */
export function yAxisRoom(w, hasTitle) {
  const labelOffset = w + TICK_GAP + TITLE_HEIGHT;
  return {
    labelOffset,
    marginLeft: (hasTitle ? labelOffset : w + TICK_GAP) + EDGE,
  };
}

/**
 * `Plot.plot(spec)`, then once more with the y title and left margin moved
 * out if the tick labels would collide with the title or run off the edge.
 * Every chart on the site renders through this.
 */
export function plotFitted(spec) {
  const first = Plot.plot(spec);
  const w = widestYTick(first);
  if (!w) return first;
  const axisMarks = (spec.marks || []).filter((m) => m && m[AXIS_OPTS]);
  const title = axisMarks.length ? axisMarks.some((m) => m[AXIS_OPTS].label) : !!spec.y?.label;
  const need = yAxisRoom(w, title);
  const curOffset = axisMarks.length
    ? Math.min(...axisMarks.map((m) => m[AXIS_OPTS].labelOffset ?? 72))
    : spec.y?.labelOffset ?? 72;
  const curMargin = spec.marginLeft ?? 86;
  if ((!title || curOffset >= need.labelOffset) && curMargin >= need.marginLeft) return first;
  const labelOffset = Math.max(curOffset, need.labelOffset);
  return Plot.plot({
    ...spec,
    marginLeft: Math.max(curMargin, title ? labelOffset + EDGE : need.marginLeft),
    y: { ...(spec.y || {}), labelOffset },
    marks: (spec.marks || []).map((m) => {
      if (!m || !m[AXIS_OPTS]) return m;
      const opts = { ...m[AXIS_OPTS], labelOffset };
      const next = Plot.axisY(opts);
      next[AXIS_OPTS] = opts;
      return next;
    }),
  });
}

/**
 * Tick format for a percent axis, with the decimals chosen from how much
 * ground the axis covers. A 0-8% vacancy axis reads "6%"; a 2.4-3.1% yield
 * axis still needs "2.8%", and a hair-thin spread needs two places. The
 * reference chart's axis is whole percents, and the precise value is always
 * one hover (or the data table) away, so the axis itself stays uncluttered.
 *
 * Values are already scaled to percent (3.41 means 3.41%), matching how every
 * percent series on the site is stored.
 */
export function percentTickFormat(domain) {
  const [lo, hi] = domain || [];
  const span = Number.isFinite(lo) && Number.isFinite(hi) ? Math.abs(hi - lo) : 0;
  const places = span >= 4 ? 0 : span >= 1 ? 1 : 2;
  // Plot hands a tick format (value, index, allTicks). A taller plot — the
  // fixed-size PNG export, a wide card — can get half-percent ticks on a
  // whole-percent axis, which printed as "5%, 5%". Add places until every
  // tick reads differently.
  return (v, _i, ticks) => `${Number(v).toFixed(distinctPlaces(ticks, places))}%`;
}

/**
 * A percent axis that tops out at 10% or less is ticked every 1%: Plot's own
 * choice depends on the plot's height, so the same 0-8% vacancy chart read
 * every 1% on one card and every 2% on another. Returns the whole-percent
 * domain and its ticks, or null when the rule does not apply: a span over
 * ten points (Plot's 2% / 5% steps suit it) or under three (a 0-1.3% axis
 * needs finer steps than 1%).
 *
 * @param {number[]} domain  [lo, hi] of the data, in percent
 * @returns {{ domain: number[], ticks: number[] } | null}
 */
export function wholePercentAxis(domain) {
  const [a, b] = domain || [];
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const lo = Math.floor(Math.min(a, b) + 1e-9);
  const hi = Math.ceil(Math.max(a, b) - 1e-9);
  if (hi - lo < 3 || hi - lo > 10) return null;
  const ticks = [];
  for (let v = lo; v <= hi; v++) ticks.push(v);
  return { domain: [lo, hi], ticks };
}

/**
 * Tick format for a floor-area axis. "3,500,000 sf" is the widest label on
 * the site and pushes the plot into a narrow strip; the axis reads "3.5M sf"
 * / "500K sf" instead, scaled by how much ground the axis covers, with
 * trailing zeros dropped ("1M sf", not "1.0M sf"). The exact figure stays in
 * the hover tip, the chips and the data table (INDICATOR_FMT.sf).
 */
export function sfTickFormat(domain) {
  const [lo, hi] = domain || [];
  const max = Math.max(Math.abs(Number(lo)) || 0, Math.abs(Number(hi)) || 0);
  const [div, suffix] = max >= 1e6 ? [1e6, 'M'] : max >= 1e4 ? [1e3, 'K'] : [1, ''];
  return (v, _i, ticks) => {
    const scaled = Array.isArray(ticks) ? ticks.map(t => Number(t) / div) : null;
    const places = distinctPlaces(scaled, 0);
    const n = Number((Number(v) / div).toFixed(places));
    return n === 0 ? '0 sf' : `${n.toLocaleString()}${suffix} sf`;
  };
}

/**
 * Tick format for a persons axis (LFS employment). One scale for the whole
 * axis, picked from the domain: "5M" / "10M" when Canada is on it, "20k" /
 * "40k" for a single Manitoba industry — never the "0.1M" a fixed millions
 * scale gave. Trailing zeros drop; the exact figure stays in the hover tip,
 * the chips and the data table (INDICATOR_FMT.persons_thousands).
 */
export function personsTickFormat(domain) {
  const [lo, hi] = domain || [];
  const max = Math.max(Math.abs(Number(lo)) || 0, Math.abs(Number(hi)) || 0);
  const [div, suffix] = max >= 1e6 ? [1e6, 'M'] : max >= 1e4 ? [1e3, 'k'] : [1, ''];
  return (v, _i, ticks) => {
    const scaled = Array.isArray(ticks) ? ticks.map(t => Number(t) / div) : null;
    const places = distinctPlaces(scaled, 0);
    const n = Number((Number(v) / div).toFixed(places));
    return n === 0 ? '0' : `${n.toLocaleString()}${suffix}`;
  };
}

export function distinctPlaces(ticks, places) {
  if (!Array.isArray(ticks) || ticks.length < 2) return places;
  let p = places;
  while (p < 3 && new Set(ticks.map(t => Number(t).toFixed(p))).size < ticks.length) p++;
  return p;
}

/** Most month labels a short date axis carries. */
export const MAX_MONTH_TICKS = 6;

/**
 * Tick marks and format for a date x axis spanning [lo, hi].
 *
 * Up to three years: month ticks every 1/2/3/6/12 months, aligned to the
 * calendar, so there are at most MAX_MONTH_TICKS of them, labelled month +
 * year (Plot's own monthly ticks ran "Nov 2025Dec 2025" together on a
 * 10-month axis). Longer: one tick per year (or per 2/5/10 years on long
 * ranges), labelled with the year (Plot's quarterly ticks repeated it,
 * "2022 2022 2022").
 *
 * `quarters` (quarterly series, e.g. Yardi): short-axis ticks fall on
 * quarter starts, every 3/6/12 months, labelled "Q3 2023".
 *
 * @param {Date} lo
 * @param {Date} hi
 * `maxTicks` (year ticks only): the most labels the axis has room for; the
 * year step widens (1/2/5/10/20/25/50) until they fit.
 *
 * @param {{ quarters?: boolean, maxTicks?: number }} [opts]
 * @returns {{ ticks?: Date[], tickFormat: Function }}
 */
export function dateAxisTicks(lo, hi, { quarters = false, maxTicks = Infinity } = {}) {
  const y0 = lo?.getUTCFullYear?.(), y1 = hi?.getUTCFullYear?.();
  const monthYear = quarters
    ? (d) => `Q${Math.floor(d.getUTCMonth() / 3) + 1} ${d.getUTCFullYear()}`
    : (d) => d.toLocaleString('en-CA', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  if (!Number.isFinite(y0) || !Number.isFinite(y1)) return { tickFormat: monthYear };
  const m0 = y0 * 12 + lo.getUTCMonth(), m1 = y1 * 12 + hi.getUTCMonth();
  // Up to three years: month ticks (a 2024-02 to 2026-09 axis otherwise kept
  // only "2025" and "2026").
  if (m1 - m0 <= 36) {
    const step = (quarters ? [3, 6, 12] : [1, 2, 3, 6, 12]).find(k => Math.floor(m1 / k) - Math.ceil(m0 / k) + 1 <= MAX_MONTH_TICKS) || 12;
    const ticks = [];
    // Aligned to the calendar (every 3 months = Jan / Apr / Jul / Oct).
    for (let m = Math.ceil(m0 / step) * step; m <= m1; m += step) {
      const d = new Date(Date.UTC(Math.floor(m / 12), m % 12, 1));
      if (d >= lo && d <= hi) ticks.push(d);
    }
    return { ticks, tickFormat: monthYear };
  }
  const span = y1 - y0;
  // Step by span, then widen it until the labels fit `maxTicks` (a century of
  // farmland values every 10 years ran "193019401950…" together in a
  // half-width card).
  const STEPS = [1, 2, 5, 10, 20, 25, 50];
  let si = STEPS.indexOf(span <= 12 ? 1 : span <= 24 ? 2 : span <= 50 ? 5 : 10);
  const countFor = (k) => Math.floor(y1 / k) - Math.ceil(y0 / k) + 1;
  while (si < STEPS.length - 1 && countFor(STEPS[si]) > maxTicks) si++;
  const step = STEPS[si];
  const ticks = [];
  for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) {
    const d = new Date(Date.UTC(y, 0, 1));
    if (d >= lo && d <= hi) ticks.push(d);
  }
  // Yearly ticks fall on January, so a quarterly axis reads "Q1 2024".
  return { ticks, tickFormat: quarters ? monthYear : (d) => String(d.getUTCFullYear()) };
}

/**
 * Tick formatters for the four chart panels.
 */
export const fmt = {
  percent:   (v) => `${Number(v).toFixed(1)}%`,
  dollar:    (v) => `$${Math.round(Number(v)).toLocaleString()}`,
  pctChange: (v) => `${Number(v).toFixed(1)}%`,
};

/* --- Hover tooltip for year-based line charts ------------------------------ */

/**
 * A hover tip for a line chart keyed on a numeric year: hovering anywhere in a
 * year reads out every line's value at that year ("2023 / Total: $1,412 /
 * 1 Bedroom: $1,250"), the same behaviour as the Market Indicators charts
 * (indicator-chart.js buildTipRows). Lines are listed in `order` when given,
 * else in first-seen order. Returns an array of marks (empty when no rows) so
 * callers can spread it into `marks`.
 *
 * @param {Array<object>} rows   plotted rows
 * @param {object} o
 * @param {string} [o.x='year']  numeric year field
 * @param {string} [o.y='value'] value field
 * @param {string} o.z           series field (line label)
 * @param {(v:number)=>string} o.format  value formatter ($ / % / count)
 * @param {string[]} [o.order]   series order for the tip rows
 */
export function yearTipMarks(rows, { x = 'year', y = 'value', z, format, order } = {}) {
  const byYear = new Map();
  for (const r of rows || []) {
    const yr = Number(r[x]);
    const v = Number(r[y]);
    if (!Number.isFinite(yr) || r[y] == null || !Number.isFinite(v)) continue;
    if (!byYear.has(yr)) byYear.set(yr, []);
    byYear.get(yr).push({ label: r[z], value: v });
  }
  if (!byYear.size) return [];
  const rank = (lab) => { const i = order ? order.indexOf(lab) : -1; return i < 0 ? Infinity : i; };
  const tipRows = [...byYear.entries()].sort((a, b) => a[0] - b[0]).map(([yr, entries]) => {
    entries.sort((a, b) => rank(a.label) - rank(b.label));
    const nums = entries.map(e => e.value);
    return {
      year: yr,
      anchor: (Math.min(...nums) + Math.max(...nums)) / 2,
      text: [String(yr), ...entries.map(e => `${e.label}: ${format(e.value)}`)].join('\n'),
    };
  });
  return [Plot.tip(tipRows, Plot.pointerX({
    x: 'year', y: 'anchor', title: 'text', fontSize: 11, lineHeight: 1.3,
  }))];
}

/**
 * Hover tip for a bar mark: spread into the bar's options alongside a `title`
 * that names the bar and its formatted value — `Plot.barY(data, { ...,
 * title: d => `${d.area} · ${d.cat}: ${fmt(d.value)}`, ...BAR_TIP })`. Same
 * look as the line-chart tips; only shows on hover, so PNG exports are clean.
 */
export const BAR_TIP = { tip: { fontSize: 11, lineHeight: 1.3 } };

/* --- Fitting a plot to its card ------------------------------------------- */

/*
 * Observable Plot defaults to a 640px-wide SVG, and the stylesheet only lets
 * that shrink (`max-width: 100%`), never grow. On a wide monitor a chart card
 * is comfortably wider than 640, so the chart sat in the top-left corner of
 * its card with a band of white to the right — and, because the PNG export
 * rasterises the whole card, that band was baked into every exported image.
 *
 * Measuring the plot host and handing Plot an explicit width fixes both at
 * once: the chart fills the card on screen, and the export follows.
 */

/** Plot's own default, used when the host has no width to measure yet. */
export const PLOT_FALLBACK_WIDTH = 640;

/** Narrowest we will ask Plot to draw; below this the CSS scales it down. */
const PLOT_MIN_WIDTH = 420;

/**
 * The width to give a Plot spec so the chart fills `host`.
 *
 * A host inside a hidden tab panel measures 0 — every tab but the open one is
 * `hidden` — so fall back to Plot's default and let `fitPlotWidth` redraw at
 * the real width once the panel is shown.
 *
 * @param {Element} host   the element the SVG is appended to
 * @param {number} [fallback]
 * @returns {number} width in CSS pixels
 */
export function plotWidth(host, fallback = PLOT_FALLBACK_WIDTH) {
  const w = Math.round(host?.clientWidth || 0);
  return w > 0 ? Math.max(w, PLOT_MIN_WIDTH) : fallback;
}

/*
 * On-screen card shape. A chart card on screen has the proportions of its PNG
 * export (png-export.js: 1950 × 1050, i.e. 13:7), counted the way the export
 * counts it: title, subtitle, plot, legend and caption, without the blocks
 * the image leaves out (Download row, data table, explainer, stale banner,
 * latest-value chips). So the plot's height is whatever is left of
 * width × 7/13 once that chrome is taken off, with a floor so a narrow card
 * keeps a readable chart instead of a strip (Jason, 2026-12-09).
 */

/** Height over width of an exported chart image (1050 / 1950). */
export const CARD_ASPECT = 7 / 13;

/** A plot is never drawn shorter than this on screen. */
export const CARD_MIN_PLOT_H = 240;

/** Chrome assumed for a card that has not been measured yet. */
const CARD_DEFAULT_CHROME = 150;

/** Children of a card that the PNG export drops (see `.cmhc-exporting`). */
const SCREEN_ONLY = '.chart-actions, .cmhc-stale-warning, .cmhc-chart-table, .cmhc-latest-row, .cmhc-explainer, .chart-note';

const cardChrome = new WeakMap();   // card → measured chrome, px
const hostRedraw = new WeakMap();   // plot host → redraw (set by fitPlotWidth)
const settling = new WeakSet();     // cards being redrawn after a measurement

/**
 * Plot height that gives a card `cardWidth` wide the 13:7 shape, given the
 * height of everything in it that is not the plot.
 *
 * @param {number} cardWidth   the card's outer width, CSS px
 * @param {number} [chrome]    height of title, subtitle, legend, caption, padding
 * @returns {number} height in CSS pixels
 */
export function plotHeightForCard(cardWidth, chrome = CARD_DEFAULT_CHROME) {
  if (!Number.isFinite(cardWidth) || cardWidth <= 0) return CARD_MIN_PLOT_H;
  const c = Number.isFinite(chrome) ? chrome : CARD_DEFAULT_CHROME;
  return Math.max(CARD_MIN_PLOT_H, Math.round(cardWidth * CARD_ASPECT - c));
}

/** Height of the exported part of `card`, less a plot `plotH` px tall. */
function measureCardChrome(card, plotH) {
  const px = (v) => parseFloat(v) || 0;
  const cs = getComputedStyle(card);
  let total = px(cs.paddingTop) + px(cs.paddingBottom) + px(cs.borderTopWidth) + px(cs.borderBottomWidth);
  for (const el of card.children) {
    if (el.matches(SCREEN_ONLY)) continue;
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.position === 'absolute' || s.position === 'fixed') continue;
    total += el.offsetHeight + px(s.marginTop) + px(s.marginBottom);
  }
  return total - plotH;
}

/**
 * The height to draw a plot at so its card comes out 13:7 on screen.
 *
 * The chrome is not known until the card has been drawn once (a legend that
 * wraps, a two-line subtitle), so the first draw uses the last measurement —
 * or a typical figure — and the card is measured straight after the draw. If
 * that shows the height was off, the card is redrawn once at the right one.
 * `redraw` defaults to the one the card gave `fitPlotWidth`.
 *
 * A host in a hidden tab panel has no width: it gets the floor, and the
 * redraw that `fitPlotWidth` fires when the panel is shown sizes it properly.
 *
 * @param {Element} host        the plot host (inside a `.chart-card`)
 * @param {Function} [redraw]   redraws the card synchronously
 * @returns {number} height in CSS pixels
 */
export function cardPlotHeight(host, redraw) {
  const card = host?.closest?.('.chart-card');
  const width = card ? Math.round(card.offsetWidth || 0) : 0;
  if (!width) return CARD_MIN_PLOT_H;
  const height = plotHeightForCard(width, cardChrome.get(card));
  if (!settling.has(card)) {
    queueMicrotask(() => {
      if (!card.isConnected || !card.offsetWidth || card.classList.contains('cmhc-exporting')) return;
      const chrome = measureCardChrome(card, height);
      cardChrome.set(card, chrome);
      const fn = redraw || hostRedraw.get(host);
      if (!fn || Math.abs(plotHeightForCard(card.offsetWidth, chrome) - height) < 4) return;
      settling.add(card);
      try { fn(); } finally { settling.delete(card); }
    });
  }
  return height;
}

/**
 * Redraw a card when its plot host changes width: a window resize, the
 * sidebar-bearing tabs' layout shifting, or the panel simply becoming visible
 * (hidden panels measure 0, so the first draw used the fallback width).
 *
 * Small changes are ignored — a one-pixel scrollbar reflow is not worth a
 * redraw, and re-entering the observer from our own draw is how a resize loop
 * starts. The host is a plain block element whose width comes from the card,
 * never from the SVG inside it, so a redraw cannot widen it.
 *
 * @param {Element} host      the plot host to watch
 * @param {Function} redraw   called when the width moves materially
 * @returns {Function} stop watching
 */
export function fitPlotWidth(host, redraw) {
  if (host) hostRedraw.set(host, redraw);   // also how cardPlotHeight redraws
  if (!host || typeof ResizeObserver !== 'function') return () => {};
  let last = Math.round(host.clientWidth || 0);
  const ro = new ResizeObserver(() => {
    const now = Math.round(host.clientWidth || 0);
    if (now === 0 || Math.abs(now - last) < 8) return;
    last = now;
    redraw();
  });
  ro.observe(host);
  return () => ro.disconnect();
}
