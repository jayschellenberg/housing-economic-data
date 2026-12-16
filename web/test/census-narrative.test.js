import { describe, it, expect } from 'vitest';
import { H, CONCLUSION_STUB } from '../src/area-sections.js';
import { buildCensusNarrative, regionStats, ratioPhrase, growthPhrase, proseName, landUsePara, planPara, schoolsHealthPara, vintageSentence, developmentPara } from '../src/census-narrative.js';

const YEARS = ['2006', '2011', '2016', '2021'];

const trend = (population, types = {}) => ({ population, households: 1, dwellings: 1, ...types });
const steinbach = {
  uid: '4602044', level: 'CSD', name: 'Steinbach (CY)',
  trends: {
    '2006': trend(11066), '2011': trend(13524), '2016': trend(15829),
    '2021': trend(17806, { single_detached: 3750, apt_lt5: 1490, apt_ge5: 250, semi_detached: 625,
      row_house: 295, apt_duplex: 260, movable: 160, other_attached: 10 }),
  },
  demo: { '2021': {
    median_hh_income: 72500, median_dwelling_val: 300000, median_rent: 1010,
    tenure_total: 6835, owner: 4220, period_total: 6835, built_1960: 585,
    built_2001_2005: 525, built_2006_2010: 985, built_2011_2015: 860, built_2016_2021: 870,
  } },
};
const manitoba = {
  uid: '46', level: 'PR', name: 'Manitoba',
  trends: { '2006': trend(1148401), '2011': trend(1208268), '2016': trend(1278365), '2021': trend(1342153) },
  demo: { '2021': { median_hh_income: 79500, median_dwelling_val: 304000, median_rent: 1040 },
          '2016': { median_hh_income: {}, median_dwelling_val: 275473, median_rent: 868 } },
};
// Only 2016–2021 trends here, so its growth rate covers a different span than
// Steinbach's 15 years and is left out of the growth comparison.
const wpgCma = {
  uid: '46602', level: 'CMA', name: 'Winnipeg (CMA)',
  trends: { '2016': trend(778489), '2021': trend(834678) },
  demo: { '2021': { median_hh_income: 83000, median_dwelling_val: 348000, median_rent: 1100 } },
};

const paras = (blocks) => blocks.filter(b => b.type === 'para').map(b => b.text).join('\n');
const bullets = (blocks) => blocks.filter(b => b.type === 'bullet').map(b => b.text).join('\n');

describe('ladders', () => {
  it('ratio phrases use broad bands', () => {
    expect(ratioPhrase(1.0)).toBe('broadly in line with');
    expect(ratioPhrase(0.9)).toBe('below');
    expect(ratioPhrase(0.6)).toBe('well below');
    expect(ratioPhrase(1.3)).toBe('well above');
  });
  it('prose names drop census type codes', () => {
    expect(proseName('Steinbach (CY)')).toBe('Steinbach');
    expect(proseName('Winnipeg (CMA)')).toBe('Winnipeg CMA');
    expect(proseName('Daniel McIntyre')).toBe('Daniel McIntyre');
  });
  it('growth phrases from the annual rate', () => {
    expect(growthPhrase(3)).toBe('grown strongly');
    expect(growthPhrase(1)).toBe('grown steadily');
    expect(growthPhrase(0.2)).toBe('remained essentially stable');
    expect(growthPhrase(-1)).toBe('declined');
  });
});

describe('regionStats', () => {
  it('computes changes, annual rates and shares', () => {
    const s = regionStats(steinbach, { years: YEARS, period: '2021' });
    expect(s.chg5).toBeCloseTo(12.49, 1);
    expect(s.chg15).toBeCloseTo(60.9, 1);
    expect(s.rateLong).toBeCloseTo(3.22, 1);
    expect(s.rateLongYears).toBe(15);
    expect(s.ownerShare).toBeCloseTo(61.7, 1);
    expect(s.post2000).toBeCloseTo(47.4, 1);
    expect(s.types.shares[0].key).toBe('single_detached');
  });
  it('treats zero population and {} as missing', () => {
    const r = { name: 'X', level: 'CMA', trends: { '2011': trend(0), '2021': trend(100) }, demo: { '2021': { median_hh_income: {} } } };
    const s = regionStats(r, { years: YEARS, period: '2021' });
    expect(s.chg5).toBeNull();
    expect(s.rateLong).toBeNull();
    expect(s.hhIncome).toBeNull();
  });
  it('caps the dwelling-mix year at the selected period', () => {
    expect(regionStats(steinbach, { years: YEARS, period: '2016' }).types).toBeNull();   // fixture has 2021 types only
  });
});

describe('buildCensusNarrative — general prose', () => {
  const { blocks, table } = buildCensusNarrative({ subject: steinbach, benchmarks: [manitoba, wpgCma], years: YEARS, period: '2021' });
  const text = paras(blocks);

  it('never states population counts, dollar figures or percentages', () => {
    expect(text).not.toMatch(/17,806|\$\d|\d%/);
  });
  it('reads long-run growth against benchmarks covering the same span', () => {
    expect(text).toContain('Over the past fifteen years, the population has grown strongly, faster than the province.');
  });
  it('contrasts a declining subject with growing benchmarks', () => {
    const shrinking = { ...steinbach, name: 'Oldtown', trends: { '2016': trend(10000), '2021': trend(9500) } };
    const { blocks: b } = buildCensusNarrative({ subject: shrinking, benchmarks: [manitoba], years: YEARS, period: '2021' });
    expect(paras(b)).toContain('Between the last two censuses, the population has declined, while the province continued to grow.');
  });
  it('flags a latest census that runs against a stable long-run trend', () => {
    const dip = { ...steinbach, name: 'Lakeside', trends: { '2006': trend(1000), '2016': trend(1080), '2021': trend(1050) } };
    const { blocks: b } = buildCensusNarrative({ subject: dip, benchmarks: [], years: YEARS, period: '2021' });
    expect(paras(b)).toContain('the population has remained essentially stable, with a slight decline in the most recent census period.');
  });
  it('groups incomes, values and rents that read the same', () => {
    expect(text).toContain('Household incomes are below the provincial and Winnipeg CMA levels, ' +
      'while home values and rents are broadly in line with the provincial level but below the Winnipeg CMA level.');
  });
  it('describes the housing mix and age in words', () => {
    expect(text).toContain('Housing is largely owner-occupied and consists of a mix of single-family homes and multi-unit dwellings.');
    expect(text).toContain('Much of the stock has been built since 2000.');
  });
  it('keeps tables and prose in Area 1/2/3 order', () => {
    const r = buildCensusNarrative({ subject: steinbach, benchmarks: [wpgCma, manitoba], years: YEARS, period: '2021' });
    expect(r.table.columns).toEqual(['Steinbach', 'Winnipeg CMA', 'Manitoba']);
    expect(paras(r.blocks)).toContain('Household incomes are below the Winnipeg CMA and provincial levels');
  });
  it('supporting table carries the numbers but no population count', () => {
    expect(table.columns).toEqual(['Steinbach', 'Manitoba', 'Winnipeg CMA']);
    expect(table.rows.map(r => r.area)).not.toContain('Population (2021)');
    expect(table.rows[0]).toEqual({ area: 'Population change, 2016–2021', values: ['+12.5%', '+5.0%', '+7.2%'] });
    expect(table.rows[2].values[0]).toBe('$72,500');
  });
  it('drops sentences without data, never printing **', () => {
    const { blocks: b16 } = buildCensusNarrative({ subject: steinbach, benchmarks: [manitoba], years: YEARS, period: '2016' });
    expect(paras(b16)).not.toContain('**');
    expect(paras(b16)).not.toContain('Household incomes');     // subject has no 2016 demo at all
    const single = { name: 'Newtown', level: 'CSD', trends: { '2021': trend(900) }, demo: {} };
    // Only the conclusion placeholder is left: the appraiser writes that.
    expect(paras(buildCensusNarrative({ subject: single, benchmarks: [manitoba], years: YEARS, period: '2021' }).blocks)).toBe(CONCLUSION_STUB);
  });

  describe('local economy (census_industry.json)', () => {
    // 4 sectors is enough to exercise top-3, drivers and the service-centre read.
    const sectors = [{ code: '11', label: 'Agriculture, forestry, fishing and hunting' }, { code: '31-33', label: 'Manufacturing' },
      { code: '44-45', label: 'Retail trade' }, { code: '62', label: 'Health care and social assistance' }];
    const prov = { uid: '46', name: 'Manitoba', level: 'PR', data: { 2021: { labourForce: 10000, notApplicable: 100, counts: [400, 1500, 3100, 5000] } } };
    const ind = (counts, commute = null) => ({ years: ['2021', '2016'], sectors, regions: [
      { uid: '4602044', name: 'Steinbach (CY)', level: 'CSD', data: { 2021: { labourForce: 1000, notApplicable: 10, counts, commute } } }, prov] });
    const commute = (withinCsd, otherCsdSameCd, otherCd) => ({ total: 100, withinCsd, otherCsdSameCd, otherCd, otherProv: 0 });
    const run = (industry, extra = {}) => buildCensusNarrative({ subject: steinbach, benchmarks: [manitoba, wpgCma], years: YEARS, period: '2021', industry, ...extra });
    const { blocks: b, industryTable } = run(ind([50, 300, 250, 400]));

    it('names leading sectors and the standout drivers in words', () => {
      // manufacturing LQ = 30/15 = 2.0 (driver); agriculture 5/4 = 1.25 (under LQ_MIN)
      expect(paras(b)).toContain('Employment is led by health care, manufacturing and retail. ' +
        'The local economy leans on manufacturing, which is notably more prominent than across the province.');
    });
    it('says diversified when nothing stands out; omits without data', () => {
      expect(paras(run(ind([40, 150, 310, 500])).blocks))
        .toContain('No single sector stands out relative to the province; the employment base is broadly diversified.');
      const r = run(ind([50, 300, 250, 400]), { period: '2016' });
      expect(paras(r.blocks)).not.toContain('Employment');
      expect(r.industryTable).toBeNull();
    });
    it('reads where residents work from commuting', () => {
      const near = { csd: { '4602044': { through: [], nearby: [], wpgKm: 34, wpgDir: 'southeast' } } };
      const far  = { csd: { '4602044': { through: [], nearby: [], wpgKm: 200, wpgDir: 'west' } } };
      expect(paras(run(ind([50, 300, 250, 400], commute(70, 20, 10))).blocks))
        .toContain('Most employed residents work within the community, so it functions as a local employment centre');
      expect(paras(run(ind([50, 300, 250, 400], commute(50, 10, 40)), { highways: near }).blocks))
        .toContain('About half of employed residents work locally, and much of the rest commute out of the region, largely toward Winnipeg.');
      expect(paras(run(ind([50, 300, 250, 400], commute(20, 10, 70)), { highways: far }).blocks))
        .toContain('Most employed residents commute out of the region for work, so the community functions partly as a bedroom community.');
      expect(paras(run(ind([50, 300, 250, 400], commute(10, 70, 20))).blocks))
        .toContain('Most employed residents work in neighbouring communities within the region rather than locally.');
    });
    it('reads a service-centre role only when residents also work locally', () => {
      // retail + health = 90% vs the province's 81%: +9 points over SERVICE_EXCESS.
      expect(paras(run(ind([20, 80, 400, 500], commute(70, 20, 10))).blocks)).toContain('role as a service centre for the surrounding area');
      expect(paras(run(ind([20, 80, 400, 500], commute(20, 10, 70))).blocks)).not.toContain('service centre');
    });
    it('adds named employers from local inputs and drops the employer stub', () => {
      const r = run(ind([50, 300, 250, 400]), { services: { checked: [], employers: ['District hospital', ' School division ', ''] } });
      expect(paras(r.blocks)).toContain('Major local employers include District hospital and School division.');
      expect(bullets(r.blocks)).not.toMatch(/Major employers/);
      expect(bullets(b)).toMatch(/^Major employers/m);
    });
    it('keeps the industry table with exact shares', () => {
      expect(industryTable.rows[0]).toEqual({ area: 'Labour force aged 15+', values: ['1,000', '10,000', '**'] });
      expect(industryTable.rows[1]).toEqual({ area: '62 Health care and social assistance', values: ['40.0%', '50.0%', '**'] });
    });
  });

  describe('location and access (mb_csd_highways.json)', () => {
    const hw = (rec) => ({ csd: { '4602044': rec } });
    const run = (h, subj = steinbach) => paras(buildCensusNarrative({ subject: subj, benchmarks: [], years: YEARS, period: '2021', highways: h }).blocks);

    it('rounds the Winnipeg distance to 5 km and names only the PTHs', () => {
      const t = run(hw({ through: ['PTH 12', 'PTH 52', 'PR 311'], nearby: [{ route: 'PR 303', km: 2.5, dir: 'south' }], wpgKm: 34, wpgDir: 'southeast' }));
      expect(t).toContain('Steinbach is located roughly 35 km southeast of Winnipeg.');
      expect(t).toContain('Steinbach is served by PTH 12 and PTH 52.');
      expect(t).not.toContain('PR 303');
    });
    it('names the main town the distance is measured from when it differs', () => {
      expect(run(hw({ through: ['PTH 52'], nearby: [], wpgKm: 34, wpgDir: 'southeast', adjoins: false, centre: 'Mitchell' })))
        .toContain('Steinbach is located roughly 35 km southeast of Winnipeg (measured from Mitchell).');
      expect(run(hw({ through: ['PTH 52'], nearby: [], wpgKm: 34, wpgDir: 'southeast', adjoins: false, centre: 'Steinbach' })))
        .not.toContain('measured from');
    });
    it('handles adjoining, nearby-only and fly-in cases', () => {
      expect(run(hw({ through: ['PTH 1', 'PTH 12', 'PR 206'], nearby: [], wpgKm: 0, wpgDir: 'east' })))
        .toMatch(/Steinbach adjoins the City of Winnipeg to the east\.[\s\S]*Steinbach is served by PTH 1 and PTH 12\./);
      expect(run(hw({ through: [], nearby: [{ route: 'PR 210', km: 1, dir: 'west' }, { route: 'PTH 59', km: 4, dir: 'west' }], wpgKm: 58, wpgDir: 'southeast' })))
        .toMatch(/Steinbach is located roughly 60 km southeast of Winnipeg\.[\s\S]*\nPTH 59 passes nearby\./);
      expect(run(hw({ through: ['PTH 12'], nearby: [], wpgKm: 22, wpgDir: 'southeast', adjoins: true, centre: 'Mitchell' })))
        .toMatch(/Steinbach adjoins the City of Winnipeg to the southeast\.[\s\S]*Steinbach is served by PTH 12\./);
      expect(run(hw({ through: [], nearby: [], wpgKm: 400, wpgDir: 'north' })))
        .toContain('reached by air, water or winter road');
    });
    it('drops the location stub when covered, keeps it otherwise; ignores non-CSD subjects', () => {
      const covered = buildCensusNarrative({ subject: steinbach, benchmarks: [], years: YEARS, period: '2021', highways: hw({ through: [], nearby: [], wpgKm: 30, wpgDir: 'east' }) }).blocks;
      expect(bullets(covered)).not.toMatch(/Location and access/);
      expect(bullets(buildCensusNarrative({ subject: steinbach, benchmarks: [], years: YEARS, period: '2021' }).blocks)).toMatch(/Location and access/);
      expect(run({ csd: { '46': { through: ['PTH 1'], nearby: [] } } }, manitoba)).not.toContain('served by');
    });
  });

  it('services checklist fills the paragraph and drops the stub', () => {
    const svc = { checked: ['grocery', 'school_k8', 'munioffice'], nearest: { name: 'Steinbach', km: 20 } };
    const { blocks: b } = buildCensusNarrative({ subject: steinbach, benchmarks: [], years: YEARS, period: '2021', services: svc });
    expect(paras(b)).toContain('Steinbach is a limited-service community');
    expect(bullets(b)).not.toMatch(/Services and amenities/);
  });
});

describe('buildCensusNarrative — Winnipeg mode', () => {
  const dm = {
    uid: 'WPG_NB:Daniel McIntyre', level: 'WPG_Nbhd', name: 'Daniel McIntyre',
    trends: { '2021': trend(9500) },
    demo: { '2021': { median_hh_income: 52000, median_dwelling_val: 220000, median_rent: 900, median_age: 36.5,
      period_total: 100, built_1960: 75 } },
  };
  const wpgCity = {
    uid: '4611040', level: 'CSD', name: 'Winnipeg (CY)',
    trends: { '2016': trend(705244), '2021': trend(749607) },
    demo: { '2021': { median_hh_income: 80000, median_dwelling_val: 330000, median_rent: 1100, median_age: 38.8 } },
  };
  const ctx = { areas: { 'WPG_NB:Daniel McIntyre': {
    sides: {
      north: { name: 'Notre Dame Avenue', kind: 'street' }, east: { name: 'Arlington Street', kind: 'street' },
      south: { name: 'Portage Avenue', kind: 'street' }, west: null,
    },
    through: ['Ellice Avenue', 'Sargent Avenue'],
    near: [{ name: 'Sherbrook Street', dir: 'west', m: 350 }, { name: 'St. James Street', dir: 'east', m: 900 }],
    rivers: [{ name: 'the Assiniboine River', m: 450 }],
    downtown: { km: 3.2, dir: 'west' },
    cluster: 'Downtown West', communityArea: 'Downtown', district: "Winnipeg's West End",
  } } };
  // Sector counts in sectors order; only two sectors so the shares are easy.
  const sectors = [{ code: '62', label: 'Health care and social assistance' }, { code: '44-45', label: 'Retail trade' }];
  const industry = { sectors, regions: [
    { uid: dm.uid, data: { '2021': { labourForce: 100, counts: [60, 40], commute: { total: 90, withinCsd: 88, otherCsdSameCd: 0, otherCd: 2, otherProv: 0 } } } },
    { uid: wpgCity.uid, data: { '2021': { labourForce: 1000, counts: [300, 700] } } },
  ] };
  const build = (over = {}) => buildCensusNarrative({ subject: dm, benchmarks: [wpgCity, manitoba], years: YEARS,
    period: '2021', industry, wpgContext: ctx, ...over });

  it('places the neighbourhood: city part + cluster, boundaries, district, arterials, rivers', () => {
    const t = paras(build().blocks);
    expect(t).toContain('Daniel McIntyre is in west-central Winnipeg, within the Downtown West neighbourhood cluster. ' +
      'The neighbourhood is bounded by Notre Dame Avenue to the north, Arlington Street to the east and Portage Avenue to the south. ' +
      "It forms part of Winnipeg's West End and lies about 3 km west of downtown.");
    expect(t).toContain('Ellice Avenue and Sargent Avenue run through the neighbourhood, which lies just west of Sherbrook Street and east of St. James Street.');
    expect(t).toContain('It is close to the Assiniboine River.');
  });
  it('a feature holding two sides reads once, and boundary rivers are not repeated', () => {
    const c = structuredClone(ctx);
    const a = c.areas[dm.uid];
    a.sides = { north: { name: 'the Red River', kind: 'river' }, east: { name: 'the Red River', kind: 'river' }, south: { name: 'Main Street', kind: 'street' }, west: null };
    a.rivers = [{ name: 'the Red River', m: 0 }]; a.through = []; a.near = [];
    const t = paras(build({ wpgContext: c }).blocks);
    expect(t).toContain('The neighbourhood is bounded by the Red River to the north and east and Main Street to the south.');
    expect(t).not.toContain('close to the Red River');
  });
  it('reads employment against the city, without commuting or services', () => {
    const nar = build();
    const t = paras(nar.blocks);
    expect(nar.blocks.some(b => b.type === 'heading' && b.text === H.economic)).toBe(true);
    expect(t).toContain('Employed residents work mainly in health care and retail.');
    expect(t).toContain('Compared with the city as a whole, residents are notably more concentrated in health care.');
    expect(t).not.toMatch(/commut|work locally|service centre/);
  });
  it('adds vintage, development plan and schools from the character file', () => {
    const c = structuredClone(ctx);
    c.areas[dm.uid].character = { structure: { mature: 1 }, vintage: { p25: 1907, p50: 1911, p75: 1922, units: 2600 },
      schools: ['General Wolfe School', 'Daniel McIntyre Collegiate Institute'], nearestHospital: { name: 'Health Sciences Centre', km: 0.6 } };
    const nar = build({ wpgContext: c });
    const t = paras(nar.blocks);
    expect(t).toContain('The bulk of the housing stock was built between 1907 and 1922.');
    expect(t).not.toContain('generally older');
    expect(t).toContain('Daniel McIntyre is designated a Mature Community');
    expect(t).toContain('Schools within the neighbourhood include Daniel McIntyre Collegiate Institute and General Wolfe School.');
    const heads = nar.blocks.filter(b => b.type === 'heading').map(b => b.text);
    // Skill order: plan under governmental forces, schools under linkages, life cycle last.
    expect(heads.indexOf(H.governmental)).toBeGreaterThan(heads.indexOf(H.social));
    expect(heads.indexOf(H.environmental)).toBeGreaterThan(heads.indexOf(H.governmental));
    const after = (h) => nar.blocks[nar.blocks.findIndex(b => b.text === h) + 1].text;
    expect(after(H.governmental)).toMatch(/^Under the City's OurWinnipeg development plan/);
    expect(after(H.environmental)).toContain('Schools within the neighbourhood');
    expect(after(H.landUse)).toMatch(/stable stage of its life cycle/);
    expect(bullets(nar.blocks)).not.toContain('Life cycle: [');
    expect(bullets(nar.blocks)).toContain('Character: [general feel');
    expect(bullets(nar.blocks)).not.toContain('Schools and character');
  });
  it('uses Winnipeg stubs and drops the location stub once context exists', () => {
    expect(bullets(build().blocks)).not.toContain('Location:');
    expect(bullets(build().blocks)).toContain('Zoning and land use');
    expect(bullets(build({ wpgContext: null }).blocks)).toContain('Location: [boundary streets');
    expect(bullets(build().blocks)).not.toContain('Major employers');
  });
  it('joins same-direction comparisons with "and", not "but"', () => {
    expect(paras(build().blocks)).toContain('rents are well below the Winnipeg level and below the provincial level');
  });
  it('groups nearby arterials in the same direction', () => {
    const c = structuredClone(ctx);
    c.areas[dm.uid].through = [];
    c.areas[dm.uid].near = [{ name: 'Portage Avenue', dir: 'north', m: 450 }, { name: 'Broadway', dir: 'north', m: 700 }];
    expect(paras(build({ wpgContext: c }).blocks)).toContain('The neighbourhood lies north of Portage Avenue and Broadway.');
    c.areas[dm.uid].near = [{ name: 'Disraeli Freeway', dir: 'north', m: 900 }];
    expect(paras(build({ wpgContext: c }).blocks)).toContain('The neighbourhood lies north of the Disraeli Freeway.');
  });
  it('lands downtown areas without a distance', () => {
    const c = structuredClone(ctx); c.areas[dm.uid].downtown = { km: 0.8, dir: 'north' };
    const t = paras(build({ wpgContext: c }).blocks);
    expect(t).toContain('Daniel McIntyre is in central Winnipeg, within the Downtown West neighbourhood cluster.');
    expect(t).toContain("It forms part of Winnipeg's West End, next to downtown.");
    c.areas[dm.uid].district = 'downtown Winnipeg';
    expect(paras(build({ wpgContext: c }).blocks)).toContain('It forms part of downtown Winnipeg.');
    delete c.areas[dm.uid].district;
    expect(paras(build({ wpgContext: c }).blocks)).toContain('It lies in or next to downtown Winnipeg.');
  });
  it('names outer areas by part of the city, and no district means a plain downtown distance', () => {
    const c = structuredClone(ctx);
    Object.assign(c.areas[dm.uid], { downtown: { km: 9.4, dir: 'northwest' }, district: undefined });
    const t = paras(build({ wpgContext: c }).blocks);
    expect(t).toContain('Daniel McIntyre is in the northwest portion of Winnipeg, within the Downtown West neighbourhood cluster.');
    expect(t).toContain('It lies about 9 km northwest of downtown Winnipeg.');
  });
  it('inner diagonals read as central; outer cardinals as the northern portion etc.', () => {
    const c = structuredClone(ctx);
    c.areas[dm.uid].downtown = { km: 3, dir: 'southwest' };
    expect(paras(build({ wpgContext: c }).blocks)).toContain('Daniel McIntyre is in central Winnipeg,');
    c.areas[dm.uid].downtown = { km: 7, dir: 'north' };
    expect(paras(build({ wpgContext: c }).blocks)).toContain('Daniel McIntyre is in the northern portion of Winnipeg,');
  });
  it('keeps population growth out of Location and in Demographics', () => {
    const nar = build({ subject: { ...dm, trends: { '2016': trend(9000), '2021': trend(9500) } } });
    const after = (h) => nar.blocks[nar.blocks.findIndex(b => b.text === h) + 1].text;
    expect(after(H.location)).not.toMatch(/population/);
    expect(after(H.social)).toMatch(/^Between the last two censuses, the population has grown/);
  });
  it('opens demographics with age, then values and the age of the stock', () => {
    const nar = build();
    expect(nar.blocks.some(b => b.type === 'heading' && b.text === H.social)).toBe(true);
    const t = paras(nar.blocks);
    expect(t).toMatch(/The local population is slightly younger than Winnipeg( and the province)?/);
    expect(t).toContain('The housing stock is generally older, with most homes built in 1960 or earlier.');
  });

  // Logan-C.P.R. (2026-11-27): 240 -> 1,023 residents read "grown strongly".
  describe('small and industrial neighbourhoods', () => {
    const logan = { ...dm, uid: 'WPG_NB:Logan', name: 'Logan', trends: { '2006': trend(300), '2016': trend(240), '2021': trend(1023) } };
    const ind = (over = {}) => ({ areas: { 'WPG_NB:Logan': {
      character: { structure: { employment: 0.9 } }, landuse: { shares: { ind: 0.7, sf: 0.2 } },
      permits: { units: { apt: 52 }, lost: 1, nonres: 0 }, ...over } } });
    const after = (nar, h) => nar.blocks[nar.blocks.findIndex(b => b.text === h) + 1]?.text;

    const smallOne = { ...logan, trends: { '2016': trend(800), '2021': trend(900) },
      demo: { '2021': { ...dm.demo['2021'], tenure_total: 300 } } };
    it('drops growth and benchmark comparisons under 1,000 residents', () => {
      const nar = build({ subject: smallOne, wpgContext: { areas: {} } });
      const t = after(nar, H.social);
      expect(t).toMatch(/^Logan has a small resident population\. Census figures for so few households/);
      expect(t).not.toMatch(/grown|declined|than the|province|incomes/);
      expect(after(nar, H.economic)).not.toMatch(/Compared with/);
    });
    it('says mainly industrial for Employment Lands / industrial zoning', () => {
      expect(after(build({ subject: smallOne, wpgContext: ind() }), H.social))
        .toMatch(/^Logan is mainly industrial, with a small resident population\./);
      const big = { ...logan, trends: { '2016': trend(4000), '2021': trend(4100) } };
      expect(after(build({ subject: big, wpgContext: ind() }), H.social))
        .toMatch(/^Logan is mainly industrial; the census figures describe its residential areas\. Between the last two censuses/);
    });
    it('no growth sentence when an earlier census had under 1,000 (Logan-C.P.R. 240 -> 1,023)', () => {
      const t = after(build({ subject: logan, wpgContext: ind() }), H.social);
      expect(t).toMatch(/^Logan is mainly industrial; the census figures describe its residential areas\./);
      expect(t).not.toMatch(/grown|population has/);
    });
    it('notes a doubling under the supporting figures, not in the prose', () => {
      const nar = build({ subject: logan, wpgContext: ind() });
      expect(nar.table.note).toMatch(/^Verify: the population more than doubled between the 2016 and 2021 censuses, from a small base\./);
      expect(paras(nar.blocks)).not.toMatch(/doubled/);
      expect(build({ subject: { ...dm, trends: { '2016': trend(9000), '2021': trend(9500) } } }).table.note).toBeUndefined();
    });
    it('words construction by unit count when the housing stock is small', () => {
      const nar = build({ subject: smallOne, wpgContext: ind() });
      expect(after(nar, H.landUse)).toContain('There has been some new residential construction over the past five years, mostly apartment buildings.');
      expect(developmentPara({ units: { apt: 52 } }, 300)).toBe('There has been some new residential construction over the past five years, mostly apartment buildings.');
      expect(developmentPara({ units: { apt: 5 } }, 300)).toBe('There has been limited new residential construction over the past five years.');
      expect(developmentPara({ units: { apt: 300 } }, 1000)).toMatch(/^Residential construction has been very active/);
    });
  });
});

describe('landUsePara (Winnipeg zoning)', () => {
  const lu = (shares, corridors = []) => ({ shares, corridors });
  it('residential with commercial corridors and a residential interior', () => {
    expect(landUsePara('Daniel McIntyre', lu({ sf: 0.35, two: 0.3, mf: 0.15, com: 0.12, park: 0.08 },
      [{ name: 'Sargent Avenue' }, { name: 'Notre Dame Avenue' }, { name: 'Sherbrook Street' }]), 'WPG_Nbhd')).toBe(
      'Based on current zoning, Daniel McIntyre is predominantly low-density residential, with single- and two-family zoning. ' +
      'Commercial uses are concentrated along Sargent Avenue, Notre Dame Avenue and Sherbrook Street, ' +
      'while the interior blocks are predominantly residential.');
  });
  it('names the residential mix', () => {
    expect(landUsePara('A', lu({ sf: 0.8, park: 0.2 }), 'WPG_Nbhd')).toBe(
      'Based on current zoning, A is predominantly single-family residential. Parks and open space make up a notable share of the land.');
    expect(landUsePara('B', lu({ sf: 0.2, two: 0.1, mf: 0.4, inst: 0.3 }), 'WPG_Nbhd')).toBe(
      'Based on current zoning, B is predominantly residential, with a substantial multi-family component and some institutional land.');
  });
  it('industrial, commercial, downtown, rural and mixed areas', () => {
    expect(landUsePara('C', lu({ ind: 0.6, com: 0.2, sf: 0.2 }), 'WPG_Nbhd')).toMatch(/^Based on current zoning, C is largely industrial and commercial\./);
    expect(landUsePara('D', lu({ dt: 0.9, park: 0.1 }), 'WPG_Nbhd')).toMatch(/falls within the downtown zoning sectors/);
    expect(landUsePara('E', lu({ ag: 0.7, rr: 0.2 }), 'WPG_Nbhd')).toBe(
      'Based on current zoning, E is largely agricultural and rural residential, ahead of urban development.');
    expect(landUsePara('F', lu({ ind: 0.4, com: 0.32, sf: 0.28 }), 'WPG_Nbhd')).toBe(
      'Based on current zoning, F has a mix of industrial, commercial and residential uses.');
  });
  it('some commercial without a corridor; nothing without shares', () => {
    expect(landUsePara('G', lu({ sf: 0.85, com: 0.1 }), 'WPG_Cluster')).toContain('There is some commercial zoning within the area.');
    expect(landUsePara('H', lu([]), 'WPG_Nbhd')).toBeNull();
    expect(landUsePara('H', null, 'WPG_Nbhd')).toBeNull();
  });
});

describe('Winnipeg character (plan, vintage, schools)', () => {
  it('vintage reads the middle half of homes by year built', () => {
    expect(vintageSentence({ p25: 1962, p75: 1971 })).toBe('The bulk of the housing stock was built between 1962 and 1971.');
    expect(vintageSentence({ p25: 2011, p75: 2011 })).toBe('The bulk of the housing stock was built in 2011.');
    expect(vintageSentence(null)).toBeNull();
  });
  it('designation + life-cycle stage', () => {
    expect(planPara('A', { structure: { mature: 1 } }, 'WPG_Nbhd')).toBe(
      "Under the City's OurWinnipeg development plan (Complete Communities Direction Strategy), A is designated a Mature Community, " +
      "one of the city's older, established neighbourhoods. The neighbourhood is in the stable stage of its life cycle, " +
      'with change coming mainly through infill and redevelopment.');
    expect(planPara('B', { structure: { recent: 1 }, vintage: { p75: 2022 } }, 'WPG_Nbhd', { year: 2026 }))
      .toContain('remains in the growth stage of its life cycle');
    expect(planPara('B', { structure: { recent: 1 }, vintage: { p75: 1975 } }, 'WPG_Nbhd', { year: 2026 }))
      .toContain('largely built out and in the stable stage');
    expect(planPara('C', { structure: { new: 0.9 } }, 'WPG_Nbhd')).toContain('early growth stage');
  });
  it('mixed areas span designations with no single stage', () => {
    const t = planPara('D', { structure: { rural: 0.58, recent: 0.33, mature: 0.09 } }, 'WPG_CA');
    expect(t).toBe("Under the City's OurWinnipeg development plan (Complete Communities Direction Strategy), D spans Rural and Agricultural lands and Recent Communities.");
  });
  it('names mixed-use centres and redevelopment sites', () => {
    const t = planPara('E', { structure: { employment: 0.9 }, centres: ['Polo Park Area'], sites: ['Sugar Beet Lands'] }, 'WPG_Nbhd');
    expect(t).toContain('The plan identifies the Polo Park area as a Regional Mixed Use Centre.');
    expect(t).toContain('The Sugar Beet Lands are a designated Major Redevelopment Site.');
    expect(planPara('F', { structure: { mature: 1 }, sites: ['Palliser'] }, 'WPG_Nbhd')).toContain('The Palliser site is a designated Major Redevelopment Site.');
    expect(planPara('G', { structure: [] }, 'WPG_Nbhd')).toBeNull();
  });
  it('schools (high schools first) and hospitals', () => {
    expect(schoolsHealthPara({ schools: ['A School', 'B School', 'C Collegiate', 'D School'], nearestHospital: { name: 'Grace Hospital', km: 4.5 } }, 'WPG_Nbhd')).toBe(
      'Schools within the neighbourhood include C Collegiate, A School and B School, among others. The nearest hospital is Grace Hospital, about 5 km away.');
    expect(schoolsHealthPara({ schools: ['A School'], hospitals: ['Health Sciences Centre'], nearestHospital: { name: 'Health Sciences Centre', km: 0.2 } }, 'WPG_Cluster')).toBe(
      'A School is located within the area. Health Sciences Centre is located within the area.');
    expect(schoolsHealthPara({ nearestHospital: { name: 'X', km: 0.4 } }, 'WPG_Nbhd')).toBe('The nearest hospital is X, less than 1 km away.');
    expect(schoolsHealthPara(null, 'WPG_Nbhd')).toBeNull();
  });
});

describe('developmentPara (Winnipeg building permits)', () => {
  const pm = (units, lost = 0, nonres = 0) => ({ units: { sf: 0, semi: 0, apt: 0, other: 0, ...units }, lost, nonres });
  it('pace against households, with the kind of housing', () => {
    expect(developmentPara(pm({ apt: 300, sf: 20 }), 1000)).toBe(
      'Residential construction has been very active over the past five years, mostly apartment buildings.');
    expect(developmentPara(pm({ sf: 30, apt: 30 }), 1000)).toBe(
      'There has been steady residential construction over the past five years, including single-family homes and apartment buildings.');
    expect(developmentPara(pm({ semi: 20 }), 1000)).toBe(
      'There has been modest new residential construction over the past five years, mostly row housing and duplexes.');
    expect(developmentPara(pm({ sf: 3 }), 1000)).toBe('There has been little new residential construction over the past five years.');
  });
  it('never names the "other" bucket', () => {
    expect(developmentPara(pm({ other: 116, apt: 23 }), 775)).toBe('Residential construction has been very active over the past five years.');
  });
  it('demolitions and non-residential building', () => {
    expect(developmentPara(pm({ sf: 8 }, 40), 3000)).toContain('Demolitions and conversions have removed more dwellings than were added.');
    expect(developmentPara(pm({ apt: 100 }, 60), 1000)).toContain('Demolitions and conversions have offset part of the new construction.');
    expect(developmentPara(pm({ apt: 100 }, 5, 4), 1000)).toContain('Several new non-residential buildings have also been built.');
  });
  it('needs permits and households', () => {
    expect(developmentPara(null, 1000)).toBeNull();
    expect(developmentPara(pm({ sf: 5 }), null)).toBeNull();
  });
});
