import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { resetPrefs, wireResetButton } from '../src/reset-defaults.js';
import { getPref, setPref } from '../src/prefs.js';

beforeEach(() => { localStorage.clear(); document.body.innerHTML = ''; });

describe('resetPrefs', () => {
  it('forgets a tab\'s saved options and returns an empty object', () => {
    setPref('capRates.v1', { quarter: 'Q1 2020', types: ['Retail'], yearFrom: '2015' });
    expect(resetPrefs('capRates.v1')).toEqual({});
    expect(getPref('capRates.v1')).toEqual({});
  });

  it('keeps the named keys', () => {
    setPref('neighbourhood.v1', { area: 'a1', item: 'i9', initials: 'JS' });
    expect(resetPrefs('neighbourhood.v1', ['initials'])).toEqual({ initials: 'JS' });
    expect(getPref('neighbourhood.v1')).toEqual({ initials: 'JS' });
  });

  it('leaves every other saved value alone (other tabs, home province, company name)', () => {
    setPref('province', '47');
    setPref('firm', 'JKS Consulting Inc.');
    setPref('yardi.v1', { centre: 'Calgary' });
    setPref('capRates.v1', { quarter: 'Q1 2020' });
    resetPrefs('capRates.v1');
    expect(getPref('province')).toBe('47');
    expect(getPref('firm')).toBe('JKS Consulting Inc.');
    expect(getPref('yardi.v1')).toEqual({ centre: 'Calgary' });
  });

  it('copes with nothing saved', () => {
    expect(resetPrefs('nothing.v1', ['initials'])).toEqual({});
  });
});

describe('wireResetButton', () => {
  it('runs the tab\'s reset on click and says so', async () => {
    document.body.innerHTML = '<button id="cr-reset-defaults">Reset to defaults</button>';
    const onReset = vi.fn();
    wireResetButton('cr', onReset);
    const $btn = document.getElementById('cr-reset-defaults');
    $btn.click();
    await Promise.resolve(); await Promise.resolve();
    expect(onReset).toHaveBeenCalledTimes(1);
    expect($btn.textContent).toBe('Defaults restored');
  });

  it('does nothing when the tab has no button', () => {
    expect(() => wireResetButton('zz', () => {})).not.toThrow();
  });
});

describe('Local Data sidebars', () => {
  const html = readFileSync(path.resolve(__dirname, '../index.html'), 'utf8');
  const PREFIXES = ['cr', 'cvi', 'dr', 'yr', 'rc', 'rx', 'ac', 'jr', 'alt', 'bk', 'nm', 'fc', 'hp', 'po', 'zn', 'nb'];

  it('each carry one Reset to defaults button, directly under the Data folder section', () => {
    for (const p of PREFIXES) {
      const at = html.indexOf(`id="${p}-reset-defaults"`);
      expect(at, p).toBeGreaterThan(-1);
      expect(html.indexOf(`id="${p}-reset-defaults"`, at + 1), p).toBe(-1);
      // after this tab's folder section, before any other tab's
      const folder = html.indexOf(`id="${p}-folder-toggle"`);
      expect(folder, p).toBeGreaterThan(-1);
      expect(at, p).toBeGreaterThan(folder);
      expect(html.slice(folder, at).includes('<aside'), p).toBe(false);
    }
    expect((html.match(/data-role="reset-defaults"/g) || []).length).toBe(PREFIXES.length);
  });
});
