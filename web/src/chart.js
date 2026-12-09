/*
 * Per-panel chart renderer. One call per chart card; the card is a div
 * with title + subtitle + plot + caption + actions, replaced on each
 * filter change.
 *
 * Drawing uses Observable Plot. Snapshot-stitched series (zone /
 * neighbourhood) may have year gaps; we break the line whenever the gap
 * to the prior point exceeds 1 year by setting `defined` on the line.
 *
 * The card styling matches the firm's appraisal chart template — bold
 * dark-red title, dashed light grid, framed plot, caption row with
 * "Source: CMHC" right-aligned.
 */

import * as Plot from '@observablehq/plot';
import { ticks as d3Ticks } from 'd3';
import { themed, fmt, PALETTE, gridMarks, frameMark, mirrorYMarks, percentTickFormat, wholePercentAxis, MIRROR_Y_MARGIN,
         plotWidth, cardPlotHeight, fitPlotWidth, plotFitted, yearTipMarks, BAR_TIP,
         dashPatternsFor, lineSwatchHtml } from './plot-theme.js';
import { escapeHtml } from './escape.js';
import { downloadCardPng, setExportRedraw } from './png-export.js';

const COUNT_FMT = (v) => Number(v).toLocaleString();

const Y_FMT = {
  'Vacancy Rate':                    fmt.percent,
  'Average Rent':                    fmt.dollar,
  'Median Rent':                     fmt.dollar,
  'Average Rent Change':             fmt.pctChange,
  'Rental Universe':                 COUNT_FMT,
  // Starts & Completions (Scss)
  'Absorbed Units':                  COUNT_FMT,
  'Unabsorbed Inventory':            COUNT_FMT,
  // Secondary Rental Market (Srms)
  'Condo Vacancy Rate':              fmt.percent,
  'Condo Average Rent':              fmt.dollar,
  'Condo Universe':                  COUNT_FMT,
  'Rental Condo Universe':           COUNT_FMT,
  'Percentage Condo used as Rental': fmt.percent,
};

const Y_LABEL = {
  'Vacancy Rate':                    'Vacancy Rate (%)',
  'Average Rent':                    'Average Rent ($)',
  'Median Rent':                     'Median Rent ($)',
  'Average Rent Change':             'Avg Rent Change (%)',
  'Rental Universe':                 'Universe (Units)',
  'Absorbed Units':                  'Units',
  'Unabsorbed Inventory':            'Units',
  'Condo Vacancy Rate':              'Vacancy Rate (%)',
  'Condo Average Rent':              'Average Rent ($)',
  'Condo Universe':                  'Units',
  'Rental Condo Universe':           'Units',
  'Percentage Condo used as Rental': '% of Universe',
};

/**
 * Year ticks for a lo..hi axis: both endpoint years always show (Plot's
 * default drops them on a tight domain), the ones between fall on multiples of
 * the step (every 1/2/5/10 years by span), and an in-between tick less than a
 * full step from an endpoint is dropped so the two labels cannot collide
 * (1991–2025 once ended "…2016 2021 2025" with the last two touching).
 */
export function yearAxisTicks(lo, hi) {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [];
  if (lo === hi) return [lo];
  const span = hi - lo;
  const step = span <= 12 ? 1 : span <= 24 ? 2 : span <= 50 ? 5 : 10;
  const ticks = [lo];
  for (let y = Math.ceil(lo / step) * step; y < hi; y += step) {
    if (y - lo >= step && hi - y >= step) ticks.push(y);
  }
  ticks.push(hi);
  return ticks;
}

/**
 * Build a chart card and append it to `container`.
 * Returns a `render(rows, sub)` function the caller invokes with the
 * filtered record array and a subtitle string.
 */
export function buildChartCard(container, { series }) {
  const card = document.createElement('section');
  card.className = 'chart-card';
  card.innerHTML = `
    <header class="chart-title">${escapeHtml(series)}</header>
    <p class="chart-sub" data-role="sub"></p>
    <div data-role="plot"></div>
    <div data-role="empty" class="text-xs text-neutral-500 mt-2" hidden>No data for this filter combination.</div>
    <div class="chart-caption">
      <span class="chart-caption-left" data-role="caption-left"></span>
      <span class="chart-source">Source: CMHC</span>
    </div>
    <div class="chart-actions">
      <button type="button" data-role="dl-png">Download PNG</button>
    </div>
  `;
  container.appendChild(card);

  const $sub      = card.querySelector('[data-role="sub"]');
  const $plot     = card.querySelector('[data-role="plot"]');
  const $empty    = card.querySelector('[data-role="empty"]');
  const $capLeft  = card.querySelector('[data-role="caption-left"]');
  const $png      = card.querySelector('[data-role="dl-png"]');

  let lastFilename = `cmhc_${series.replace(/\s+/g, '_').toLowerCase()}.png`;

  function draw(rows, sub, categoryOrder = [], meta = {}) {
    $plot.replaceChildren();
    // Left caption slot. The season/year range lives in the subtitle; this
    // slot is opt-in via meta.captionLeft (the Housing Starts tab uses it to
    // show the aggregate-line Median/Average). Cleared otherwise so the
    // caption row keeps "Source: CMHC" alone on the right.
    $capLeft.textContent = meta.captionLeft || '';

    if (!rows || rows.length === 0) {
      $sub.textContent = sub || '';
      $empty.hidden = false;
      $png.disabled = true;
      return;
    }
    $empty.hidden = true;
    $png.disabled = false;

    // Append the season + year-range to the subtitle. Built here (not in
    // main.js) because the year range comes from the filtered rows.
    const summary = summariseCaption(rows, meta);
    $sub.textContent = summary ? `${sub || ''} — ${summary}` : (sub || '');

    // Sort the colour domain by the canonical category order if provided.
    // categoryOrder is passed per-render so it tracks the active breakdown.
    const present = Array.from(new Set(rows.map(r => r.category)));
    const colorDomain = categoryOrder.length
      ? categoryOrder.filter(c => present.includes(c))
          .concat(present.filter(c => !categoryOrder.includes(c)))
      : present.sort();
    const dashedCats = dashedCategories(colorDomain, categoryOrder);
    // Each dashed category its own pattern, in legend order (as the colours).
    const dashOf = dashPatternsFor(colorDomain.filter(c => dashedCats.has(c)));

    // Sort within each category by year so the line draws in order, and
    // tag each row with the gap to the prior point in the same category
    // so we can break the line where snapshot data has missing years.
    const byCat = new Map();
    rows.forEach(r => {
      if (!byCat.has(r.category)) byCat.set(r.category, []);
      byCat.get(r.category).push({ ...r });
    });
    const lineData = [];
    byCat.forEach((arr) => {
      arr.sort((a, b) => a.year - b.year);
      arr.forEach((r, i) => {
        const gap = i > 0 ? (r.year - arr[i - 1].year) : 0;
        lineData.push({ ...r, _gap: gap });
      });
    });

    const yFormatter = Y_FMT[series] || ((v) => String(v));
    // Force the y-axis to start at 0 on every panel EXCEPT % change, which
    // can be negative. `nice: true` (set in themed()) rounds the bounds.
    const vals = rows.map(r => Number(r.value)).filter(Number.isFinite);
    const dataMin = vals.length ? Math.min(...vals) : 0;
    const dataMax = vals.length ? Math.max(...vals) : 0;
    const allowsNegative = series === 'Average Rent Change';
    const yDomain = allowsNegative
      ? [Math.min(0, dataMin), Math.max(0, dataMax)]
      : [0, Math.max(0, dataMax)];

    // Build a year-tick set so both endpoints (e.g., 2015 AND 2025) render.
    // Plot's default picks "nice" interior ticks and drops the endpoints
    // when the domain is tight.
    const yearsPresent = [...new Set(rows.map(r => r.year).filter(Number.isFinite))].sort((a, b) => a - b);
    const yMinYr = yearsPresent[0];
    const yMaxYr = yearsPresent[yearsPresent.length - 1];
    const tickYears = yearAxisTicks(yMinYr, yMaxYr);

    // Whole-percent ticks once the axis spans enough ground; the precise value
    // is still in the point tooltip and the tables. Non-percent panels (rents,
    // unit counts) keep their own formatter.
    const isPercentAxis = yFormatter === fmt.percent || yFormatter === fmt.pctChange;
    // A percent axis of ten points or less is ticked every 1% (wholePercentAxis).
    const wholePct = isPercentAxis ? wholePercentAxis(yDomain) : null;
    const yAxisDomain = wholePct ? wholePct.domain : yDomain;
    const yTickFormat = isPercentAxis ? percentTickFormat(yAxisDomain) : yFormatter;
    // The PNG export redraws at its own plot height, and Plot picks its y
    // ticks from that height, so the image ticked every 2% where the screen
    // showed every 1%. The export reuses the ticks of the last on-screen draw
    // (recorded below): the image always shows the axis the screen shows.
    const yTicks = wholePct ? wholePct.ticks
                 : exportH != null && screenYTicks ? screenYTicks : null;

    // Fill the card instead of leaving Plot at its 640px default (plotWidth);
    // the PNG export rasterises the whole card, white band included.
    const width = plotWidth($plot);

    const spec = themed({
      width,
      height: exportH ?? cardPlotHeight($plot),
      marginRight: MIRROR_Y_MARGIN,
      marginBottom: 52,      // room for the x-axis title under the tick labels
      x: {
        // Half-year padding on each side so the first/last tick labels
        // sit inside the frame instead of being clipped at the edge.
        domain: [yMinYr - 0.5, yMaxYr + 0.5],
        ticks:  tickYears,
        tickFormat: 'd',
        label: 'Year',
        labelOffset: 42,
      },
      y: {
        // The label rides on the explicit left-axis mark below (an explicit
        // axis replaces the implicit one, label and all).
        label: null,
        tickFormat: yTickFormat,
        domain: yAxisDomain,
      },
      // Plot's built-in legend is disabled; we render a custom legend under
      // the chart (one row when it fits) that can show dashed swatches.
      color: { domain: colorDomain, range: PALETTE, legend: false, label: null },
      marks: [
        ...gridMarks({ yTicks }),
        ...(allowsNegative ? [Plot.ruleY([0], { stroke: '#52525b', strokeWidth: 0.8 })] : []),
        // The aggregate ("Total" / "All") is one solid line mark; every other
        // category gets a mark of its own with its own dash pattern, so the
        // components differ by line style as well as colour (they used to
        // share one dash and differ only by hue). All marks share the colour
        // scale, so a category keeps its colour either way.
        ...[[lineData.filter(d => !dashedCats.has(d.category)), null],
            ...[...dashOf].map(([cat, dash]) => [lineData.filter(d => d.category === cat), dash])]
          .filter(([pts]) => pts.length)
          .map(([pts, dash]) => Plot.lineY(pts, {
            x: 'year',
            y: 'value',
            stroke: 'category',
            strokeWidth: 2.4,
            ...(dash ? { strokeDasharray: dash } : {}),
            defined: (d) => d.value != null && d._gap <= 1,
          })),
        ...mirrorYMarks(yTickFormat, { label: Y_LABEL[series] || null, labelOffset: 72, ticks: yTicks }),
        Plot.dot(rows, {
          x: 'year',
          y: 'value',
          fill: 'category',
          stroke: 'category',
          r: 2.6,
        }),
        frameMark(),
        ...yearTipMarks(rows, { z: 'category', format: yFormatter, order: colorDomain }),
      ],
    });

    const svgEl = plotFitted(spec);
    if (exportH == null) {
      // The ticks Plot drew: its default count is the y range over 35px.
      const ys = svgEl.scale('y');
      screenYTicks = yTicks
        || d3Ticks(ys.domain[0], ys.domain[1], Math.abs(ys.range[1] - ys.range[0]) / 35);
    }

    // Custom legend under the chart (see plotWrapWithLegend).
    $plot.appendChild(plotWrapWithLegend(svgEl, colorDomain, { lines: true, dashOf }));

    lastFilename = buildFilename(series, sub);
    // Export the entire card (title + subtitle + chart + legend + caption),
    // not just the chart SVG. We toggle a CSS marker class on the card so
    // the actions row (Download buttons) is hidden during capture.
    $png.onclick = () => downloadCard(card, lastFilename);
  }

  // Redraw when the card's width moves — a window resize, or the panel simply
  // becoming visible (a hidden tab measures zero, so the first draw used the
  // fallback width). Replaying the last render is all it takes.
  let lastRender = null;
  function render(rows, sub, categoryOrder = [], meta = {}) {
    lastRender = [rows, sub, categoryOrder, meta];
    draw(rows, sub, categoryOrder, meta);
  }
  fitPlotWidth($plot, () => { if (lastRender) draw(...lastRender); });
  // The PNG export redraws at its own fixed plot height (png-export.js).
  // with the y ticks of the last on-screen draw.
  let exportH = null;
  let screenYTicks = null;
  setExportRedraw(card, (h) => { exportH = h; if (lastRender) draw(...lastRender); });

  return { render, card };
}

/**
 * Draw a simple card's plot and keep it sized: at the card's width, at the
 * height that gives the card the shape of its PNG export (cardPlotHeight),
 * redrawn when the width moves, and redrawn by the export to fill the image.
 * For cards whose chart is one `build(width, height)` call (Census, Housing
 * Stock, Altus costs, RTB). The card may still be detached: it is drawn at
 * the fallback size and redrawn once it has a width.
 *
 * @param {Element} card     a `.chart-card` with a `[data-role="plot"]` host
 * @param {Function} build   (width, height) → the plot node
 */
export function mountCardPlot(card, build) {
  const host = card.querySelector('[data-role="plot"]');
  const draw = (height = null) =>
    host.replaceChildren(build(plotWidth(host), height ?? cardPlotHeight(host)));
  draw();
  fitPlotWidth(host, () => draw());
  setExportRedraw(card, draw);
}

// The aggregate category of a breakdown: "Total" on the CMHC rental tabs,
// "All" on Starts & Completions.
const AGGREGATE_CATEGORIES = new Set(['Total', 'All']);

/**
 * Which categories draw dashed. The individual categories dash and the
 * aggregate stays solid — but only on a breakdown that HAS an aggregate,
 * which is read off the canonical `categoryOrder` (so hiding "Total" with a
 * toggle doesn't flip the rest to solid). A chart with no aggregate at all —
 * Compare Areas, where each line is an area — keeps every line solid.
 */
export function dashedCategories(colorDomain, categoryOrder = []) {
  const known = categoryOrder.length ? categoryOrder : colorDomain;
  const hasAggregate = known.some(c => AGGREGATE_CATEGORIES.has(c));
  if (!hasAggregate) return new Set();
  return new Set(colorDomain.filter(c => !AGGREGATE_CATEGORIES.has(c)));
}

// Build the chart + legend wrapper (shared by the line cards and the bar
// cards). Plot's built-in legend renders horizontally above the SVG; our own
// sits under the plot, one row when it fits, and matches the appraisal
// template. Line cards (`lines`) get a line swatch in each series' own dash
// pattern (`dashOf`, category → pattern; absent = solid); bar cards keep
// square swatches.
function plotWrapWithLegend(svgEl, colorDomain, { lines = false, dashOf = new Map() } = {}) {
  const legendEl = document.createElement('div');
  legendEl.className = 'cmhc-plot-legend';
  colorDomain.forEach((cat, i) => {
    const colour = PALETTE[i % PALETTE.length];
    const item = document.createElement('div');
    item.className = 'cmhc-plot-legend-item';
    const swatch = lines
      ? lineSwatchHtml(colour, dashOf.get(cat))
      : `<span class="cmhc-plot-legend-swatch" style="background:${colour}"></span>`;
    item.innerHTML = `${swatch}<span class="cmhc-plot-legend-text"></span>`;
    item.querySelector('.cmhc-plot-legend-text').textContent = cat;
    legendEl.appendChild(item);
  });
  const wrap = document.createElement('div');
  wrap.className = 'cmhc-plot-wrap';
  wrap.appendChild(svgEl);
  wrap.appendChild(legendEl);
  return wrap;
}

/**
 * Build a grouped-bar chart card (same chrome as buildChartCard — title,
 * subtitle, plot + right-side area legend, "Source: CMHC" caption, Download
 * PNG). Used by the Rental Tables tab: each breakdown category is a facet, with
 * one bar per area. Returns a `render({ data, categories, areas, seriesType,
 * sub })` function; `data` is rows of `{ area, cat, value }`.
 */
export function buildBarCard(container, { title }) {
  const card = document.createElement('section');
  card.className = 'chart-card';
  card.innerHTML = `
    <header class="chart-title">${escapeHtml(title)}</header>
    <p class="chart-sub" data-role="sub"></p>
    <div data-role="plot"></div>
    <div data-role="empty" class="text-xs text-neutral-500 mt-2" hidden>No data for this combination.</div>
    <div class="chart-caption">
      <span class="chart-caption-left" data-role="caption-left"></span>
      <span class="chart-source">Source: CMHC</span>
    </div>
    <div class="chart-actions">
      <button type="button" data-role="dl-png">Download PNG</button>
    </div>
  `;
  container.appendChild(card);
  const $sub   = card.querySelector('[data-role="sub"]');
  const $plot  = card.querySelector('[data-role="plot"]');
  const $empty = card.querySelector('[data-role="empty"]');
  const $png   = card.querySelector('[data-role="dl-png"]');

  function draw({ data, categories, areas, seriesType, sub }) {
    $plot.replaceChildren();
    $sub.textContent = sub || '';
    if (!data || data.length === 0) { $empty.hidden = false; $png.disabled = true; return; }
    $empty.hidden = true; $png.disabled = false;

    const isVac = seriesType === 'vacancy';
    const yFmt = isVac ? (v) => `${v}%` : (v) => `$${Number(v).toLocaleString()}`;
    const maxV = Math.max(...data.map(d => d.value));
    const width = plotWidth($plot);
    const svgEl = plotFitted(themed({
      width,
      height: exportH ?? cardPlotHeight($plot), marginTop: 24, marginBottom: 22, marginLeft: 54,
      fx: { label: null, domain: categories },
      x: { axis: null, label: null, domain: areas },
      y: { label: isVac ? 'Vacancy Rate (%)' : 'Median Rent ($)', tickFormat: yFmt, domain: [0, maxV * 1.12] },
      color: { domain: areas, range: PALETTE, legend: false, label: null },
      marks: [
        ...gridMarks(),
        Plot.barY(data, { fx: 'cat', x: 'area', y: 'value', fill: 'area',
          title: (d) => `${d.area} · ${d.cat}: ${yFmt(d.value)}`, ...BAR_TIP }),
        frameMark(),
      ],
    }));
    $plot.appendChild(plotWrapWithLegend(svgEl, areas));
    $png.onclick = () => downloadCard(card, buildFilename(title, sub));
  }

  let lastRender = null;
  function render(args) {
    lastRender = args;
    draw(args);
  }
  fitPlotWidth($plot, () => { if (lastRender) draw(lastRender); });
  let exportH = null;
  setExportRedraw(card, (h) => { exportH = h; if (lastRender) draw(lastRender); });

  return { render, card };
}

function summariseCaption(rows, meta = {}) {
  if (!rows || rows.length === 0) return '';
  // Floor in case the caller is using fractional x values for sub-annual
  // periods (e.g. 2025.75 means Q4 2025 in the Housing Starts view).
  const years = rows.map(r => Math.floor(r.year)).filter(Number.isFinite);
  const yMin = Math.min(...years), yMax = Math.max(...years);
  const seasonPart = meta.season ? `${meta.season} ` : '';
  return `${seasonPart}${yMin}–${yMax}`;
}

function buildFilename(series, sub) {
  const today = new Date().toISOString().slice(0, 10);
  const safe = (s) => (s || '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `cmhc_${safe(sub)}_${safe(series)}_${today}.png`;
}

/**
 * Capture the entire chart card (title, subtitle, chart, legend, caption) as
 * a 1950 × 1050, 300 DPI PNG (png-export.js). The actions row holding the
 * Download buttons is left out of the image.
 */
export async function downloadCard(card, filename) {
  try {
    await downloadCardPng(card, filename, {
      filter: (node) => !(node.classList && node.classList.contains('chart-actions')),
    });
  } catch (err) {
    console.error('[chart export]', err);
  }
}
