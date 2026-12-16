/*
 * Area write-up layout, shared by the census narrative (municipalities,
 * Winnipeg areas, the Census Profile tab) and the community narrative.
 *
 * Follows the neighbourhood-area-narrative-mb skill (Jason, 2026-12-16), which
 * rests on The Appraisal of Real Estate, 3rd Canadian Ed., Ch. 3 and 4 and the
 * AIC residential guidelines: a core narrative under seven headings, broad to
 * specific, then the work-file lists. Order on the page:
 *
 *   Assumptions → 1 Location … 7 Area conclusion → Sources → Data gaps
 *
 * Assumptions, Sources and Data gaps are work-file material: the one-paragraph
 * copy leaves them out, and the Word export can. The prose stays general
 * (no counts, dollars or percentages; figures sit in the supporting tables),
 * so the Sources list is where each figure's period and source are given.
 */

export const H = {
  assumptions: 'Assumptions',
  location: 'Location and boundaries',
  social: 'Social forces',
  economic: 'Economic forces',
  governmental: 'Governmental forces',
  environmental: 'Environmental forces and linkages',
  landUse: 'Land use composition and life cycle',
  conclusion: 'Area conclusion',
  sources: 'Sources',
  gaps: 'Data gaps',
};

/** Core narrative headings, in order (skill sections 1–7). */
export const CORE_HEADINGS = [H.location, H.social, H.economic, H.governmental, H.environmental, H.landUse, H.conclusion];

/** Work-file sections: not part of the report text. */
export const WORKFILE_HEADINGS = [H.assumptions, H.sources, H.gaps];

/** The conclusion is the appraiser's judgement: the tool leaves a placeholder. */
export const CONCLUSION_STUB = '[Two to four sentences: overall appeal of the area, demand outlook, and its key strengths and weaknesses. No reference to the subject or to a property type.]';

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
