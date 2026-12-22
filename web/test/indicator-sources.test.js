import { describe, it, expect } from 'vitest';
import catalog from '../public/data/indicators/_catalog.json';
import { chartSources, sourceFilePrefix } from '../src/indicator-sources.js';


describe('PNG filename prefix', () => {
  const prefix = (id) => chartSources(catalog, id).filePrefix;

  it('names the publisher, not CMHC by default', () => {
    expect(prefix('crspi')).toBe('statcan');
    expect(prefix('policy_rates')).toBe('boc');
    expect(prefix('insolvency_construction')).toBe('osb');
  });

  it('names every publisher behind a mixed or calculated chart', () => {
    expect(prefix('rent_vs_wage_yoy').split('-').sort()).toEqual(['cmhc', 'statcan']);
    expect(prefix('arrears').split('-').sort()).toEqual(['cba', 'cmhc']);
    expect(prefix('feasibility')).toBe('statcan');
  });

  it('is left off when a publisher has no tag', () => {
    expect(sourceFilePrefix(['statscan', 'somebody_new'])).toBe('');
  });

  it('is known for every catalog chart, and says cmhc only for CMHC data', () => {
    for (const id of Object.keys(catalog.charts)) {
      if (!catalog.series.some(s => s.chartId === id)) continue;
      const { filePrefix, items } = chartSources(catalog, id);
      expect(filePrefix, id).not.toBe('');
      expect(filePrefix.includes('cmhc'), id).toBe(items.some(i => i.citation.startsWith('CMHC')));
    }
  });
});

describe('chartSources', () => {
  it('cites a single StatsCan table with its number, title, DOI and vectors', () => {
    const { short, items } = chartSources(catalog, 'nhpi');
    expect(short).toBe('Statistics Canada, Table 18-10-0205-01');
    expect(items).toHaveLength(1);
    expect(items[0].citation).toContain('New housing price index, monthly');
    expect(items[0].citation).toContain('https://doi.org/10.25318/1810020501-eng');
    expect(items[0].url).toContain('pid=1810020501');
    expect(items[0].detail).toMatch(/^Vectors: v\d+/);
  });

  it('resolves derived series to the published tables behind them', () => {
    const { short, items } = chartSources(catalog, 'feasibility');
    expect(short).toBe('Statistics Canada, Tables 18-10-0205-01 & 18-10-0289-01 (calculated)');
    expect(items).toHaveLength(2);
  });

  it('names Bank of Canada series codes', () => {
    const { short } = chartSources(catalog, 'policy_rates');
    expect(short).toBe('Bank of Canada, series CBC20210 & V80691311');
  });

  it('falls back to publisher names when the full list would crowd the subtitle', () => {
    const { short, items } = chartSources(catalog, 'cpi_core');
    expect(short).toBe('Statistics Canada, Table 18-10-0004-01; Bank of Canada (calculated)');
    expect(items.length).toBe(4);
  });

  it('gives every Market Indicators chart at least one source', () => {
    const groups = catalog.displayGroups;
    for (const [id, c] of Object.entries(catalog.charts)) {
      if ((groups[c.displayGroup]?.tab || 'indicators') !== 'indicators') continue;
      if (!catalog.series.some(s => s.chartId === id)) continue;
      expect(chartSources(catalog, id).items.length, id).toBeGreaterThan(0);
    }
  });
});

describe('chartSources for the visible series only', () => {
  it('drops a table when the lines it feeds are filtered out', () => {
    const ids = new Set(['statscan.unemployment.manitoba']);
    const { short, items } = chartSources(catalog, 'unemployment_rate', ids);
    expect(short).toBe('Statistics Canada, Table 14-10-0287-01');
    expect(items).toHaveLength(1);
  });
});

describe('chartSources on the Agriculture tab', () => {
  it('has an official title for every StatsCan table an agriculture chart uses', () => {
    const ag = new Set(Object.entries(catalog.displayGroups)
      .filter(([, g]) => g?.tab === 'agriculture').map(([id]) => id));
    const charts = new Set(catalog.series.filter(s => ag.has(s.displayGroup) && s.chartId).map(s => s.chartId));
    for (const id of charts) {
      for (const item of chartSources(catalog, id).items) {
        expect(item.citation, id).toMatch(/Table \d\d-\d\d-\d{4}-01 {2}\S/);
      }
    }
  });
});

describe('capVsInterestSources', async () => {
  const { capVsInterestSources, ALL_FIRMS } = await import('../src/cap-vs-interest.js');
  const rateMeta = [
    { id: 'boc.policy_target', provider: 'boc', seriesId: 'V39079', sourceUrl: 'https://www.bankofcanada.ca/valet/series/V39079', chartLabel: 'Overnight Target' },
    { id: 'boc.goc_5yr', provider: 'boc', seriesId: 'BD.CDN.5YR.DQ.YLD', sourceUrl: 'https://www.bankofcanada.ca/valet/series/BD.CDN.5YR.DQ.YLD', chartLabel: '5-Year Bond Yield' },
  ];

  it('lists each BoC series, then the cap-rate reports without a link', () => {
    const items = capVsInterestSources(rateMeta, ['Office', 'Retail'], 'Colliers');
    expect(items.map(i => i.citation)).toEqual([
      'Bank of Canada, Valet series V39079',
      'Bank of Canada, Valet series BD.CDN.5YR.DQ.YLD',
      'Colliers Winnipeg — quarterly Winnipeg cap rate market reports (Low–High ranges by property type and class)',
    ]);
    expect(items[0].detail).toBe('Used for: Overnight Target');
    expect(items[2].url).toBeUndefined();
    expect(items[2].detail).toContain('Office CR, Retail CR');
  });

  it('names every firm for the all-firms average, and no report without cap rates', () => {
    expect(capVsInterestSources(rateMeta, ['Office'], ALL_FIRMS)[2].citation)
      .toMatch(/^Colliers Winnipeg, CBRE, Cushman & Wakefield — /);
    expect(capVsInterestSources(rateMeta, [], 'Colliers')).toHaveLength(2);
  });
});
