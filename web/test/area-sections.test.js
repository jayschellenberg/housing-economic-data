import { describe, it, expect } from 'vitest';
import { H, CORE_HEADINGS, CONCLUSION_STUB, assembleBlocks } from '../src/area-sections.js';
import { buildCensusNarrative } from '../src/census-narrative.js';
import { buildCommunityNarrative } from '../src/community-narrative.js';
import { sectionsOf, oneParagraph, wordBlocks } from '../src/neighbourhood-data.js';

const trend = (population) => ({ population });
const steinbach = { uid: '4602044', name: 'Steinbach', level: 'CSD',
  trends: { '2011': trend(13000), '2016': trend(15800), '2021': trend(17800) },
  demo: { '2021': { median_age: 34, hh_income_median: 80000, tenure_total: 6000, tenure_owner: 4000 } } };
const heads = (blocks) => blocks.filter(b => b.type === 'heading').map(b => b.text);

describe('skill layout (neighbourhood-area-narrative-mb)', () => {
  it('assembles Assumptions, core sections in order, the conclusion stub, Sources and Data gaps', () => {
    const b = assembleBlocks([{ type: 'title', text: 'X' }],
      { [H.landUse]: 'Land.', [H.location]: 'Here.' }, { assumptions: ['A'], sources: ['S', null], gaps: [] });
    expect(heads(b)).toEqual([H.assumptions, H.location, H.landUse, H.conclusion, H.sources]);
    expect(b.find(x => x.type === 'para' && x.text === CONCLUSION_STUB)).toBeTruthy();
  });

  it('a municipality write-up follows the skill order and lists its sources and gaps', () => {
    const highways = { generatedAt: '2026-11-02', source: 'Manitoba Road Network 2023',
      csd: { '4602044': { through: ['PTH 12'], nearby: [], wpgKm: 34, wpgDir: 'southeast' } } };
    const { blocks } = buildCensusNarrative({ subject: steinbach, benchmarks: [], years: ['2011', '2016', '2021'], period: '2021', highways });
    const h = heads(blocks);
    const core = h.filter(x => CORE_HEADINGS.includes(x));
    expect(core).toEqual(CORE_HEADINGS.filter(x => core.includes(x)));     // in skill order
    expect(h[0]).toBe(H.assumptions);
    expect(h.slice(-2)).toEqual([H.sources, H.gaps]);
    const bullets = blocks.filter(b => b.type === 'bullet').map(b => b.text).join('\n');
    expect(bullets).toContain('Area level: Whole municipality');
    expect(bullets).toContain('population trend 2011 to 2021');
    expect(bullets).toContain('Manitoba Road Network 2023; straight-line distance to the city limits (compiled 2026-11-02)');
    expect(bullets).toMatch(/^Governmental: \[.*servicing type/m);
    expect(bullets).toMatch(/^Environmental: \[main hazard/m);
  });

  it('a community write-up uses the same headings', () => {
    const c = { name: 'Kleefeld', centre: { name: 'Steinbach', km: 20, dir: 'north' }, roads: { on: ['PTH 59'] },
      census: { pop21: 800, pop16: 700 }, facilities: { school: ['Kleefeld School'] } };
    const { blocks } = buildCommunityNarrative(c, 'Hanover (RM)');
    expect(heads(blocks)).toEqual([H.assumptions, H.location, H.environmental, H.conclusion, H.sources, H.gaps]);
  });

  it('copy and Word leave out work-file material as asked', () => {
    const { blocks } = buildCensusNarrative({ subject: steinbach, benchmarks: [], years: ['2011', '2016', '2021'], period: '2021' });
    const sections = sectionsOf(blocks);
    const one = oneParagraph(sections);
    expect(one).not.toMatch(/Area level|Statistics Canada, Census|\[/);
    const filled = sections.map(s => (s.heading === H.gaps ? { ...s, text: '• Servicing: piped water and sewer' } : s));
    expect(oneParagraph(filled)).toContain('Servicing: piped water and sewer.');
    const word = wordBlocks('T', sections, { notes: false }).filter(b => b.type === 'heading').map(b => b.text);
    expect(word).not.toContain(H.sources);
    expect(word).not.toContain(H.assumptions);
    expect(word).toContain(H.conclusion);
  });
});
