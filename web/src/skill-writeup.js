/*
 * Skill-written area write-ups (neighbourhood-area-narrative-mb), researched
 * by an agent every six months and merged into neighbourhood.json by
 * build-neighbourhood.mjs. Pure functions, no DOM:
 *
 *   checkWriteup(rec)  the skill's rules as gates (errors block publishing)
 *   skillBlocks(rec)   the record as narrative blocks for the tab's cards
 *   forWord(sections)  { html, text } for "Copy for Word"
 *
 * Record shape (one JSON file per area, written by the research agent):
 *   { id, name, jurisdiction, effectiveDate, assumptions[], sections[{heading,text}],
 *     sources[{item, source, url, date}], workfile[], gaps[], verify[] }
 */

import { H, CORE_HEADINGS } from './area-sections.js';
import { escapeHtml } from './escape.js';

export const WORDS_MIN = 300;
export const WORDS_MAX = 400;
const STATCAN_LEAD = 'Based on Statistics Canada information,';
// The lead-in may name the area it covers ("… compares the Rural Municipality of Gimli, which contains the community, …").
const DEMO_LEAD = /^The following summarizes and compares the .+based on Statistics Canada Census data\.$/s;
// Property-type language belongs in market modules, not the core narrative.
const PROPERTY_TYPE = /\b(vacancy|vacancies|absorption|cap(italization)? rates?|lease rates?|rental market|the subject)\b/i;

const BYLAW = /\bBy-?law\s+(No\.?\s*)?\d[\w-]*/i;
const BOUNDARY_FILLER = /\bdefined by the (municipal|city|town|village)?\s*boundar/i;
const MARKETING = /\b(vibrant|thriving|nestled|picturesque|charming|bustling|world[- ]class|premier|ideal(ly)?|perfect(ly)?|beautiful|gateway to|rich (history|heritage)|best of both worlds|close[- ]knit|dynamic|stunning|breathtaking|unparalleled|second to none)\b/i;
const SERVICES = [/hospital|health cent|clinic|medical/i, /RCMP|police/i, /grocer/i, /bank|credit union/i, /school|Grade 12|collegiate/i];
const wordsOf = (t) => String(t || '').trim().split(/\s+/).filter(Boolean).length;
/** Core narrative words including headings, as the skill counts them. */
export function wordCount(sections = []) {
  return sections.reduce((n, s) => n + wordsOf(s.heading) + wordsOf(s.text), 0);
}
const sentenceCount = (t) => (String(t).match(/[^.!?]+[.!?]+(\s|$)/g) || []).length;

/**
 * The skill's rules. `errors` stop a write-up from publishing (the data-built
 * text stays); `warnings` publish but show in the card's Verify banner.
 */
export function checkWriteup(rec) {
  const errors = [], warnings = [];
  const secs = Array.isArray(rec?.sections) ? rec.sections : [];
  const heads = secs.map(s => s.heading);
  if (heads.join('|') !== CORE_HEADINGS.join('|')) errors.push(`Headings must be, in order: ${CORE_HEADINGS.join('; ')}.`);
  if (!rec?.id) errors.push('Missing id.');
  if (secs.some(s => !String(s.text || '').trim())) errors.push('A section is empty.');
  const n = wordCount(secs);
  if (n < WORDS_MIN || n > WORDS_MAX) warnings.push(`Core narrative is ${n} words; the skill asks for ${WORDS_MIN} to ${WORDS_MAX}.`);
  const all = secs.map(s => s.text).join('\n');
  if (/[—–]/.test(all)) errors.push('Contains an em or en dash.');
  if (/\*\*|^#|\[[^\]]*\]|\[\d+\]/m.test(all)) errors.push('Contains markdown, a placeholder or a citation marker.');
  if (/\bmill rate|\bmills?\b.*\btax|\btax rate/i.test(all)) errors.push('Mill rates and tax comparisons belong in the work-file, not the text.');
  if (PROPERTY_TYPE.test(all)) errors.push(`Property-type or subject language: "${all.match(PROPERTY_TYPE)[0]}".`);
  // House rules (Jay, 2026-12-16): no by-law numbers, no boundary filler, no marketing words.
  if (BYLAW.test(all)) errors.push(`Quotes a by-law number: "${all.match(BYLAW)[0]}".`);
  if (BOUNDARY_FILLER.test(all)) errors.push('Says the area is defined by the municipal boundary; leave that out.');
  const sales = all.match(MARKETING);
  if (sales) errors.push(`Marketing language: "${sales[0]}".`);
  const get = (h) => secs.find(s => s.heading === h)?.text || '';
  const svcHits = SERVICES.filter(re => re.test(get(H.environmental))).length;
  if (heads.length && svcHits < 3) warnings.push(`${H.environmental} names few local services (health care, policing, grocery, banking, schooling).`);
  if (heads.length && !get(H.socioEconomic).startsWith(STATCAN_LEAD)) errors.push(`${H.socioEconomic} must open with "${STATCAN_LEAD}".`);
  if (heads.length && !DEMO_LEAD.test(get(H.demographic).trim())) errors.push(`${H.demographic} must be the skill's lead-in sentence.`);
  if (heads.length && sentenceCount(get(H.conclusion)) !== 2) warnings.push(`${H.conclusion} should be two sentences.`);
  // Population counts and growth rates live in the census table. Servicing
  // capacity ("a design population of 32,150", "capacity at about 22,000
  // residents") is what the skill asks for, so those sentences are allowed.
  const POP = /\b\d{1,3}(,\d{3})+\s+(residents|people|persons)\b|\bpopulation of \d|\bpopulation (grew|increased|rose|fell|declined)\b/i;
  const CAPACITY = /capacity|design population|lagoon|treatment|plant|serv(e|es|ed|ing|icing)\b/i;
  if (all.split(/(?<=[.!?])\s+/).some(t => POP.test(t) && !CAPACITY.test(t))) {
    errors.push('Population counts or growth belong in the census table, not the text.');
  }
  // Every statistic gives its period: a percentage or $ figure with no year in its sentence.
  for (const sent of all.split(/(?<=[.!?])\s+/)) {
    if (/\d(\.\d+)?\s?%|\$\s?\d/.test(sent) && !/\b(19|20)\d{2}\b|\b(that|the same) (census|year|month|period)\b/i.test(sent)) warnings.push(`No period given for: "${sent.trim().slice(0, 90)}"`);
  }
  return { errors, warnings, words: n };
}

const srcLine = (s) => (typeof s === 'string' ? s
  : [s.item && `${s.item}:`, s.source, s.date && `(${s.date})`, s.url].filter(Boolean).join(' '));

/** Narrative blocks for the tab (same shapes as census-narrative). */
export function skillBlocks(rec) {
  const blocks = [
    { type: 'title', text: `${rec.name} — area write-up` },
    { type: 'meta', text: `Researched and written to the area-narrative skill; effective date ${rec.effectiveDate || 'not set'}` },
    { type: 'heading', text: H.assumptions },
    ...(rec.assumptions || []).map(text => ({ type: 'bullet', text })),
  ];
  for (const s of rec.sections || []) blocks.push({ type: 'heading', text: s.heading }, { type: 'para', text: s.text });
  const list = (heading, items) => {
    if (!items?.length) return;
    blocks.push({ type: 'heading', text: heading });
    for (const t of items) blocks.push({ type: 'bullet', text: t });
  };
  list(H.sources, [...(rec.sources || []).map(srcLine), ...(rec.workfile || []).map(t => `Work-file: ${t}`)]);
  list(H.gaps, rec.gaps);
  return blocks;
}

/**
 * The core narrative for pasting into Word: headings in bold on their own
 * lines, then paragraphs; no fonts set, so the text takes the document's
 * style. Work-file sections are left out. `table` (optional, the census
 * comparison) goes after the Demographic and Housing Overview lead-in.
 */
export function forWord(sections, { table = null } = {}) {
  const core = sections.filter(s => CORE_HEADINGS.includes(s.heading) && String(s.text || '').trim());
  const paras = (t) => String(t).split(/\n\s*\n/).map(p => p.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
  const html = [];
  const text = [];
  for (const s of core) {
    html.push(`<p style="margin:12pt 0 3pt 0"><b>${escapeHtml(s.heading)}</b></p>`);
    text.push(s.heading);
    for (const p of paras(s.text)) { html.push(`<p style="margin:0 0 6pt 0">${escapeHtml(p)}</p>`); text.push(p); }
    if (table && s.heading === H.demographic) {
      const cell = 'border:1px solid #999;padding:2pt 5pt';
      html.push(`<table style="border-collapse:collapse;margin:0 0 6pt 0"><thead><tr><th style="${cell}"></th>${table.columns.map(c => `<th style="${cell}">${escapeHtml(c)}</th>`).join('')}</tr></thead>` +
        `<tbody>${table.rows.map(r => `<tr><td style="${cell}">${escapeHtml(r.area)}</td>${r.values.map(v => `<td style="${cell};text-align:right">${escapeHtml(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      text.push(...table.rows.map(r => [r.area, ...r.values].join('\t')));
    }
    text.push('');
  }
  return { html: html.join('\n'), text: text.join('\n').trim() };
}
