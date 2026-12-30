// Values read from the shared folder must reach the page as text, even when
// a file holds markup where a number or a year belongs.
import { describe, it, expect } from 'vitest';
import { fmtUsd } from '../src/altus-costs.js';
import { issueSpanHtml } from '../src/parade.js';
import { sourceHtml } from '../src/apartment-comps.js';

const BAD = '"><b data-zz>x</b>';
const render = (html) => {
  const el = document.createElement('div');
  el.innerHTML = html;
  return el;
};

describe('shared-file values are shown as text', () => {
  it('Altus low and high prices', () => {
    const el = render(fmtUsd(BAD));
    expect(el.querySelector('[data-zz]')).toBeNull();
    expect(el.textContent).toBe(`$${BAD}`);
    expect(fmtUsd(1250)).toBe('$1,250');
    expect(fmtUsd(null)).toBe('**');
  });

  it('Parade of Homes year and latest issue', () => {
    expect(render(issueSpanHtml([BAD], BAD)).querySelector('[data-zz]')).toBeNull();
    expect(render(issueSpanHtml([BAD], '')).querySelector('[data-zz]')).toBeNull();
    expect(issueSpanHtml([2012, 2026], 'Spring 2026')).toBe('from 2012 through Spring 2026');
    expect(issueSpanHtml([2012, 2026], '')).toBe('from 2012 through 2026');
  });

  it('apartment database row number', () => {
    const el = render(sourceHtml({ src: 'db', sheet: 'Sales', row: BAD }));
    expect(el.querySelector('[data-zz]')).toBeNull();
    expect(sourceHtml({ src: 'db', sheet: 'Sales', row: 42 })).toBe('Database, Sales row 42');
  });
});
