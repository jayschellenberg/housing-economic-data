import { describe, it, expect } from 'vitest';
import {
  winnipegSeries, autoLabels, changeRows, labelBelow, monthsBetween, addMonths, monthLabel, resolveEnd, placeLabels,
} from '../src/mls-hpi-data.js';

describe('months', () => {
  it('counts and moves across year ends', () => {
    expect(monthsBetween('2025-11', '2026-02')).toBe(3);
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2025-12', 1)).toBe('2026-01');
    expect(addMonths('2026-11', -60)).toBe('2021-11');
    expect(monthLabel('2022-05')).toBe('May 2022');
  });
});

describe('winnipegSeries', () => {
  it('reads every type and leaves out missing cells without shifting months', () => {
    const s = winnipegSeries({ winnipeg: {
      release: 'x.zip', dates: ['2026-01-01', '2026-02-01', '2026-03-01'],
      benchmark: { composite: [100, null, 120] }, hpi: { apartment: [1, 2, 3] },
    } });
    expect(s.full).toBe(true);
    expect([...s.benchmark.composite]).toEqual([['2026-01', 100], ['2026-03', 120]]);
    expect(s.hpi.apartment.get('2026-02')).toBe(2);
  });
  it('falls back to the single-family records of an older file', () => {
    const s = winnipegSeries({ records: [
      { id: 'mls.hpi.winnipeg.sf', date: '2026-01-01', value: 400000 },
      { id: 'mls.hpi.calgary.sf', date: '2026-01-01', value: 1 },
    ] });
    expect(s.full).toBe(false);
    expect([...s.benchmark.single_family]).toEqual([['2026-01', 400000]]);
  });
  it('says whether the figures are seasonally adjusted, null when the file does not', () => {
    const w = { dates: ['2026-01-01'], benchmark: { composite: [1] } };
    expect(winnipegSeries({ winnipeg: { ...w, seasonallyAdjusted: false } }).adjusted).toBe(false);
    expect(winnipegSeries({ winnipeg: { ...w, seasonallyAdjusted: true } }).adjusted).toBe(true);
    expect(winnipegSeries({ winnipeg: { ...w, seasonallyAdjusted: null } }).adjusted).toBeNull();
  });
  it('is null with nothing to show', () => {
    expect(winnipegSeries(null)).toBeNull();
    expect(winnipegSeries({ records: [] })).toBeNull();
  });
});

describe('changeRows', () => {
  const map = new Map([['2024-07', 100], ['2025-07', 110], ['2026-06', 125], ['2026-07', 121], ['2026-08', 130]]);
  it('measures each start to the end month and annualizes by compounding', () => {
    const rows = changeRows(map, ['2026-06', '2024-07', '2025-07'], '2026-07');
    expect(rows.map((r) => [r.month, r.months, r.change, r.short]))
      .toEqual([['2024-07', 24, 21, false], ['2025-07', 12, 11, false], ['2026-06', 1, -4, true]]);
    expect(rows[0].pct).toBeCloseTo(0.21);
    expect(rows[0].annualized).toBeCloseTo(0.10);
    expect(rows[1].annualized).toBeCloseTo(rows[1].pct);
  });
  it('skips the end month, later months and months with no figure', () => {
    expect(changeRows(map, ['2026-07', '2026-08', '2020-01'], '2026-07')).toEqual([]);
  });
});

describe('labels', () => {
  const map = new Map([['2026-01', 5], ['2026-02', 9], ['2026-03', 2], ['2026-04', 9]]);
  it('starts with the high and the low in range, the later month on a tie', () => {
    expect(autoLabels(map, '2026-01', '2026-04')).toEqual(['2026-03', '2026-04']);
    expect(autoLabels(map, '2026-01', '2026-02')).toEqual(['2026-01', '2026-02']);
  });
  it('puts a trough label under the line and a peak label over it', () => {
    expect(labelBelow(map, '2026-03')).toBe(true);
    expect(labelBelow(map, '2026-02')).toBe(false);
  });
});

describe('resolveEnd', () => {
  const months = ['2026-01', '2026-02', '2026-03'];
  it('keeps a saved end month unless it is the first month or outside the range', () => {
    expect(resolveEnd(months, '2026-02', '2026-03')).toBe('2026-02');
    expect(resolveEnd(months, '2026-01', '2026-03')).toBe('2026-03');
    expect(resolveEnd(months, '2025-12', '2026-03')).toBe('2026-03');
    expect(resolveEnd(months, null, '2026-03')).toBe('2026-03');
  });
});

describe('placeLabels', () => {
  const frame = { top: 0, bottom: 300 };
  const item = (x, y, extra = {}) => ({ x, y, low: y, w: 40, h: 14, anchor: 'middle', below: false, ...extra });
  const clear = (items) => {
    const at = placeLabels(items, frame);
    for (let i = 0; i < at.length; i++) {
      expect(at[i].top).toBeGreaterThanOrEqual(0);
      expect(at[i].top + items[i].h).toBeLessThanOrEqual(300);
      for (let j = 0; j < i; j++) {
        const apart = Math.abs(at[i].left - at[j].left) >= 40 || Math.abs(at[i].top - at[j].top) >= 14;
        expect(apart).toBe(true);
      }
    }
  };
  it('leaves a lone label on the side it asked for', () => {
    expect(placeLabels([item(100, 150)], frame)).toEqual([{ left: 80, top: 128 }]);
    expect(placeLabels([item(100, 150, { below: true })], frame)).toEqual([{ left: 80, top: 158 }]);
  });
  it('goes under the lowest point, not over the lines between', () => {
    expect(placeLabels([item(100, 100, { low: 200, below: true })], frame)).toEqual([{ left: 80, top: 208 }]);
    expect(placeLabels([item(100, 10, { low: 200 })], frame)[0].top).toBe(208);
  });
  it('stays in the frame when neither side has room', () => {
    expect(placeLabels([item(100, 20, { low: 280, h: 90 })], frame)[0].top).toBe(0);
  });
  it('separates close lines and neighbouring months, inside the frame', () => {
    clear([item(100, 150), item(100, 151), item(100, 152)]);
    clear([item(100, 150), item(112, 149), item(124, 151)]);
    clear([item(100, 5), item(100, 6)]);
  });
});
