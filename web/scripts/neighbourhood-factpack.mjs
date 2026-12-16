#!/usr/bin/env node
// Fact packs for the skill-written area write-ups (neighbourhood-area-narrative-mb).
//
// One markdown file per area with what the site already knows: jurisdiction
// type, census figures and the comparison table, industry and commuting,
// highways and distance to Winnipeg, facilities and service level, the zoning
// by-law from the Zoning registry, and the data-built write-up. A research
// agent starts from these figures and looks up only what the site lacks
// (servicing, flood protection, unemployment, corridors, economic risk).
//
//   node scripts/neighbourhood-factpack.mjs <out-folder> <target> [<target> ...]
// A target is a census subdivision name as the census lists it
// ("Hanover (RM)", "Steinbach (CY)") or a community from the map sheets
// ("community:Gimli"). Writes <out-folder>/<id>.md and targets.json.

/* global process, console */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(HERE, '..', 'public');
const ZONING = process.env.ZONING_JSON
  || 'D:/Dropbox/SharedInfo/AppMarketData/AppMarketData-Internal/Zoning/zoning.json';
const [outDir, ...targets] = process.argv.slice(2);
if (!outDir || !targets.length) { console.error('usage: neighbourhood-factpack.mjs <out-folder> <target> ...'); process.exit(1); }

globalThis.fetch = async (url) => {
  const f = join(PUBLIC, String(url).replace(/^\.?\//, ''));
  if (!existsSync(f)) return { ok: false, status: 404, json: async () => null, text: async () => null };
  const text = readFileSync(f, 'utf8');
  return { ok: true, status: 200, json: async () => JSON.parse(text), text: async () => text };
};

const { loadCensusProfile } = await import('../src/census-profile.js');
const { loadCensusIndustry } = await import('../src/census-industry.js');
const { loadCsdHighways } = await import('../src/csd-highways.js');
const { cleanName } = await import('../src/geography.js');
const { buildCensusNarrative } = await import('../src/census-narrative.js');
const { communityServices, serviceTable, commuteTable, applyCorrections, parseCorrectionsCsv } = await import('../src/community-narrative.js');

const [data, industry, highways] = await Promise.all([loadCensusProfile(), loadCensusIndustry(), loadCsdHighways()]);
for (const r of data.regions) r.name = cleanName(r.name, r.level);
const years = (data.censusYears || []).map(String);
const period = '2021';
const byUid = new Map(data.regions.map(r => [r.uid, r]));
const benchmarks = [data.regions.find(r => r.level === 'CMA' && /^winnipeg/i.test(r.name)), byUid.get('46')];
const fixes = parseCorrectionsCsv(readFileSync(join(HERE, 'data', 'mb_community_corrections.csv'), 'utf8'));
const { communities } = applyCorrections(JSON.parse(readFileSync(join(HERE, 'data', 'mb_communities.json'), 'utf8')).communities, fixes);
const zoning = existsSync(ZONING) ? JSON.parse(readFileSync(ZONING, 'utf8')).municipalities : [];

const fold = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
const TYPE = { CY: 'city', T: 'town', VL: 'village', RM: 'rural municipality', MU: 'municipality', LGD: 'local government district' };
const typeOf = (name) => TYPE[(name.match(/\(([A-Z]+)\)\s*$/) || [])[1]] || 'census subdivision';
const baseName = (name) => name.replace(/(\s*\([^)]+\))+\s*$/, '');
const csds = data.regions.filter(r => r.level === 'CSD' && r.uid.startsWith('46'));

const mdTable = (t) => !t ? '' : [
  `**${t.title}**`, '',
  `| | ${t.columns.join(' | ')} |`, `|---|${t.columns.map(() => '---').join('|')}|`,
  ...t.rows.map(r => `| ${r.area} | ${r.values.join(' | ')} |`),
  t.note ? `\n_${t.note}_` : '', ''].join('\n');

function zoningFor(csd) {
  // Match name AND kind: the City of Thompson and the RM of Thompson share a name.
  const want = fold(baseName(csd.name));
  const code = (csd.name.match(/\(([A-Z]+)\)\s*$/) || [])[1];
  const KIND = { CY: /^City of/i, T: /^Town of/i, VL: /^Village of/i, RM: /^(RM|Rural Municipality|Municipality) of/i, MU: /^(Municipality|RM) of/i, LGD: /^(LGD|Local Government District) of/i };
  const z = zoning.find(m => fold(m.label.replace(/^(City|Town|Village|RM|Municipality|Rural Municipality|LGD|Local Government District) of /i, '')) === want
    && (!KIND[code] || KIND[code].test(m.label)));
  if (!z) return '_No by-law in the Zoning registry for this municipality._\n';
  const cur = z.currency || {};
  const byCat = {};
  for (const zone of z.zones || []) (byCat[zone.category || 'other'] ||= []).push(`${zone.code} ${zone.name}`);
  return [
    `- Zoning by-law: ${z.bylaw_title ? `${z.bylaw_title} ` : ''}No. ${z.bylaw_no}${z.adopted ? ` (adopted ${z.adopted})` : ''}${z.consolidated_to ? `, consolidated to ${z.consolidated_to}` : ''}`,
    `- Currency check ${cur.checked || '?'}: ${cur.status || '?'}${cur.new_amendments?.length ? `; amendments not in our copy: ${cur.new_amendments.join(', ')}` : ''}`,
    z.note ? `- Registry note: ${z.note}` : null,
    ...Object.entries(byCat).map(([k, v]) => `- ${k} zones: ${v.join('; ')}`),
    '',
  ].filter(Boolean).join('\n');
}

function highwaysFor(csd) {
  const hw = highways?.csd?.[csd.uid];
  if (!hw) return '_No highway record._\n';
  return [
    `- Through: ${(hw.through || []).join(', ') || 'none'}`,
    `- Nearby (≤15 km): ${(hw.nearby || []).map(n => `${n.route} ${n.km} km ${n.dir}`).join(', ') || 'none'}`,
    `- Winnipeg: ${hw.adjoins ? 'adjoins' : `${hw.wpgKm} km ${hw.wpgDir}`} (straight line to city limits${hw.centre ? `, from ${hw.centre}` : ''})`,
    '',
  ].join('\n');
}

function facilitiesFor(c) {
  if (!c) return '_No map-sheet community record._\n';
  const svc = communityServices(c);
  const f = Object.entries(c.facilities || {}).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join('; ') : v}`);
  return [
    `- Service level: ${svc.tier.label}${c.service?.name ? `; nearest larger centre ${c.service.name} (${Math.round(c.service.km)} km ${c.service.dir})` : ''}`,
    `- Roads: on ${(c.roads?.on || []).join(', ') || 'none'}${c.roads?.near ? `; near ${c.roads.near.route} ${c.roads.near.km} km ${c.roads.near.dir}` : ''}`,
    `- Facilities (OpenStreetMap, StatCan ODHF, MB Education; may be incomplete): ${f.join(' | ')}`,
    c.census ? `- Community census (${c.census.kind}): population 2016 ${c.census.pop16}, 2021 ${c.census.pop21}; dwellings ${c.census.dwell}, occupied by usual residents ${c.census.occ}` : null,
    '', mdTable(serviceTable(c, svc)),
  ].filter(v => v != null).join('\n');
}

// Services in the municipality's other communities: an RM's main centre can be a
// hamlet (Armstrong reads Narcisse) while the school, store or clinic is elsewhere
// (Inwood). One line per community that has any of the rubric's services.
function otherCommunities(csdUid, self) {
  const KEYS = { grocery: 'grocery', bank: 'bank or credit union', clinic: 'clinic', hospital: 'hospital', school_hs: 'school to Grade 12', pharmacy: 'pharmacy', police: 'police' };
  const has = (v) => (Array.isArray(v) ? v.length : Number(v) || 0) > 0;
  const rows = communities.filter(x => x.csd === csdUid && x !== self).map(x => {
    const f = x.facilities || {};
    const got = Object.entries(KEYS).filter(([k]) => has(f[k]))
      .map(([k, label]) => Array.isArray(f[k]) ? `${label} (${f[k].join('; ')})` : label);
    return got.length ? `- ${x.name}: ${got.join(', ')}` : null;
  }).filter(Boolean);
  return rows.length
    ? ['', '**Other communities in the municipality** (same sources; may be incomplete)', '', ...rows, ''].join('\n')
    : '';
}

const plain = (blocks) => blocks.map(b => b.type === 'heading' ? `\n### ${b.text}` : b.type === 'bullet' ? `- ${b.text}` : b.type === 'para' ? b.text : '').join('\n');

mkdirSync(outDir, { recursive: true });
const written = [];
for (const t of targets) {
  const isCommunity = t.startsWith('community:');
  const name = isCommunity ? t.slice('community:'.length) : t;
  const c = isCommunity ? communities.find(x => fold(x.name) === fold(name)) : null;
  const csd = isCommunity ? byUid.get(c?.csd) : csds.find(r => r.name === name);
  if (!csd) { console.warn(`[factpack] not found: ${t}`); continue; }
  const self = c || communities.find(x => x.csd === csd.uid && fold(x.name) === fold(baseName(csd.name)))
    || communities.find(x => x.csd === csd.uid && x.isCentre) || null;
  const id = isCommunity ? `community-${fold(name)}` : `csd-${csd.uid}`;
  const nar = buildCensusNarrative({ subject: csd, benchmarks, years, period, industry, highways });
  const ind = industry?.regions?.find(x => x.uid === csd.uid)?.data?.[period];
  const pop = Object.entries(csd.trends || {}).filter(([, v]) => v?.population).map(([y, v]) => `${y}: ${v.population.toLocaleString('en-CA')}`);
  const title = isCommunity ? `${name} (unincorporated urban centre in ${csd.name})` : `${baseName(csd.name)} (${typeOf(csd.name)})`;
  const md = [
    `# Fact pack: ${title}`, '',
    `- Target id: ${id}`,
    `- Jurisdiction type: ${isCommunity ? `unincorporated urban centre within the ${typeOf(csd.name)} of ${baseName(csd.name)}; census tables below are for the whole ${typeOf(csd.name)} (next level up), so label them as such` : typeOf(csd.name)}`,
    `- Census subdivision: ${csd.name} (${csd.uid})`,
    `- Population (work-file only, never in the report text): ${pop.join('; ')}`,
    '', '## Census comparison (Statistics Canada; this table follows the Demographic and Housing Overview lead-in)', '',
    mdTable(nar.table), mdTable(nar.industryTable),
    ind?.commute ? mdTable(commuteTable(csd.name, ind.commute, period)) : '',
    '## Highways and distance (Manitoba Road Network 2023)', '', highwaysFor(csd),
    '## Services and facilities', '', facilitiesFor(self), isCommunity ? '' : otherCommunities(csd.uid, self),
    '## Zoning (site Zoning registry, from the municipal by-law)', '', zoningFor(csd),
    '## Data-built write-up currently on the site (for reference; rewrite, do not copy)', plain(nar.blocks), '',
  ].join('\n');
  writeFileSync(join(outDir, `${id}.md`), md);
  written.push({ id, target: t, name: isCommunity ? name : baseName(csd.name), csd: csd.uid, csdName: csd.name, kind: isCommunity ? 'community' : 'csd', type: isCommunity ? 'unincorporated' : typeOf(csd.name) });
  console.log(`[factpack] ${id}.md  ${title}`);
}
writeFileSync(join(outDir, 'targets.json'), JSON.stringify(written, null, 2));
