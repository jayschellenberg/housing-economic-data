import { describe, it, expect } from 'vitest';
import { seriesIndex } from '../src/brokerage-data.js';
import {
  colliersWinnipeg, spreadSeries, spreadSummary, rateSpreads, spreadText, measureInput, editionTable,
} from '../src/newmark.js';

const ob = (period, date, geo, segment, metric, value) => ({
  publisher: 'Newmark', sector: 'investment', period, date, geo, segment, metric, value, unit: 'pct', src: 's1', page: 1, flag: '',
});
const data = {
  sources: [{ id: 's1', publisher: 'Newmark', sector: 'investment', period: '2025Q1', file: 'x.pdf' }],
  obs: [
    ob('2025Q1', '2025-03-31', 'Calgary', 'Industrial Class A', 'cap_rate', 5.5),
    ob('2025Q1', '2025-03-31', 'Calgary', 'Industrial Class B', 'cap_rate', 6.0),
    ob('2025Q3', '2025-09-30', 'Calgary', 'Industrial Class A', 'cap_rate', 5.75),
    ob('2025Q3', '2025-09-30', 'Calgary', 'Industrial Class B', 'cap_rate', 6.25),
    ob('2025Q1', '2025-03-31', 'Calgary', 'Industrial Class A', 'terminal_cap_rate', 6.0),
    ob('2025Q3', '2025-09-30', 'Calgary', 'Industrial Class A', 'terminal_cap_rate', 6.25),
    ob('2025Q1', '2025-03-31', 'Calgary', 'Industrial Class A', 'discount_rate', 6.25),
    ob('2025Q3', '2025-09-30', 'Calgary', 'Industrial Class A', 'discount_rate', 6.75),
    ob('2025Q1', '2025-03-31', 'Canada', 'Industrial Class A', 'cap_rate', 5.0),
  ],
};
const idx = seriesIndex(data);

const cap = (quarter, date, type, subtype, mid, firm = 'Colliers') => ({ quarter, date, market: 'Winnipeg', firm, type, subtype, mid });
const capData = {
  rows: [
    cap('2025 Q1', '2025-03-31', 'Industrial', 'Class A', 0.065),
    cap('2025 Q1', '2025-03-31', 'Industrial', 'Class B', 0.07),
    cap('2025 Q1', '2025-03-31', 'Industrial', 'Class A', 0.06, 'CBRE'),
    cap('2025 Q3', '2025-09-30', 'Industrial', 'Class A', 0.065),
    cap('2025 Q3', '2025-09-30', 'Industrial', 'Class B', 0.0725),
    cap('2025 Q1', '2025-03-31', 'Retail', 'Regional Mall', 0.08),
    cap('2025 Q1', '2025-03-31', 'Retail', 'Neighbourhood Strip', 0.07),
  ],
};

describe('Newmark: Winnipeg overlay and spreads', () => {
  it('averages Colliers Winnipeg classes per quarter, ignoring other firms', () => {
    expect(colliersWinnipeg(capData, 'Industrial')).toEqual([
      { period: '2025Q1', date: '2025-03-31', value: 6.75 },
      { period: '2025Q3', date: '2025-09-30', value: 6.875 },
    ]);
  });

  it('compares strip retail only (Newmark surveys strips, not malls)', () => {
    expect(colliersWinnipeg(capData, 'Retail').map(p => p.value)).toEqual([7]);
  });

  it('gives Winnipeg minus city in bps for matching editions, and summarises it', () => {
    const calgary = [{ period: '2025Q1', date: '2025-03-31', value: 5.75 }, { period: '2025Q3', date: '2025-09-30', value: 6.0 }];
    const s = spreadSeries(colliersWinnipeg(capData, 'Industrial'), calgary);
    expect(s.map(p => p.value)).toEqual([100, 88]);
    expect(spreadSummary(s)).toEqual({ latest: 88, latestPeriod: '2025Q3', average: 94, low: 88, high: 100, n: 2 });
    expect(spreadSummary([])).toBeNull();
  });

  it('turns cities off on charts and tables', () => {
    const only = new Set(['Calgary']);
    expect(measureInput('x', idx, 'Industrial', 'cap_rate', null, only).seriesMeta.map(m => m.geo)).toEqual(['Calgary']);
    expect(editionTable(idx, 'Industrial', '2025Q1', only).rows.every(r => r.geo === 'Calgary')).toBe(true);
    expect(measureInput('x', idx, 'Industrial', 'cap_rate').seriesMeta.map(m => m.geo)).toEqual(['Calgary', 'Canada']);
  });
});

describe('Newmark: typical spreads over going-in cap', () => {
  it('summarises terminal and discount minus going-in per edition', () => {
    const sp = rateSpreads(idx, 'Calgary', 'Industrial Class A');
    expect(sp.terminal).toMatchObject({ average: 50, low: 50, high: 50, n: 2 });
    expect(sp.discount).toMatchObject({ average: 88, low: 75, high: 100, n: 2 });
    expect(spreadText(sp.terminal)).toBe('+50 bps');
    expect(spreadText(sp.discount)).toBe('+88 bps (+75 to +100)');
    expect(spreadText(null)).toBe('**');
  });

  it('respects the chart start year', () => {
    expect(rateSpreads(idx, 'Calgary', 'Industrial Class A', 2026).terminal).toBeNull();
  });
});
