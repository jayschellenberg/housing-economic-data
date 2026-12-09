import { describe, it, expect } from 'vitest';
import { percentTickFormat, sfTickFormat, personsTickFormat, dateAxisTicks, unitLineStyle, UNIT_COLOURS, PALETTE, MIRROR_Y_MARGIN, mirrorYMarks, plotFitted, themed, frameMark, estimateTickWidth, yAxisRoom, plotWidth, plotHeightForCard, CARD_ASPECT, CARD_MIN_PLOT_H, PLOT_FALLBACK_WIDTH } from '../src/plot-theme.js';

describe('sfTickFormat', () => {
  it('reads millions compactly, dropping trailing zeros', () => {
    const f = sfTickFormat([0, 3.6e6]);
    const ticks = [0, 5e5, 1e6, 1.5e6, 2e6, 2.5e6, 3e6, 3.5e6];
    expect(ticks.map((t, i) => f(t, i, ticks)))
      .toEqual(['0 sf', '0.5M sf', '1M sf', '1.5M sf', '2M sf', '2.5M sf', '3M sf', '3.5M sf']);
  });
  it('uses thousands on a smaller axis and raw sf on a tiny one', () => {
    expect(sfTickFormat([0, 8e5])(2.5e5)).toBe('250K sf');
    expect(sfTickFormat([0, 900])(500)).toBe('500 sf');
  });
});

describe('personsTickFormat', () => {
  it('reads a Canada-scale axis in whole millions', () => {
    const f = personsTickFormat([0, 21.1e6]);
    const ticks = [0, 5e6, 10e6, 15e6, 20e6];
    expect(ticks.map((t, i) => f(t, i, ticks))).toEqual(['0', '5M', '10M', '15M', '20M']);
  });
  it('reads a Manitoba-industry axis in thousands, never "0.1M"', () => {
    const f = personsTickFormat([14000, 102000]);
    const ticks = [20e3, 40e3, 60e3, 80e3, 100e3];
    expect(ticks.map((t, i) => f(t, i, ticks))).toEqual(['20k', '40k', '60k', '80k', '100k']);
  });
  it('adds a decimal only when ticks would otherwise collide', () => {
    const f = personsTickFormat([0, 1.6e6]);
    const ticks = [0, 2e5, 4e5, 6e5, 8e5, 1e6, 1.2e6, 1.4e6];
    expect(f(1.2e6, 6, ticks)).toBe('1.2M');
    expect(f(1e6, 5, ticks)).toBe('1M');
  });
});

describe('percentTickFormat', () => {
  it('drops to whole percents on a wide axis, like the reference chart', () => {
    const f = percentTickFormat([0, 8]);       // vacancy, or the cap-vs-rate card
    expect(f(6)).toBe('6%');
    expect(f(0)).toBe('0%');
  });

  it('keeps one place when whole percents would flatten the axis', () => {
    const f = percentTickFormat([2.4, 3.9]);   // a tight yield window
    expect(f(2.8)).toBe('2.8%');
  });

  it('keeps two places on a hair-thin spread', () => {
    const f = percentTickFormat([3.40, 3.55]);
    expect(f(3.45)).toBe('3.45%');
  });

  it('falls back to two places when the domain is unusable', () => {
    expect(percentTickFormat(undefined)(3.456)).toBe('3.46%');
    expect(percentTickFormat([NaN, NaN])(3.456)).toBe('3.46%');
  });

  it('adds places when whole percents would repeat a tick label', () => {
    const f = percentTickFormat([0, 6]);
    const ticks = [0, 0.5, 1, 1.5, 2];
    expect(ticks.map((t, i) => f(t, i, ticks))).toEqual(['0.0%', '0.5%', '1.0%', '1.5%', '2.0%']);
    const whole = [0, 1, 2, 3];
    expect(whole.map((t, i) => f(t, i, whole))).toEqual(['0%', '1%', '2%', '3%']);
  });

  it('leaves only the ordinary gutter on the right (no mirrored axis)', () => {
    expect(MIRROR_Y_MARGIN).toBeLessThanOrEqual(20);
  });
});

describe('plotWidth', () => {
  it('fills the host it is given', () => {
    expect(plotWidth({ clientWidth: 831 })).toBe(831);
  });
  it('falls back to Plot\u2019s default when the host cannot be measured', () => {
    // Every tab panel but the open one is `hidden`, and a card can be built
    // before its section is attached — both measure zero.
    expect(plotWidth({ clientWidth: 0 })).toBe(PLOT_FALLBACK_WIDTH);
    expect(plotWidth(null)).toBe(PLOT_FALLBACK_WIDTH);
    expect(plotWidth(undefined, 500)).toBe(500);
  });
  it('does not draw narrower than the floor (the CSS scales it down instead)', () => {
    expect(plotWidth({ clientWidth: 240 })).toBeGreaterThanOrEqual(420);
  });
});

describe('plotHeightForCard', () => {
  it('makes the card 13:7: width × 7/13 less the chrome', () => {
    expect(CARD_ASPECT).toBeCloseTo(1050 / 1950, 10);
    // The export's own layout: a 750px card with 135px of chrome is 404 tall.
    expect(plotHeightForCard(750, 135) + 135).toBe(404);
    expect(plotHeightForCard(1300, 150)).toBe(550);
  });
  it('never goes below the floor on a narrow card', () => {
    expect(plotHeightForCard(500, 150)).toBe(CARD_MIN_PLOT_H);
    expect(plotHeightForCard(320, 150)).toBe(CARD_MIN_PLOT_H);
  });
  it('grows with the width and shrinks as the chrome grows', () => {
    expect(plotHeightForCard(1100, 150)).toBeGreaterThan(plotHeightForCard(900, 150));
    expect(plotHeightForCard(1100, 200)).toBeLessThan(plotHeightForCard(1100, 150));
  });
  it('falls back to the floor or the typical chrome on unusable input', () => {
    expect(plotHeightForCard(0)).toBe(CARD_MIN_PLOT_H);
    expect(plotHeightForCard(NaN, 150)).toBe(CARD_MIN_PLOT_H);
    expect(plotHeightForCard(1300, NaN)).toBe(plotHeightForCard(1300));
  });
});

describe('dateAxisTicks', () => {
  const d = (s) => new Date(s + 'T00:00:00Z');
  it('puts one tick per year on a multi-year axis, labelled once each', () => {
    const { ticks, tickFormat } = dateAxisTicks(d('2021-01-01'), d('2026-09-01'));
    expect(ticks.map(tickFormat)).toEqual(['2021', '2022', '2023', '2024', '2025', '2026']);
  });
  it('thins the ticks on long ranges', () => {
    const { ticks, tickFormat } = dateAxisTicks(d('1990-03-01'), d('2026-01-01'));
    expect(ticks.map(tickFormat)).toEqual(['1995', '2000', '2005', '2010', '2015', '2020', '2025']);
  });
  it('labels month and year on a short axis, at most six ticks', () => {
    const { ticks, tickFormat } = dateAxisTicks(d('2025-06-01'), d('2026-03-01'));
    expect(ticks.length).toBeLessThanOrEqual(6);
    expect(tickFormat(d('2025-09-01'))).toMatch(/Sep.*2025/);
  });
  it('uses six-monthly ticks on a 2-3 year axis', () => {
    const { ticks } = dateAxisTicks(d('2024-02-01'), d('2026-09-01'));
    expect(ticks.map(t => t.toISOString().slice(0, 7))).toEqual(['2024-07', '2025-01', '2025-07', '2026-01', '2026-07']);
  });
  it('labels quarters on a quarterly axis, on quarter starts', () => {
    const { ticks, tickFormat } = dateAxisTicks(d('2023-07-01'), d('2026-04-01'), { quarters: true });
    expect(ticks.map(tickFormat)).toEqual(['Q3 2023', 'Q1 2024', 'Q3 2024', 'Q1 2025', 'Q3 2025', 'Q1 2026']);
  });
  it('keeps quarter labels on a long quarterly axis', () => {
    const { ticks, tickFormat } = dateAxisTicks(d('2022-04-01'), d('2026-04-01'), { quarters: true });
    expect(ticks.map(tickFormat)).toEqual(['Q1 2023', 'Q1 2024', 'Q1 2025', 'Q1 2026']);
  });
  it('widens the year step until the labels fit maxTicks', () => {
    // 1921-2025 farmland: every 10 years is 10 labels; room for 6 → every 20.
    const { ticks, tickFormat } = dateAxisTicks(d('1921-01-01'), d('2025-01-01'), { maxTicks: 6 });
    expect(ticks.map(tickFormat)).toEqual(['1940', '1960', '1980', '2000', '2020']);
    // Plenty of room: unchanged from the span rule.
    expect(dateAxisTicks(d('1921-01-01'), d('2025-01-01'), { maxTicks: 40 }).ticks).toHaveLength(10);
  });
  it('spaces a ten-month axis every two months, on the calendar', () => {
    const { ticks } = dateAxisTicks(d('2025-11-01'), d('2026-09-01'));
    // Every second month from January: Nov, Jan, Mar, May, Jul, Sep.
    expect(ticks.map(t => t.toISOString().slice(0, 7))).toEqual(['2025-11', '2026-01', '2026-03', '2026-05', '2026-07', '2026-09']);
  });
});

describe('unitLineStyle', () => {
  it('colours units as the CMHC charts do, bedrooms dashed, total solid', () => {
    const meta = [{ id: 'c:Studio' }, { id: 'c:1-Bedroom' }, { id: 'c:All units' }, { id: 'c:Other' }];
    const unit = { 'c:Studio': 'bachelor', 'c:1-Bedroom': '1br', 'c:All units': 'total' };
    const { seriesColours, dashedIds } = unitLineStyle(meta, (id) => unit[id]);
    expect(seriesColours).toEqual({ 'c:Studio': PALETTE[0], 'c:1-Bedroom': PALETTE[1], 'c:All units': PALETTE[4] });
    expect(dashedIds).toEqual(['c:Studio', 'c:1-Bedroom']);
    expect(UNIT_COLOURS['0br']).toBe(UNIT_COLOURS.bachelor);
  });
});

describe('left y axis only, clear of its title', () => {
  // Plot puts the y title at x = marginLeft - labelOffset (rotated) and right-
  // aligns tick labels at x = marginLeft - tickSize - tickPadding.
  const fmt = (v) => Number(v).toLocaleString('en-CA');
  const render = (max, { viaMark = true } = {}) => plotFitted(themed({
    width: 640, height: 330,
    y: { label: viaMark ? null : 'Population', tickFormat: fmt, domain: [0, max] },
    marks: [
      ...(viaMark ? mirrorYMarks(fmt, { label: 'Population', labelOffset: 72 }) : []),
      frameMark(),
    ],
  }));
  const title = (el) => [...el.querySelectorAll('text')].find((t) => t.textContent === 'Population');
  // x of a text node: its own translate plus its group's.
  const tx = (n) => Number((n?.getAttribute?.('transform') || '').match(/translate\(([-\d.]+)/)?.[1] ?? 0);
  const xOf = (t) => tx(t) + tx(t.parentNode);
  const ticks = (el) => [...el.querySelectorAll('g[aria-label="y-axis tick label"] text')].map((t) => t.textContent);

  it('mirrorYMarks draws one axis, on the left', () => {
    const marks = mirrorYMarks(fmt, { label: 'x' });
    expect(marks).toHaveLength(1);
    const el = render(1e6);
    expect(el.querySelectorAll('g[aria-label="y-axis tick label"]')).toHaveLength(1);
  });

  for (const max of [1.8e6, 99e6]) {
    for (const viaMark of [true, false]) {
      it(`keeps the title clear of ${fmt(max)} tick labels (${viaMark ? 'axis mark' : 'scale label'})`, () => {
        const el = render(max, { viaMark });
        const widest = Math.max(...ticks(el).map((t) => estimateTickWidth(t)));
        const frameX = Number(el.querySelector('rect[aria-label="frame"]').getAttribute('x'));
        const tickLeftEdge = frameX - 8.5 - widest;   // tick labels end 8.5 px left of the frame
        const titleX = xOf(title(el));                // the rotated title's glyphs run ~14 px right of this
        expect(tickLeftEdge - titleX).toBeGreaterThanOrEqual(16);
        expect(titleX).toBeGreaterThanOrEqual(2);     // and it stays on the canvas
      });
    }
  }

  it('leaves small-number charts alone', () => {
    expect(yAxisRoom(estimateTickWidth('80%'), true).labelOffset).toBeLessThan(72);
    const el = render(100);
    expect(xOf(title(el))).toBeCloseTo(86 - 72 + 0.5, 5);   // Plot's half-pixel crispness shift
  });

  it('estimates 99,000,000 wider than 1,800,000', () => {
    expect(estimateTickWidth('99,000,000')).toBeGreaterThan(estimateTickWidth('1,800,000'));
  });
});
