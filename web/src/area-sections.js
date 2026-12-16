/*
 * Area write-up layout, shared by the census narrative (municipalities,
 * Winnipeg areas, the Census Profile tab) and the community narrative.
 *
 * Follows the neighbourhood-area-narrative-mb skill (Jason, 2026-12-16, headings
 * as revised that day), which
 * rests on The Appraisal of Real Estate, 3rd Canadian Ed., Ch. 3 and 4 and the
 * AIC residential guidelines: a core narrative under seven headings, broad to
 * specific, then the work-file lists. Order on the page:
 *
 *   Assumptions → Location … Conclusion → Sources → Data gaps
 *
 * Assumptions, Sources and Data gaps are work-file material: the one-paragraph
 * copy leaves them out, and the Word export can. The prose stays general
 * (no counts, dollars or percentages; figures sit in the supporting tables),
 * so the Sources list is where each figure's period and source are given.
 */

export const H = {
  assumptions: 'Assumptions',
  location: 'Location',
  governmental: 'Governmental Forces',
  socioEconomic: 'Social and Economic Forces',
  demographic: 'Demographic and Housing Overview',
  environmental: 'Environmental Forces and Linkages',
  landUse: 'Land Use and Life Cycle',
  conclusion: 'Conclusion',
  sources: 'Sources',
  gaps: 'Data gaps',
};

/** Core narrative headings, in the skill's order, exactly as written there. */
export const CORE_HEADINGS = [H.location, H.governmental, H.socioEconomic, H.demographic, H.environmental, H.landUse, H.conclusion];

/** Work-file sections: not part of the report text. */
export const WORKFILE_HEADINGS = [H.assumptions, H.sources, H.gaps];

/** The conclusion is the appraiser's judgement: the tool leaves a placeholder. */
export const CONCLUSION_STUB = "[Two sentences: the area's role (e.g. main service and employment centre of the region) and its growth or servicing outlook. No reference to the subject or to a property type.]";

/**
 * The Demographic and Housing Overview is one lead-in sentence; the census
 * comparison table follows it in the report (the tab's supporting figures).
 */
export function demographicLeadIn({ wpg = false } = {}) {
  return `The following summarizes and compares the local area across various demographic attributes and income levels, relative to ${wpg ? 'the City of Winnipeg' : 'Winnipeg'} and Manitoba, based on Statistics Canada Census data.`;
}

/** "Based on Statistics Canada information, employment is led by …" */
export function statcanLead(text) {
  if (!text) return null;
  return `Based on Statistics Canada information, ${text.charAt(0).toLowerCase()}${text.slice(1)}`;
}

export const EFFECTIVE_DATE_NOTE = 'Effective date: not set. Each figure is as of the date given under Sources.';

/**
 * Assemble the blocks: title/meta first, then Assumptions, the core sections
 * that have text, the conclusion placeholder, Sources and Data gaps.
 * @param {object[]} head   title/meta blocks
 * @param {object}   core   { [heading]: paragraph text | null }
 * @param {string[]} assumptions, sources, gaps  bullet lines
 */
export function assembleBlocks(head, core, { assumptions = [], sources = [], gaps = [] } = {}) {
  const blocks = [...head];
  const list = (heading, items) => {
    const lines = items.filter(Boolean);
    if (!lines.length) return;
    blocks.push({ type: 'heading', text: heading });
    for (const t of lines) blocks.push({ type: 'bullet', text: t });
  };
  list(H.assumptions, assumptions);
  for (const h of CORE_HEADINGS) {
    const text = h === H.conclusion ? (core[h] || CONCLUSION_STUB) : core[h];
    if (text) blocks.push({ type: 'heading', text: h }, { type: 'para', text });
  }
  list(H.sources, sources);
  list(H.gaps, gaps);
  return blocks;
}

/** "compiled 2026-10-31" from a data file's generatedAt, else ''. */
export const compiled = (meta) => {
  const d = String(meta?.generatedAt || '').slice(0, 10);
  return d ? ` (compiled ${d})` : '';
};

/** Join sentences, dropping empties; null when nothing is left. */
export const sentences = (...parts) => {
  const t = parts.flat().filter(Boolean).join(' ');
  return t || null;
};
