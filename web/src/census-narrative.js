/*
 * Census narrative — turns a census_profile.json region (plus benchmark
 * regions) into a short, general appraisal-report "community profile": where
 * the community is and how it is trending, its housing and incomes relative to
 * the benchmarks, and its economy and access. Pure functions, no DOM — census.js
 * renders the blocks on screen and hands the same blocks to the Word export.
 *
 * Deliberately GENERAL (Jason, 2026-10-31): the prose characterises, the tables
 * beneath carry the numbers. No population counts (his reports always include
 * population tables), no exact percentages or dollar figures, distances rounded
 * to 5 km. Every sentence degrades gracefully — a missing value drops the
 * clause rather than printing "**" into prose.
 *
 * The bands below are the whole "voice" of the tool; keep them in these tables
 * rather than inline so the wording stays repeatable across reports.
 */

import { miss, fInt, fUsd } from './format.js';
import { servicesPara } from './service-tier.js';
import { H, assembleBlocks, sentences, compiled, EFFECTIVE_DATE_NOTE } from './area-sections.js';

// Subject ÷ benchmark ratio → phrase. Ordered high → low; first match wins.
// Wide bands on purpose: the prose should say "below", not split hairs.
export const RATIO_LADDER = [
  { min: 1.15, phrase: 'well above' },
  { min: 1.05, phrase: 'above' },
  { min: 0.95, phrase: 'broadly in line with' },
  { min: 0.85, phrase: 'below' },
  { min: -Infinity, phrase: 'well below' },
];

// Long-run population change as an ANNUAL rate (% per year, so a 5-year and a
// 15-year span read on the same scale) → trajectory phrase.
export const GROWTH_CLASSES = [
  { min: 2,         phrase: 'grown strongly' },
  { min: 0.9,       phrase: 'grown steadily' },
  { min: 0.4,       phrase: 'grown modestly' },
  { min: -0.4,      phrase: 'remained essentially stable' },
  { min: -Infinity, phrase: 'declined' },
];
// Subject minus benchmark annual rate (percentage points) → faster / in line / slower.
export const RELATIVE_BAND = 0.5;

// Small Winnipeg neighbourhoods (Jason, 2026-11-27: Logan-C.P.R. read "grown
// strongly" off 240 → 1,023 residents). Below SMALL_POP residents at the latest
// census, the prose drops the growth wording and every benchmark comparison:
// figures for so few households swing from census to census. A one-period
// change beyond JUMP_UP / JUMP_DOWN % gets a check-this note under the table.
// A neighbourhood that had fewer than SMALL_POP at an earlier census (Logan-C.P.R.:
// 240 in 2016, 1,023 in 2021) keeps its comparisons but gets no growth sentence.
export const SMALL_POP = 1000;
export const JUMP_UP = 100;
export const JUMP_DOWN = -50;

// Mainly industrial: OurWinnipeg Employment Lands over most of the area, or
// mostly industrial zoning (r/29–r/31 context).
export function isIndustrialArea(ctx) {
  const st = ctx?.character?.structure;
  const lu = ctx?.landuse?.shares;
  const emp = st && !Array.isArray(st) ? (st.employment || 0) : 0;
  const ind = lu && !Array.isArray(lu) ? (lu.ind || 0) : 0;
  return emp >= 0.5 || ind >= 0.5;
}

// Location quotient = subject share ÷ provincial share. A sector is named as a
// standout when it is both concentrated (LQ ≥ LQ_MIN) and material (share ≥
// LQ_SHARE_MIN %), so a 1%-of-labour-force sector never headlines.
export const LQ_MIN = 1.5;
export const LQ_SHARE_MIN = 4;

// Structural-type keys (trend counts) used for the dwelling mix.
const TYPE_KEYS = ['single_detached', 'apt_lt5', 'apt_ge5', 'semi_detached', 'row_house',
                   'apt_duplex', 'movable', 'other_attached'];
const APT_KEYS = ['apt_lt5', 'apt_ge5', 'apt_duplex'];
const BUILT_POST_2000 = ['built_2001_2005', 'built_2006_2010', 'built_2011_2015', 'built_2016_2021'];

// Short sector names for prose, by NAICS code.
const SECTOR_SHORT = {
  '11': 'agriculture', '21': 'resource extraction', '22': 'utilities', '23': 'construction',
  '31-33': 'manufacturing', '41': 'wholesale trade', '44-45': 'retail', '48-49': 'transportation',
  '51': 'information and culture', '52': 'finance and insurance', '53': 'real estate',
  '54': 'professional services', '55': 'management of companies', '56': 'administrative services',
  '61': 'education', '62': 'health care', '71': 'arts and recreation', '72': 'accommodation and food services',
  '81': 'other services', '91': 'public administration',
};

const num = (v) => (miss(v) ? null : Number(v));
// Census zeros for population/households mean "not published" (e.g. Steinbach
// CA 2011), never a real empty area — treat them as missing too.
const pos = (v) => { const n = num(v); return n != null && n > 0 ? n : null; };

export const ratioPhrase  = (ratio) => RATIO_LADDER.find(l => ratio >= l.min).phrase;
export const growthPhrase = (rate)  => GROWTH_CLASSES.find(g => rate >= g.min).phrase;

// Compound annual rate (% per year) between two counts `years` apart.
const annual = (from, to, years) =>
  (from > 0 && to > 0 && years > 0) ? (Math.pow(to / from, 1 / years) - 1) * 100 : null;
const spanWords = (n) => ({ 5: 'five', 10: 'ten', 15: 'fifteen', 20: 'twenty' }[n] || String(n));

const fPct1s = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}%`;   // signed, typographic minus
const fPct0  = (v) => `${Math.round(v)}%`;
const fPct1  = (v) => `${v.toFixed(1)}%`;

// The income reference year is the census year minus one.
const incomeYear = (period) => ({ '2021': '2020', '2016': '2015', '2011': '2010' }[period] || period);

// Prose-friendly area name: drop cleanName()'s census type suffix ("Steinbach
// (CY)" → "Steinbach") but keep the metro qualifier as a word ("Winnipeg (CMA)"
// → "Winnipeg CMA") so the benchmark is never confused with the city.
export const proseName = (name) => String(name ?? '')
  .replace(/\s*\((CMA|CA)\)$/, ' $1')
  .replace(/\s*\([A-Z]{1,4}\)$/, '');

// Join ["a", "b", "c"] → "a, b and c".
export const joinAnd = (arr) => arr.length <= 1 ? arr.join('')
  : `${arr.slice(0, -1).join(', ')} and ${arr[arr.length - 1]}`;
export const capitalise = (t) => t.charAt(0).toUpperCase() + t.slice(1);

// ---- stats -----------------------------------------------------------------
// Everything the sentences and the tables need, computed once per region.
export function regionStats(region, { years, period }) {
  const t = region?.trends || {};
  const d = region?.demo?.[period] || null;
  const popYears = years.filter(y => pos(t[y]?.population) != null);
  const lastY = popYears[popYears.length - 1] ?? null;
  const prevY = popYears[popYears.length - 2] ?? null;
  const firstY = popYears[0] ?? null;
  const pop = (y) => (y ? pos(t[y].population) : null);
  const chg = (a, b) => (a && b && a !== b) ? (pop(b) - pop(a)) / pop(a) * 100 : null;

  // Dwelling mix from the latest census at or before the selected period that
  // carries type counts, so the housing sentence matches the period's demographics.
  const typeY = [...years].reverse().find(y => Number(y) <= Number(period) &&
    TYPE_KEYS.some(k => num(t[y]?.[k]) != null)) ?? null;
  let types = null;
  if (typeY) {
    const total = TYPE_KEYS.reduce((s, k) => s + (num(t[typeY][k]) || 0), 0);
    if (total > 0) {
      const shares = TYPE_KEYS.map(k => ({ key: k, share: (num(t[typeY][k]) || 0) / total * 100 }))
        .sort((a, b) => b.share - a.share);
      types = { year: typeY, shares, aptShare: APT_KEYS.reduce((s, k) => s + (num(t[typeY][k]) || 0), 0) / total * 100 };
    }
  }

  const share = (k, denom) => {
    const n = num(d?.[k]), dn = pos(d?.[denom]);
    return (n != null && dn) ? n / dn * 100 : null;
  };
  const periodTotal = pos(d?.period_total);
  const post2000 = periodTotal ? BUILT_POST_2000.reduce((s, k) => s + (num(d[k]) || 0), 0) / periodTotal * 100 : null;

  return {
    name: proseName(region?.name),
    pop: pop(lastY), popYear: lastY,
    popMin: popYears.length ? Math.min(...popYears.map(pop)) : null,
    chg5: chg(prevY, lastY), chg5From: prevY,
    chg15: chg(firstY, lastY), chg15From: firstY,
    // Annualised rates for the prose: long run (earliest → latest census) and
    // the latest inter-census period.
    rateLong: (firstY && lastY && firstY !== lastY) ? annual(pop(firstY), pop(lastY), lastY - firstY) : null,
    rateLongYears: (firstY && lastY) ? lastY - firstY : null,
    rateLatest: (prevY && lastY) ? annual(pop(prevY), pop(lastY), lastY - prevY) : null,
    hhIncome: num(d?.median_hh_income),
    dwellingVal: num(d?.median_dwelling_val),
    rent: num(d?.median_rent),
    medianAge: num(d?.median_age),
    ownerShare: share('owner', 'tenure_total'),
    households: pos(d?.tenure_total),
    pre1961: share('built_1960', 'period_total'),
    post2000,
    types,
  };
}

// Labour-force shares by sector for one region at the selected census, or
// null when the file lacks that region/year (the sentence is then omitted —
// no substituting 2021 for a 2016 read).
export function industryStats(industry, uid, period) {
  const r = industry?.regions?.find(x => x.uid === uid);
  const d = r?.data?.[period];
  const lf = pos(d?.labourForce);
  if (!d || !lf || !Array.isArray(d.counts)) return null;
  const shares = industry.sectors.map((sec, i) => ({
    code: sec.code, label: sec.label, count: num(d.counts[i]) ?? 0,
    share: (num(d.counts[i]) ?? 0) / lf * 100,
  }));
  return { year: period, labourForce: lf, shares, byCode: new Map(shares.map(x => [x.code, x])),
           commute: d.commute ?? null };
}

// ---- sentences ---------------------------------------------------------------
// Benchmarks are named generally: the province is "the province" /
// "provincial"; anything else by its prose name ("the Winnipeg CMA").
const isMetro = (name) => / (CMA|CA)$/.test(name);
const bmNoun = (b) => b.level === 'PR' ? 'the province' : (isMetro(b.name) ? `the ${b.name}` : b.name);
const bmAdj  = (b) => b.level === 'PR' ? 'provincial' : b.name;
// "the provincial and Winnipeg CMA levels" / "the provincial level"
const levelsOf = (bs) => `the ${joinAnd(bs.map(bmAdj))} level${bs.length > 1 ? 's' : ''}`;

// One comparison clause for a metric across all benchmarks: a single phrase
// when every benchmark reads the same ("below the provincial and Winnipeg CMA
// levels"), otherwise one phrase per benchmark.
function compareAll(value, benchmarks, key) {
  if (value == null) return null;
  const parts = benchmarks.filter(b => b.stats[key] > 0)
    .map(b => ({ b, phrase: ratioPhrase(value / b.stats[key]) }));
  if (!parts.length) return null;
  if (parts.every(p => p.phrase === parts[0].phrase)) return `${parts[0].phrase} ${levelsOf(parts.map(p => p.b))}`;
  const each = parts.map(p => `${p.phrase} ${levelsOf([p.b])}`);
  // "but" only when the readings point different ways ("below X but broadly
  // in line with Y"); "well below X and below Y" otherwise.
  const sense = (ph) => ph.includes('above') ? 1 : ph.includes('below') ? -1 : 0;
  const differ = parts.length === 2 && sense(parts[0].phrase) !== sense(parts[1].phrase);
  return each.length === 2 ? `${each[0]} ${differ ? 'but' : 'and'} ${each[1]}` : joinAnd(each);
}

// ---- Winnipeg mode: where a neighbourhood / cluster / community area sits --
// From wpg_nbhd_context.json (r/29). General wording again: downtown distance
// to the nearest km, "just" for an arterial within JUST_M, no metres in prose.
export const JUST_M = 400;
export const RIVER_MENTION_M = 500;
const SIDES = ['north', 'east', 'south', 'west'];
const areaNoun = (level) => level === 'WPG_Nbhd' ? 'neighbourhood' : 'area';
// "the Disraeli Freeway", "the Southwest Transit Corridor" — street names
// that take an article in prose.
const withArticle = (name) => /^the /.test(name) || !/(Freeway|Corridor|Expressway)$/.test(name) ? name : `the ${name}`;

// Part of the city from the downtown distance + direction: "central
// Winnipeg", "west-central Winnipeg", "the northwest portion of Winnipeg".
// Inner diagonals read as plain "central" — the downtown sentence that
// follows gives the direction.
export const CENTRAL_KM = 2;
export const INNER_KM = 5;
const CARDINAL_ADJ = { north: 'northern', east: 'eastern', south: 'southern', west: 'western' };
export function cityPart(dt) {
  if (dt?.km == null || !dt.dir) return null;
  if (dt.km < CENTRAL_KM) return 'central Winnipeg';
  if (dt.km < INNER_KM) return SIDES.includes(dt.dir) ? `${dt.dir}-central Winnipeg` : 'central Winnipeg';
  return `the ${CARDINAL_ADJ[dt.dir] || dt.dir} portion of Winnipeg`;
}

// Jason's report order: where in the city and which cluster, the four
// boundaries (north, east, south, west), then the informal district and how
// it sits relative to downtown.
export function wpgLocation(s, ctx, level) {
  if (!ctx) return null;
  const parts = [];
  const noun = areaNoun(level);
  const dt = ctx.downtown;
  const part = cityPart(dt);
  const parent = level === 'WPG_Nbhd' && ctx.cluster && ctx.cluster !== s.name
    ? `the ${ctx.cluster} neighbourhood cluster`
    : level === 'WPG_Cluster' && ctx.communityArea && ctx.communityArea !== s.name
      ? `the ${ctx.communityArea} community area` : null;
  if (part || parent) {
    parts.push(`${s.name} is ${[part && `in ${part}`, parent && `within ${parent}`].filter(Boolean).join(', ')}.`);
  }
  // Boundaries, one clause per named side; a feature holding two sides reads
  // once ("the Red River to the north and east").
  const named = SIDES.filter(d => ctx.sides?.[d]?.name);
  if (named.length >= 2) {
    const groups = [];
    for (const d of named) {
      const nm = withArticle(ctx.sides[d].name);
      const g = groups.find(x => x.name === nm);
      if (g) g.dirs.push(d); else groups.push({ name: nm, dirs: [d] });
    }
    const clauses = groups.map(g => `${g.name} to the ${joinAnd(g.dirs)}`);
    parts.push(`The ${noun} is bounded by ${joinAnd(clauses)}.`);
  }
  // Informal district ("Winnipeg's West End") and the downtown relationship.
  const district = ctx.district || null;
  const nextToDt = dt?.km != null && dt.km < 1.5;
  const fromDt = dt?.km != null && dt.dir ? `about ${Math.max(1, Math.round(dt.km))} km ${dt.dir} of downtown` : null;
  if (district === 'downtown Winnipeg') parts.push('It forms part of downtown Winnipeg.');
  else if (district) parts.push(nextToDt ? `It forms part of ${district}, next to downtown.`
    : fromDt ? `It forms part of ${district} and lies ${fromDt}.` : `It forms part of ${district}.`);
  else if (nextToDt) parts.push('It lies in or next to downtown Winnipeg.');
  else if (fromDt) parts.push(`It lies ${fromDt} Winnipeg.`);
  return parts.length ? parts.join(' ') : null;
}

// Linkages: arterials through and nearby, and rivers not already named as a
// boundary (skill section 5, "Environmental forces and linkages").
export function wpgLinkages(ctx, level) {
  if (!ctx) return null;
  const parts = [];
  const noun = areaNoun(level);
  const named = SIDES.filter(d => ctx.sides?.[d]?.name);
  // Arterials through and nearby.
  const through = [].concat(ctx.through || []).map(withArticle);
  const near = (ctx.near || []).slice(0, 2);
  // Same direction reads once: "north of Portage Avenue and Broadway".
  const nearGroups = [];
  for (const n of near) {
    const key = `${n.m <= JUST_M ? 'just ' : ''}${n.dir}`;
    const g = nearGroups.find(x => x.key === key);
    if (g) g.names.push(withArticle(n.name)); else nearGroups.push({ key, names: [withArticle(n.name)] });
  }
  const nearText = nearGroups.map(g => `${g.key} of ${joinAnd(g.names)}`);
  if (through.length) {
    const t = `${joinAnd(through.slice(0, 3))} ${through.length === 1 ? 'runs' : 'run'} through the ${noun}`;
    parts.push(nearText.length ? `${t}, which lies ${joinAnd(nearText)}.` : `${t}.`);
  } else if (nearText.length) {
    parts.push(`The ${noun} lies ${joinAnd(nearText)}.`);
  }
  // Rivers not already named as a boundary.
  const boundaryNames = new Set(named.map(d => ctx.sides[d].name));
  const rivers = (ctx.rivers || []).filter(r => r.m <= RIVER_MENTION_M && !boundaryNames.has(r.name));
  if (rivers.length) parts.push(`It is close to ${joinAnd(rivers.map(r => r.name))}.`);
  return parts.length ? parts.join(' ') : null;
}

// Where the community sits: Winnipeg position and boundaries, or distance and
// direction from Winnipeg (skill section 1). Roads go to the linkages section.
function locationPara(s, hw, wpgText = null) {
  const parts = [];
  if (wpgText) parts.push(wpgText);
  if (hw?.wpgKm != null) {
    // "… is located roughly 50 km west of Winnipeg (measured from Elm Creek)."
    // Distance runs from the main town to the city limits.
    const from = hw.centre && hw.centre !== s.name ? ` (measured from ${hw.centre})` : '';
    parts.push((hw.adjoins ?? hw.wpgKm === 0)
      ? `${s.name} adjoins the City of Winnipeg to the ${hw.wpgDir}.`
      : `${s.name} is located roughly ${Math.max(5, Math.round(hw.wpgKm / 5) * 5)} km ${hw.wpgDir} of Winnipeg${from}.`);
  }
  return parts.length ? parts.join(' ') : null;
}

// Highway access as a sentence: "Hanover is served by PTH 12 and PTH 52."
function accessSentence(name, hw) {
  const roads = accessClause(hw);
  if (!roads) return null;
  return roads.startsWith('is ') ? `${name} ${roads}.` : roads;
}

// How the population has trended against the benchmarks — no counts.
function growthSentence(s, benchmarks) {
  const parts = [];
  if (s.rateLong != null) {
    const span = s.rateLongYears === 5 ? 'Between the last two censuses' : `Over the past ${spanWords(s.rateLongYears)} years`;
    let t = `${span}, the population has ${growthPhrase(s.rateLong)}`;
    // Flag a latest census that runs against the long-run trend.
    if (s.rateLongYears > 5 && s.rateLatest != null) {
      if (s.rateLong >= -0.4 && s.rateLatest <= -0.4) t += ', with a slight decline in the most recent census period';
      else if (s.rateLong < 0.4 && s.rateLatest >= 0.9) t += ', with renewed growth in the most recent census period';
    }
    const rel = benchmarks.map(b => {
      // Like with like: the benchmark's rate over the subject's span.
      const br = b.stats.rateLongYears === s.rateLongYears ? b.stats.rateLong
        : (s.rateLongYears === 5 ? b.stats.rateLatest : null);
      if (br == null) return null;
      const diff = s.rateLong - br;
      return { b, br, how: diff > RELATIVE_BAND ? 'faster than' : diff < -RELATIVE_BAND ? 'more slowly than' : 'in line with' };
    }).filter(Boolean);
    if (rel.length) {
      if (s.rateLong < 0.4) {
        // Stable / declining subject: contrast rather than pace it.
        const growers = rel.filter(r => r.br >= 0.4).map(r => bmNoun(r.b));
        if (growers.length) t += `, while ${joinAnd(growers)} continued to grow`;
      } else if (rel.every(r => r.how === rel[0].how)) {
        t += `, ${rel[0].how} ${joinAnd(rel.map(r => bmNoun(r.b)))}`;
      } else {
        t += `, ${joinAnd(rel.map(r => `${r.how} ${bmNoun(r.b)}`))}`;
      }
    }
    parts.push(t + '.');
  }
  return parts.length ? parts.join(' ') : null;
}

// Median-age gap (subject minus benchmark, years) → phrase. Winnipeg mode
// opens its demographics with it, as Jason's reports do.
export const AGE_BANDS = [
  { min: 3,         phrase: 'noticeably older than' },
  { min: 1,         phrase: 'slightly older than' },
  { min: -1,        phrase: 'similar in age to' },
  { min: -3,        phrase: 'slightly younger than' },
  { min: -Infinity, phrase: 'noticeably younger than' },
];
function ageSentence(s, benchmarks) {
  if (s.medianAge == null) return null;
  const parts = benchmarks.filter(b => b.stats.medianAge != null)
    .map(b => ({ b, phrase: AGE_BANDS.find(x => s.medianAge - b.stats.medianAge >= x.min).phrase }));
  if (!parts.length) return null;
  const groups = [];
  for (const p of parts) {
    const g = groups.find(x => x.phrase === p.phrase);
    if (g) g.nouns.push(bmNoun(p.b)); else groups.push({ phrase: p.phrase, nouns: [bmNoun(p.b)] });
  }
  const text = groups.length === 1 ? `${groups[0].phrase} ${joinAnd(groups[0].nouns)} overall`
    : groups.map(g => `${g.phrase} ${joinAnd(g.nouns)}`).join(' but ');
  return `The local population is ${text}.`;
}

// Social forces (skill section 2): population trend and age profile. Small
// Winnipeg areas get the "indicative" caution instead of comparisons.
function socialPara(s, benchmarks, { wpg = false, small = false, industrial = false } = {}) {
  const parts = [];
  if (wpg && small) {
    parts.push(industrial ? `${s.name} is mainly industrial, with a small resident population.`
      : `${s.name} has a small resident population.`);
    parts.push('Census figures for so few households can shift sharply from one census to the next, so they are best read as indicative.');
    return parts.join(' ');
  }
  if (wpg && industrial) parts.push(`${s.name} is mainly industrial; the census figures describe its residential areas.`);
  // Growth off a small base (an earlier census under SMALL_POP) is a ratio of
  // tiny numbers, or a tabulation change: no growth sentence; the table note flags it.
  const smallBase = wpg && s.popMin != null && s.popMin < SMALL_POP;
  for (const t of [smallBase ? null : growthSentence(s, benchmarks), ageSentence(s, benchmarks)]) if (t) parts.push(t);
  return parts.length ? parts.join(' ') : null;
}

// Incomes, home values and rents vs the benchmarks, grouped where they read
// the same: "Household incomes and home values are below …, while rents are
// broadly in line with …" (economic forces).
function marketSentence(s, benchmarks, { small = false } = {}) {
  const metrics = small ? [] : [
    { key: 'hhIncome',    noun: 'household incomes', v: s.hhIncome },
    { key: 'dwellingVal', noun: 'home values',       v: s.dwellingVal },
    { key: 'rent',        noun: 'rents',             v: s.rent },
  ].map(m => ({ ...m, clause: compareAll(m.v, benchmarks, m.key) })).filter(m => m.clause);
  if (!metrics.length) return null;
  const groups = [];
  for (const m of metrics) {
    const g = groups.find(x => x.clause === m.clause);
    if (g) g.nouns.push(m.noun); else groups.push({ clause: m.clause, nouns: [m.noun] });
  }
  const clauses = groups.map(g => `${joinAnd(g.nouns)} are ${g.clause}`);
  const sentence = clauses.length === 1 ? clauses[0]
    : clauses.length === 2 ? `${clauses[0]}, while ${clauses[1]}`
    : `${clauses.slice(0, -1).join(', ')}, and ${clauses[clauses.length - 1]}`;
  return capitalise(sentence) + '.';
}

// Housing tenure, mix and age (land use composition): "Housing is mostly
// owner-occupied and consists mainly of single-family homes, with a modest
// apartment component."
function housingStockPara(s, { wpg = false, vintage = null } = {}) {
  const parts = [];
  const tenure = s.ownerShare == null ? null
    : s.ownerShare >= 65 ? 'mostly owner-occupied' : s.ownerShare >= 50 ? 'largely owner-occupied'
    : 'split between owners and renters';
  let mix = null;
  if (s.types) {
    const sd = s.types.shares.find(x => x.key === 'single_detached')?.share ?? 0;
    mix = sd >= 60 ? 'mainly of single-family homes'
      : sd >= 40 ? 'of a mix of single-family homes and multi-unit dwellings'
      : 'mainly of multi-unit dwellings';
    if (sd >= 60 && s.types.aptShare >= 25) mix += ', with a significant apartment component';
    else if (sd >= 60 && s.types.aptShare >= 10) mix += ', with a modest apartment component';
  }
  if (tenure && mix) parts.push(`Housing is ${tenure} and consists ${mix}.`);
  else if (tenure) parts.push(`Housing is ${tenure}.`);
  else if (mix) parts.push(`Housing consists ${mix}.`);

  const vt = wpg ? vintageSentence(vintage) : null;
  if (vt) parts.push(vt);
  else if (wpg && s.pre1961 != null && s.pre1961 >= 50) parts.push('The housing stock is generally older, with most homes built in 1960 or earlier.');
  else if (wpg && s.post2000 != null && s.post2000 >= 50) parts.push('The housing stock is generally newer, with most homes built since 2000.');
  else if (s.post2000 != null && s.post2000 >= 40) parts.push('Much of the stock has been built since 2000.');
  else if (s.pre1961 != null && s.pre1961 >= 35) parts.push('Much of the stock predates 1961.');
  else if (s.post2000 != null && s.post2000 < 15) parts.push('There has been relatively little recent construction.');
  else if (s.post2000 != null || s.pre1961 != null) parts.push('The stock is a mix of older and newer construction.');
  return parts.length ? parts.join(' ') : null;
}

// Primary vintage from the assessment roll: the middle half of homes by year
// built (dwelling-weighted 25th–75th percentile). Houses, duplexes, row housing
// and condos only — the roll has no year built for rental apartment blocks.
export function vintageSentence(v) {
  if (!v?.p25 || !v?.p75) return null;
  return v.p25 === v.p75 ? `The bulk of the housing stock was built in ${v.p25}.`
    : `The bulk of the housing stock was built between ${v.p25} and ${v.p75}.`;
}

const sectorName = (x) => SECTOR_SHORT[x.code] || x.label.toLowerCase();

// How a standout sector reads as a local economic driver.
const SECTOR_DRIVER = {
  '11': 'agriculture', '21': 'mining and resource extraction',
  '22': 'hydro-electric and utility operations', '23': 'construction',
  '31-33': 'manufacturing', '41': 'wholesale distribution', '48-49': 'transportation and trucking',
  '61': 'education', '62': 'health care', '91': 'government and public administration',
  tourism: 'tourism and recreation',
};
// Community-serving sectors: a concentration here, with most residents working
// locally, reads as a service-centre role for the surrounding area.
const SERVICE_CODES = ['44-45', '61', '62', '91'];
export const SERVICE_EXCESS = 5;        // percentage points above the province

// Commuting bands (share of employed residents with a usual place of work who
// work within their own municipality).
export const COMMUTE_LOCAL = 60;
export const COMMUTE_SPLIT = 40;
export const WPG_COMMUTE_KM = 60;       // "largely toward Winnipeg" only within this distance

// The local economy, in words: leading sectors, the standout drivers vs the
// province, a service-centre read, where residents work, and named employers
// when the appraiser has supplied them.
function economyPara(s, ind, benchmarks, { hw = null, employers = [], wpg = false, small = false } = {}) {
  if (wpg) return wpgEmploymentPara(ind, small ? [] : benchmarks);
  const parts = [];
  if (ind) {
    const top = ind.shares.slice().sort((a, b) => b.share - a.share).slice(0, 3);
    parts.push(`Employment is led by ${joinAnd(top.map(sectorName))}.`);

    const prov = benchmarks.find(b => b.level === 'PR' && b.industry);
    if (prov) {
      const pshare = (code) => prov.industry.byCode.get(code)?.share ?? 0;
      const over = ind.shares
        .map(x => ({ ...x, lq: pshare(x.code) > 0 ? x.share / pshare(x.code) : 0 }))
        .filter(x => x.lq >= LQ_MIN && x.share >= LQ_SHARE_MIN)
        .sort((a, b) => b.lq - a.lq);
      // Accommodation/food and arts/recreation read together as tourism.
      const drivers = [];
      for (const x of over) {
        const key = (x.code === '71' || x.code === '72') ? 'tourism' : x.code;
        const phrase = SECTOR_DRIVER[key] || sectorName(x);
        if (!drivers.includes(phrase)) drivers.push(phrase);
      }
      if (drivers.length) {
        parts.push(`The local economy leans on ${joinAnd(drivers.slice(0, 2))}, ` +
          `${drivers.length > 1 ? 'both' : 'which is'} notably more prominent than across the province.`);
      } else {
        parts.push('No single sector stands out relative to the province; the employment base is broadly diversified.');
      }
      const svc = (byCode) => SERVICE_CODES.reduce((sum, c) => sum + (byCode.get(c)?.share ?? 0), 0);
      const c = ind.commute;
      const local = c?.total > 0 ? c.withinCsd / c.total * 100 : null;
      if (svc(ind.byCode) - svc(prov.industry.byCode) >= SERVICE_EXCESS && local != null && local >= COMMUTE_SPLIT) {
        parts.push('Its concentration in health care, retail, education and public administration is consistent with a role as a service centre for the surrounding area.');
      }
    }

    // Where employed residents work.
    const c = ind.commute;
    if (c?.total > 0) {
      const local = c.withinCsd / c.total * 100;
      const outRegion = (c.otherCd + c.otherProv) / c.total * 100;
      const sameRegion = c.otherCsdSameCd / c.total * 100;
      const towardWpg = hw?.wpgKm != null && hw.wpgKm <= WPG_COMMUTE_KM ? ', largely toward Winnipeg' : '';
      if (local >= COMMUTE_LOCAL) {
        parts.push('Most employed residents work within the community, so it functions as a local employment centre rather than a commuter community.');
      } else if (local >= COMMUTE_SPLIT) {
        parts.push(outRegion >= sameRegion
          ? `About half of employed residents work locally, and much of the rest commute out of the region${towardWpg}.`
          : 'About half of employed residents work locally, and much of the rest work in neighbouring communities.');
      } else if (outRegion >= sameRegion) {
        parts.push(`Most employed residents commute out of the region for work${towardWpg}, so the community functions partly as a bedroom community.`);
      } else {
        parts.push('Most employed residents work in neighbouring communities within the region rather than locally.');
      }
    }
  }
  if (employers.length) parts.push(`Major local employers include ${joinAnd(employers)}.`);
  return parts.length ? parts.join(' ') : null;
}

// Winnipeg neighbourhoods: a neighbourhood has no "local economy" of its own,
// so this reads where its residents work by sector, against the city (or the
// CMA, else the province). Commuting is skipped — the census destination is
// the City of Winnipeg as a whole, so nearly everyone "works locally".
function wpgEmploymentPara(ind, benchmarks) {
  if (!ind) return null;
  const parts = [];
  const top = ind.shares.slice().sort((a, b) => b.share - a.share).slice(0, 3);
  parts.push(`Employed residents work mainly in ${joinAnd(top.map(sectorName))}.`);
  const ref = benchmarks.find(b => b.level === 'CSD' && b.industry)
    || benchmarks.find(b => b.level === 'CMA' && b.industry)
    || benchmarks.find(b => b.level === 'PR' && b.industry);
  if (ref) {
    const refNoun = ref.level === 'CSD' ? 'the city as a whole' : bmNoun(ref);
    const rshare = (code) => ref.industry.byCode.get(code)?.share ?? 0;
    const over = ind.shares
      .map(x => ({ ...x, lq: rshare(x.code) > 0 ? x.share / rshare(x.code) : 0 }))
      .filter(x => x.lq >= LQ_MIN && x.share >= LQ_SHARE_MIN)
      .sort((a, b) => b.lq - a.lq)
      .slice(0, 2);
    parts.push(over.length
      ? `Compared with ${refNoun}, residents are notably more concentrated in ${joinAnd(over.map(sectorName))}.`
      : `The employment mix is broadly similar to ${refNoun}.`);
  }
  return parts.join(' ');
}

// Winnipeg land use, from current zoning (r/30): the predominant character,
// then commercial corridors vs residential interior, parks, institutions.
// Shares are of zoned land; worded as zoning ("Based on current zoning, …"),
// since zoning is the permitted use, not a land-use survey.
export const PREDOMINANT = 0.5;      // a category (or group) holding this share names the area
export const NOTABLE = 0.15;          // a secondary category worth a clause
const LU_NOUN = { com: 'commercial', ind: 'industrial', park: 'parks and open space', inst: 'institutional',
                  ag: 'agricultural', res: 'residential', dt: 'downtown mixed-use' };
export function landUsePara(name, lu, level) {
  const sh = lu?.shares;
  if (!sh || Array.isArray(sh)) return null;
  const g = (k) => sh[k] || 0;
  const res = g('sf') + g('two') + g('mf') + g('rr');
  const noun = areaNoun(level);
  let lead;
  if (g('dt') >= PREDOMINANT) lead = `${name} falls within the downtown zoning sectors, which provide for a mix of commercial, residential and institutional uses`;
  else if (g('ag') + g('rr') >= PREDOMINANT) lead = `${name} is largely agricultural and rural residential, ahead of urban development`;
  else if (g('ind') >= PREDOMINANT) lead = `${name} is largely industrial${g('com') >= NOTABLE ? ' and commercial' : ''}`;
  else if (g('com') >= PREDOMINANT) lead = `${name} is largely commercial`;
  else if (res >= PREDOMINANT) {
    const sf = g('sf') / res, two = g('two') / res, mf = g('mf') / res;
    lead = sf >= 0.7 ? `${name} is predominantly single-family residential`
      : sf + two >= 0.7 ? `${name} is predominantly low-density residential, with single- and two-family zoning`
      : mf >= 0.4 ? `${name} is predominantly residential, with a substantial multi-family component`
      : `${name} is predominantly residential, with a mix of single-family, two-family and multi-family zoning`;
    const extra = ['ind', 'com', 'inst'].filter(k => g(k) >= NOTABLE).map(k => LU_NOUN[k]);
    if (extra.length) lead += ` and some ${joinAnd(extra)} land`;
  } else {
    const top = [['res', res], ...['com', 'ind', 'park', 'inst', 'ag', 'dt'].map(k => [k, g(k)])]
      .filter(([, v]) => v >= NOTABLE).sort((a, b) => b[1] - a[1]).map(([k]) => LU_NOUN[k]);
    lead = top.length >= 2 ? `${name} has a mix of ${joinAnd(top)} uses` : null;
  }
  const parts = lead ? [`Based on current zoning, ${lead}.`] : [];
  const corridors = (lu.corridors || []).slice(0, 4).map(c => withArticle(c.name));
  if (corridors.length) {
    const interior = res >= PREDOMINANT ? ', while the interior blocks are predominantly residential' : '';
    parts.push(`Commercial uses are concentrated along ${joinAnd(corridors)}${interior}.`);
  } else if (g('com') >= 0.08 && !/commercial/.test(lead || '')) {
    parts.push(`There is some commercial zoning within the ${noun}.`);
  }
  if (g('park') >= NOTABLE && g('ag') + g('rr') < PREDOMINANT) parts.push('Parks and open space make up a notable share of the land.');
  return parts.length ? parts.join(' ') : null;
}

// OurWinnipeg (Complete Communities Direction Strategy) urban structure, read
// as the area's life-cycle stage. Shares are of the area's land.
export const PLAN_SINGLE = 0.75;      // one designation covering this share names the area
export const PLAN_LIFE = 0.5;         // ...and this share gives it a life-cycle stage
export const PLAN_PART = 0.15;        // a designation worth naming in a mixed area
export const GROWTH_YEARS = 8;        // a Recent Community whose 75th-pct year built is this recent is still growing
const PLAN_ONE = {
  downtown: 'part of Downtown', mature: 'a Mature Community', recent: 'a Recent Community',
  new: 'a New Community', rural: 'Rural and Agricultural land', employment: 'Employment Lands',
  airport: 'part of the Airport Area',
};
const PLAN_MANY = {
  downtown: 'Downtown', mature: 'Mature Communities', recent: 'Recent Communities', new: 'New Communities',
  rural: 'Rural and Agricultural lands', employment: 'Employment Lands', airport: 'the Airport Area',
};
const PLAN_GLOSS = {
  mature: (noun) => `one of the city's older, established ${noun}s`,
  recent: (noun) => `one of the suburban ${noun}s developed since the 1950s`,
  new: () => 'planned for new, comprehensively planned development',
  employment: () => 'set aside for industrial and business uses',
  rural: () => 'beyond the areas planned for urban development',
};
const SITE_NAME = {
  'Palliser': 'the Palliser site', 'Ravelston and Plessis': 'the Ravelston and Plessis site',
  'Public Markets': 'the Public Markets site', 'Old Southwood Golf Course': 'the former Southwood Golf Course',
  'Tuxedo/Lafarge Lands': 'the Tuxedo/Lafarge lands', 'South Point Douglas': 'South Point Douglas',
  'The Waters Urban Village': 'The Waters Urban Village', 'Kapyong Barracks': 'the former Kapyong Barracks',
};
const siteName = (n) => SITE_NAME[n] || (/^the /i.test(n) ? n : `the ${n}`);
const centreName = (n) => 'the ' + n.replace(/ \(emerging\)$/, '').replace(/ Area$/, ' area')
  .replace(/\bAve W\b/, 'Avenue West').replace(/\bRd\b/, 'Road');
// OurWinnipeg designation, centres and redevelopment sites (governmental
// forces) plus the life-cycle stage it implies (land use and life cycle).
export function planPara(name, ch, level, opts = {}) {
  const t = [planDesignationPara(name, ch, level), lifeCycleSentence(ch, level, opts)].filter(Boolean).join(' ');
  return t || null;
}

// Designation share of the top OurWinnipeg category, or null when no plan data.
function planTop(ch) {
  const st = ch?.structure;
  if (!st || Array.isArray(st)) return null;
  const ranked = Object.entries(st).filter(([k]) => PLAN_ONE[k]).sort((a, b) => b[1] - a[1]);
  if (!ranked.length || ranked[0][1] < 0.25) return null;
  return { ranked, top: ranked[0][0], topShare: ranked[0][1] };
}

export function planDesignationPara(name, ch, level) {
  const p = planTop(ch);
  if (!p) return null;
  const { ranked, top, topShare } = p;
  const noun = areaNoun(level);
  const lead = "Under the City's OurWinnipeg development plan (Complete Communities Direction Strategy), ";
  const parts = [];
  if (topShare >= PLAN_SINGLE) {
    const gloss = PLAN_GLOSS[top] ? `, ${PLAN_GLOSS[top](noun)}` : '';
    parts.push(`${lead}${name} is designated ${PLAN_ONE[top]}${gloss}.`);
  } else {
    const span = ranked.filter(([, v]) => v >= PLAN_PART).map(([k]) => PLAN_MANY[k]);
    parts.push(span.length > 1 ? `${lead}${name} spans ${joinAnd(span)}.` : `${lead}${name} falls mainly within ${span[0]}.`);
  }
  const centres = [].concat(ch.centres || []).map(centreName);
  if (centres.length) parts.push(`The plan identifies ${joinAnd(centres)} as ${centres.length > 1 ? 'Regional Mixed Use Centres' : 'a Regional Mixed Use Centre'}.`);
  const sites = [].concat(ch.sites || []).map(siteName);
  const plural = sites.length > 1 || /Lands$/i.test(sites[0] || '');
  if (sites.length) parts.push(`${capitalise(joinAnd(sites))} ${plural ? 'are' : 'is'} ${sites.length > 1 ? '' : 'a '}designated Major Redevelopment Site${sites.length > 1 ? 's' : ''}.`);
  return parts.join(' ');
}

// Life-cycle stage from the designation (and, for Recent Communities, whether
// building is still under way) — only when one designation holds most of the area.
export function lifeCycleSentence(ch, level, { year = new Date().getFullYear() } = {}) {
  const p = planTop(ch);
  if (!p || p.topShare < PLAN_LIFE) return null;
  const noun = areaNoun(level);
  const p75 = ch.vintage?.p75;
  if (p.top === 'new') return 'It is in the early growth stage of its life cycle.';
  if (p.top === 'recent' && p75 && p75 >= year - GROWTH_YEARS) return `With much of its housing built in recent years, the ${noun} remains in the growth stage of its life cycle.`;
  if (p.top === 'recent') return `The ${noun} is largely built out and in the stable stage of its life cycle.`;
  if (p.top === 'mature') return `The ${noun} is in the stable stage of its life cycle, with change coming mainly through infill and redevelopment.`;
  return null;
}

// Schools (OpenStreetMap) and hospitals inside the area, else the nearest
// acute-care hospital. Up to SCHOOL_NAMES named, high schools first.
export const SCHOOL_NAMES = 3;
const HIGH_SCHOOL = /Collegiate|High School|Collège|Secondary/i;
export function schoolsHealthPara(ch, level) {
  if (!ch) return null;
  const noun = areaNoun(level);
  const parts = [];
  const schools = [].concat(ch.schools || []);
  if (schools.length) {
    const ordered = [...schools.filter(n => HIGH_SCHOOL.test(n)), ...schools.filter(n => !HIGH_SCHOOL.test(n))];
    const named = ordered.slice(0, SCHOOL_NAMES);
    parts.push(schools.length === 1 ? `${named[0]} is located within the ${noun}.`
      : schools.length > SCHOOL_NAMES ? `Schools within the ${noun} include ${joinAnd(named)}, among others.`
      : `Schools within the ${noun} include ${joinAnd(named)}.`);
  }
  const hospitals = [].concat(ch.hospitals || []);
  if (hospitals.length) parts.push(`${joinAnd(hospitals)} ${hospitals.length > 1 ? 'are' : 'is'} located within the ${noun}.`);
  const nh = ch.nearestHospital;
  if (nh?.name && !hospitals.includes(nh.name)) {
    const dist = nh.km < 1 ? 'less than 1 km away' : `about ${Math.round(nh.km)} km away`;
    parts.push(`The nearest hospital is ${nh.name}, ${dist}.`);
  }
  return parts.length ? parts.join(' ') : null;
}

// Recent development from building permits (last five years): new dwelling
// units against the area's census households, what kind of housing they are,
// demolitions / conversions, and new non-residential buildings.
export const DEV_BANDS = [[15, 'Residential construction has been very active'],
  [5, 'There has been steady residential construction'],
  [1.5, 'There has been modest new residential construction']];
export const DEV_MIX_MIN = 10;        // fewer new units = no "mainly …" clause
export const DEV_NONRES = 3;          // new non-residential buildings worth a sentence
const DEV_TYPE = { sf: 'single-family homes', semi: 'row housing and duplexes', apt: 'apartment buildings' };
// Small areas (under SMALL_POP residents or SMALL_HOUSEHOLDS households): a few
// dozen units would read "very active" against the tiny stock (Logan-C.P.R.: 52
// units, 300 households), so the wording follows the unit count instead.
export const SMALL_HOUSEHOLDS = 400;
export function developmentPara(pm, households, { small = false } = {}) {
  if (!pm?.units || !households) return null;
  const u = pm.units;
  const created = (u.sf || 0) + (u.semi || 0) + (u.apt || 0) + (u.other || 0);
  const rate = created / households * 100;
  const band = small || households < SMALL_HOUSEHOLDS
    ? (created >= DEV_MIX_MIN ? [0, 'There has been some new residential construction']
      : created > 0 ? [0, 'There has been limited new residential construction'] : null)
    : DEV_BANDS.find(([min]) => rate >= min);
  const parts = [];
  let lead = band ? `${band[1]} over the past five years` : 'There has been little new residential construction over the past five years';
  if (band && created >= DEV_MIX_MIN) {
    // "other" (dormitories, rooming houses, mixed buildings) is never named.
    const shares = Object.keys(DEV_TYPE).map(k => [k, (u[k] || 0) / created]).sort((a, b) => b[1] - a[1]);
    const named = shares.filter(([, v]) => v >= 0.2).map(([k]) => DEV_TYPE[k]);
    if (shares[0][1] >= 0.6) lead += `, mostly ${DEV_TYPE[shares[0][0]]}`;
    else if (named.length >= 2) lead += `, including ${joinAnd(named)}`;
  }
  parts.push(lead + '.');
  const lost = pm.lost || 0;
  if (lost >= 10 && lost >= created) parts.push('Demolitions and conversions have removed more dwellings than were added.');
  else if (lost >= 10 && lost >= created / 2) parts.push('Demolitions and conversions have offset part of the new construction.');
  if ((pm.nonres || 0) >= DEV_NONRES) parts.push('Several new non-residential buildings have also been built.');
  return parts.join(' ');
}

// Main highways only — PTHs through the municipality, else what passes nearby.
// Returns a predicate ("is served by …") to join onto the location sentence, or
// a standalone sentence when nothing passes through.
function accessClause(hw) {
  if (!hw) return null;
  const through = hw.through || [], nearby = hw.nearby || [];
  const pth = through.filter(r => r.startsWith('PTH'));
  if (pth.length) return `is served by ${joinAnd(pth.slice(0, 4))}${pth.length > 4 ? ', among other provincial highways' : ''}`;
  if (through.length) return `is served by ${joinAnd(through.slice(0, 2))}`;
  const near = nearby.find(n => n.route.startsWith('PTH')) || nearby[0];
  if (near) return `${near.route} passes nearby.`;
  return 'There is no all-weather provincial road access; the community is reached by air, water or winter road.';
}

// ---- public API ----------------------------------------------------------------
// subject/benchmarks are census_profile regions; `years` the censusYears array;
// `period` the selected demographics census; `industry` / `highways` the
// (optional) parsed census_industry.json / mb_csd_highways.json; `services`
// the appraiser's local inputs ({ checked, nearest, employers }).
// Returns { blocks, table, industryTable, stats }.
export function buildCensusNarrative({ subject, benchmarks = [], years, period, industry = null, highways = null, services = null, wpgContext = null }) {
  const s = regionStats(subject, { years, period });
  const sInd = industryStats(industry, subject?.uid, period);
  const sHw = subject?.level === 'CSD' ? (highways?.csd?.[subject.uid] ?? null) : null;
  const isWpg = String(subject?.level || '').startsWith('WPG_');
  const sCtx = isWpg ? (wpgContext?.areas?.[subject.uid] ?? null) : null;
  const wpgText = isWpg ? wpgLocation(s, sCtx, subject.level) : null;
  // `benchmarks` arrive in the user's Area 2/3 order, which both the prose and
  // the tables keep.
  const bm = benchmarks.filter(Boolean).map(r => {
    const stats = regionStats(r, { years, period });
    return { stats, name: stats.name, level: r.level, industry: industryStats(industry, r.uid, period) };
  });

  const head = [
    { type: 'title', text: `${s.name} — community profile` },
    { type: 'meta',  text: `Statistics Canada Census of Population; demographics ${period} Census` +
        (bm.length ? ` · benchmarks: ${bm.map(b => b.name).join(', ')}` : '') },
  ];
  const ch = sCtx?.character ?? null;
  const small = subject?.level === 'WPG_Nbhd' && s.pop != null && s.pop < SMALL_POP;
  const industrial = isWpg && isIndustrialArea(sCtx);
  // Named employers are local knowledge the appraiser types in (Local inputs).
  const employers = isWpg ? [] : (services?.employers || []).map(e => String(e).trim()).filter(Boolean);
  // Services come from the appraiser's checklist (service-tier.js rubric), not data.
  const svcText = !isWpg && services?.checked?.length ? servicesPara(s.name, services.checked, services.nearest, { pop: s.pop }) : null;
  const luText = isWpg ? landUsePara(s.name, sCtx?.landuse, subject.level) : null;
  const schoolText = isWpg ? schoolsHealthPara(ch, subject.level) : null;
  const planText = isWpg ? planDesignationPara(s.name, ch, subject.level) : null;
  const lifeText = isWpg ? lifeCycleSentence(ch, subject.level) : null;
  const devText = isWpg ? developmentPara(sCtx?.permits, s.households, { small }) : null;
  const linkText = isWpg ? wpgLinkages(sCtx, subject.level) : accessSentence(s.name, sHw);

  const core = {
    [H.location]: locationPara(s, sHw, wpgText),
    [H.social]: socialPara(s, bm, { wpg: isWpg, small, industrial }),
    [H.economic]: sentences(economyPara(s, sInd, bm, { hw: sHw, employers, wpg: isWpg, small }), marketSentence(s, bm, { small })),
    [H.governmental]: planText,
    [H.environmental]: sentences(linkText, svcText, schoolText),
    [H.landUse]: sentences(luText, housingStockPara(s, { wpg: isWpg, vintage: ch?.vintage }), devText, lifeText),
  };

  // Work-file lists (skill output 1, 4 and 5).
  const first = s.chg15From || s.chg5From;
  const levelText = {
    WPG_Nbhd: 'City of Winnipeg neighbourhood, on the City\'s neighbourhood boundaries.',
    WPG_Cluster: 'City of Winnipeg neighbourhood cluster (a group of City neighbourhoods).',
    CSD: 'Whole municipality, on its census subdivision boundaries; no district within it is defined.',
  }[subject?.level] || (isWpg ? 'City of Winnipeg community area.' : `${s.name}, on Statistics Canada boundaries.`);
  const assumptions = [
    `Area level: ${levelText}`,
    `Period: demographics, income and housing from the ${period} Census` +
      (first && s.popYear && first !== s.popYear ? `; population trend ${first} to ${s.popYear}.` : '.'),
    bm.length ? `Benchmarks: ${joinAnd(bm.map(b => b.name))}.` : null,
    EFFECTIVE_DATE_NOTE,
  ];
  const meta = wpgContext?.meta || {};
  const sources = [
    `Population, age, income and housing: Statistics Canada, Census of Population, ${first && s.popYear && first !== s.popYear ? `${first} to ${s.popYear}` : period}.`,
    sInd ? `Employment by industry${sInd.commute?.total > 0 && !isWpg ? ' and place of work' : ''}: Statistics Canada, ${period} Census of Population, via CensusMapper${compiled(industry)}.` : null,
    sHw ? `Highways and distance to Winnipeg: ${highways.source || 'Manitoba Road Network'}; straight-line distance to the city limits${compiled(highways)}.` : null,
    employers.length ? 'Named employers: appraiser\'s local inputs.' : null,
    svcText ? 'Services: appraiser\'s checklist, OpenStreetMap, Statistics Canada health facilities and the Manitoba Education school directory.' : null,
    wpgText || linkText && isWpg ? `Location and linkages: ${wpgContext.source}${compiled(wpgContext)}.` : null,
    luText ? `Land use: ${meta.landuse?.source || 'City of Winnipeg zoning by-law parcels'} ; current zoning, not a land-use survey${compiled(meta.landuse)}.` : null,
    planText || schoolText || ch?.vintage ? `Development plan, housing vintage, schools and hospitals: ${meta.character?.source || 'City of Winnipeg Open Data; OpenStreetMap'}${compiled(meta.character)}.` : null,
    devText ? `Recent development: City of Winnipeg building permits${meta.permits?.from ? `, ${meta.permits.from} to ${meta.permits.to}` : ', last five years'}, against ${period} Census households${compiled(meta.permits)}.` : null,
  ];
  // What the skill asks for that the data does not cover yet.
  const gaps = isWpg ? [
    wpgText ? null : 'Location: [boundary streets; nearby major thoroughfares; rivers]',
    'Labour force: [unemployment and participation for the Winnipeg CMA, Labour Force Survey; one sentence of city-wide context]',
    planText ? null : 'Development plan: [OurWinnipeg / Complete Communities designation and its effect on intensification]',
    'Taxation: [City of Winnipeg mill rate; city-wide context only]',
    'Flood risk and nuisances: [river flood risk and dike protection; rail yards, heavy industry or other area-wide nuisances]',
    luText ? null : 'Zoning and land use: [predominant zoning; commercial strips; parks and open space]',
    lifeText ? null : 'Life cycle: [growth, stability, decline or revitalization, with the evidence]',
    schoolText ? 'Character: [general feel and condition of the area]'
      : 'Schools and character: [schools serving the neighbourhood; general feel and condition of the area]',
  ] : [
    linkText ? null : 'Location and access: [where the community sits relative to Winnipeg; highways serving it]',
    employers.length ? null
      : sInd ? 'Major employers: [name the principal local employers — enter them under Local inputs below]'
      : 'Economic base and major employers: [agriculture / manufacturing / tourism / services — name the principal employers]',
    'Labour force: [unemployment rate for the economic region, Labour Force Survey; label it as regional]',
    'Construction activity: [building permit value and housing starts, municipal permit reports or CMHC]',
    'Development plan and zoning: [governing development plan, its growth areas and the general zoning pattern; policy on subdividing farmland]',
    'Servicing: [piped water and sewer, or private wells, septic fields or lagoon; capacity]',
    'Taxation: [mill rate and tax burden against nearby municipalities]',
    svcText ? null : 'Services and amenities: [full-service / limited-service — tick the services checklist below to fill this in]',
    'Flood risk and nuisances: [designated flood area or Red River Valley Special Management Area; topography and drainage; lagoons, landfills, rail yards]',
    'Land use and life cycle: [mix and location of residential, commercial, industrial and institutional areas; build-out; life-cycle stage with the evidence]',
  ];
  const blocks = assembleBlocks(head, core, { assumptions, sources, gaps });

  // Supporting figures — the numbers behind the prose. No population count:
  // Jason's reports carry their own population tables.
  const cols = [s, ...bm.map(b => b.stats)];
  const row = (label, f) => ({ area: label, values: cols.map(c => f(c)) });
  const pct1 = (v) => v == null ? '**' : fPct1s(v);
  const pct0 = (v) => v == null ? '**' : fPct0(v);
  const table = {
    title: `Supporting figures — ${cols.map(c => c.name).join(' vs ')}`,
    columns: cols.map(c => c.name),
    rows: [
      row(`Population change, ${s.chg5From || 'prior'}–${s.popYear || 'latest'}`, c => pct1(c.chg5)),
      row(`Population change, ${s.chg15From || 'earliest'}–${s.popYear || 'latest'}`, c => pct1(c.chg15)),
      row(`Median household income (${incomeYear(period)})`, c => fUsd(c.hhIncome)),
      row(`Median dwelling value (${period})`, c => fUsd(c.dwellingVal)),
      row(`Median monthly rent (${period})`, c => fUsd(c.rent)),
      row('Owner-occupied share', c => pct0(c.ownerShare)),
      row('Single-detached share of dwellings', c => pct0(c.types?.shares.find(x => x.key === 'single_detached')?.share)),
      row('Dwellings built after 2000', c => pct0(c.post2000)),
    ],
  };
  // A one-census swing this large in a Winnipeg area is as likely a change in
  // how the census was tabulated as real growth: say so under the table, not in prose.
  if (isWpg && s.chg5 != null && (s.chg5 >= JUMP_UP || s.chg5 <= JUMP_DOWN)) {
    table.note = `Verify: the population ${s.chg5 > 0 ? 'more than doubled' : 'fell by more than half'} between the ` +
      `${s.chg5From} and ${s.popYear} censuses${s.chg5 > 0 && s.popMin < SMALL_POP ? ', from a small base' : ''}. Check whether this reflects ` +
      `${s.chg5 > 0 ? 'new housing' : 'demolitions'} or a change in how the census was tabulated before relying on the trend.`;
  }

  // Labour force by sector, subject vs benchmarks, sorted by the subject's
  // share — only when the subject has industry data for this period.
  let industryTable = null;
  if (sInd) {
    const icols = [{ name: s.name, ind: sInd }, ...bm.map(b => ({ name: b.name, ind: b.industry }))];
    const order = sInd.shares.slice().sort((a, b) => b.share - a.share).map(x => x.code);
    industryTable = {
      title: `Labour force by industry (${period}) — ${icols.map(c => c.name).join(' vs ')}`,
      columns: icols.map(c => c.name),
      rows: [
        { area: 'Labour force aged 15+', values: icols.map(c => fInt(c.ind?.labourForce)) },
        ...order.map(code => ({
          area: `${code} ${sInd.byCode.get(code).label}`,
          values: icols.map(c => { const x = c.ind?.byCode.get(code); return x ? fPct1(x.share) : '**'; }),
        })),
      ],
    };
  }
  return { blocks, table, industryTable, stats: s };
}
