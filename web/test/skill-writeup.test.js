import { describe, it, expect } from 'vitest';
import { checkWriteup, skillBlocks, forWord, wordCount } from '../src/skill-writeup.js';
import { CORE_HEADINGS, H } from '../src/area-sections.js';
import { sectionsOf } from '../src/neighbourhood-data.js';

const filler = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const good = () => ({
  id: 'csd-4602044', name: 'Steinbach', effectiveDate: '2026-12-16',
  assumptions: ['Area level: whole municipality.'],
  sections: [
    { heading: H.location, text: `Steinbach lies southeast of Winnipeg. ${filler(40)}.` },
    { heading: H.governmental, text: `The City has piped water and sewer. ${filler(40)}.` },
    { heading: H.socioEconomic, text: `Based on Statistics Canada information, manufacturing leads. Unemployment was 4.1% in November 2026. ${filler(40)}.` },
    { heading: H.demographic, text: 'The following summarizes and compares the local area across various demographic attributes and income levels, relative to Winnipeg and Manitoba, based on Statistics Canada Census data.' },
    { heading: H.environmental, text: `PTH 12 runs north to Winnipeg. The city has a hospital, an RCMP detachment, grocery stores, banks and schools to Grade 12. ${filler(30)}.` },
    { heading: H.landUse, text: `Commercial uses line Main Street.\n\nNew housing is in the south. ${filler(40)}.` },
    { heading: H.conclusion, text: 'Steinbach is the main service centre of the region. Growth is expected to continue.' },
  ],
  sources: [{ item: 'Unemployment', source: 'Statistics Canada, LFS 14-10-0387', url: 'https://example.org', date: '2026-12' }],
  workfile: ['Mill rate 2025: 20.1'], gaps: ['Servicing capacity horizon'], verify: [],
});

describe('checkWriteup (skill rules)', () => {
  it('passes a write-up that follows the skill', () => {
    const r = checkWriteup(good());
    expect(r.errors).toEqual([]);
    expect(r.words).toBe(wordCount(good().sections));
  });
  it('blocks wrong headings, dashes, mill rates, property-type words and population counts', () => {
    const bad = (patch) => { const r = good(); patch(r); return checkWriteup(r).errors.join(' '); };
    expect(bad(r => { r.sections[1].heading = 'Governmental'; })).toMatch(/Headings must be/);
    expect(bad(r => { r.sections[0].text += ' Winnipeg \u2014 north.'; })).toMatch(/dash/);
    expect(bad(r => { r.sections[1].text += ' The mill rate is 20.'; })).toMatch(/work-file/);
    expect(bad(r => { r.sections[5].text += ' Rental vacancy is low.'; })).toMatch(/Property-type/);
    expect(bad(r => { r.sections[0].text += ' It has 17,800 residents.'; })).toMatch(/Population/);
    expect(bad(r => { r.sections[0].text += ' It had a population of 17,800 in 2021.'; })).toMatch(/Population/);
    expect(bad(r => { r.sections[1].text += ' The lagoon has a design population of 32,150.'; })).not.toMatch(/Population/);
    expect(bad(r => { r.sections[2].text = 'Manufacturing leads.'; })).toMatch(/Based on Statistics Canada/);
    expect(bad(r => { r.sections[0].text += ' See [1].'; })).toMatch(/citation/);
    expect(bad(r => { r.sections[1].text += ' Zoning By-law 2245 applies.'; })).toMatch(/by-law number/);
    expect(bad(r => { r.sections[0].text += ' The area is defined by the municipal boundary.'; })).toMatch(/municipal boundary/);
    expect(bad(r => { r.sections[0].text += ' It is a vibrant community.'; })).toMatch(/Marketing language: "vibrant"/);
  });
  it('warns on word count, conclusion length and undated statistics', () => {
    const r = good(); r.sections[6].text = 'One sentence only.'; r.sections[0].text += ' Rents rose 5%.';
    const w = checkWriteup(r).warnings.join(' ');
    expect(w).toMatch(/two sentences/);
    const thin = good(); thin.sections[4].text = `PTH 12 runs north. ${filler(40)}.`;
    expect(checkWriteup(thin).warnings.join(' ')).toMatch(/few local services/);
    expect(w).toMatch(/No period given for: "Rents rose 5%\."/);
    const short = good(); short.sections.forEach(s => { s.text = s.text.split(' word0')[0]; });
    expect(checkWriteup(short).warnings.join(' ')).toMatch(/words; the skill asks for 300 to 400/);
  });
});

describe('skillBlocks and forWord', () => {
  it('lays the record out like the data-built write-ups, sources and work-file last', () => {
    const blocks = skillBlocks(good());
    const heads = blocks.filter(b => b.type === 'heading').map(b => b.text);
    expect(heads).toEqual([H.assumptions, ...CORE_HEADINGS, H.sources, H.gaps]);
    expect(blocks.filter(b => b.type === 'bullet').map(b => b.text)).toContain('Work-file: Mill rate 2025: 20.1');
  });
  it('copies only the report text, bold headings, one <p> per paragraph', () => {
    const { html, text } = forWord(sectionsOf(skillBlocks(good())));
    expect(html).toContain('<p style="margin:12pt 0 3pt 0"><b>Location</b></p>');
    expect(html).toContain('<p style="margin:0 0 6pt 0">Commercial uses line Main Street.</p>');
    expect(html).not.toMatch(/Assumptions|Sources|Data gaps|Mill rate/);
    expect(text.startsWith('Location\nSteinbach lies southeast')).toBe(true);
    expect(text).toMatch(/\n\nConclusion\nSteinbach is the main service centre/);
  });
  it('can place the census table after the demographic lead-in', () => {
    const table = { columns: ['Steinbach', 'Manitoba'], rows: [{ area: 'Median age (2021)', values: ['33.0', '38.4'] }] };
    const { html } = forWord(good().sections, { table });
    expect(html.indexOf('<table')).toBeGreaterThan(html.indexOf('The following summarizes'));
    expect(html.indexOf('<table')).toBeLessThan(html.indexOf('<b>Environmental Forces and Linkages</b>'));
  });
});
