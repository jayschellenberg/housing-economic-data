import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { SOURCES, availableSources } from '../src/market-data.js';

const html = readFileSync('index.html', 'utf8');
const nav = html.match(/<nav id="nav-local"[\s\S]*?<\/nav>/)[0];

let mod;
beforeEach(async () => {
  document.body.innerHTML = `${nav}<p id="md-more-tabs" hidden></p>`;
  vi.resetModules();
  mod = await import('../src/local-tabs.js');
});
const shown = () => [...document.querySelectorAll('#nav-local [data-tab]')]
  .filter((b) => !b.hidden).map((b) => b.dataset.tab);
const menusShown = () => [...document.querySelectorAll('.cmhc-menu')].filter((m) => !m.hidden).length;

describe('TAB_SOURCES', () => {
  it('covers every tab on the bar but the two that need no folder', () => {
    const free = shown().filter((t) => !mod.TAB_SOURCES[t]);
    expect(free).toEqual(['folders', 'discount']);
    expect(Object.keys(mod.TAB_SOURCES).every((t) => shown().includes(t))).toBe(true);
  });
  it('names only real sources', () => {
    const ids = new Set(SOURCES.map((s) => s.id));
    for (const list of Object.values(mod.TAB_SOURCES)) for (const id of list) expect(ids.has(id), id).toBe(true);
  });
});

describe('paintLocalTabs', () => {
  it('shows every tab until told otherwise', () => {
    const all = shown().length;
    mod.paintLocalTabs();
    expect(shown().length).toBe(all);
    expect(mod.localTabAvailable('zoning')).toBe(true);
    expect(mod.localLandingTab()).toBe('folders');
  });
  it('leaves Folders and Market Discount Rates with nothing linked, and hides empty menus', () => {
    mod.paintLocalTabs([]);
    expect(shown()).toEqual(['folders', 'discount']);
    expect(menusShown()).toBe(0);
    expect(document.getElementById('md-more-tabs').hidden).toBe(false);
    expect(mod.localLandingTab()).toBe('folders');
  });
  it('shows what a source feeds, and its menu', () => {
    mod.paintLocalTabs(['yardi', 'crea']);
    expect(shown()).toEqual(['folders', 'discount', 'yardi', 'rentcompare', 'hpi']);
    expect(menusShown()).toBe(1);
    expect(mod.localLandingTab()).toBe('yardi');
    mod.paintLocalTabs(SOURCES.map((s) => s.id));
    expect(menusShown()).toBe(2);
    expect(document.getElementById('md-more-tabs').hidden).toBe(true);
    expect(mod.localLandingTab()).toBe('caprates');
  });
  it('keeps the open tab until the viewer leaves it', () => {
    const btn = document.getElementById('tab-btn-johnson');
    btn.setAttribute('aria-current', 'page');
    mod.paintLocalTabs([]);
    expect(shown()).toContain('johnson');
    expect(menusShown()).toBe(1);
    btn.removeAttribute('aria-current');
    mod.paintLocalTabs();
    expect(shown()).not.toContain('johnson');
    expect(menusShown()).toBe(0);
  });
});

describe('availableSources', () => {
  const src = (id, { saved = null, data = false, fail = false } = {}) => ({
    id, folder: `Folder-${id}`,
    load: async () => { if (fail) throw new Error('x'); return { getSavedDirectory: async () => saved }; },
    hasData: async () => data,
  });
  it('lists tabs with a folder or data, and any it cannot check', async () => {
    expect(await availableSources([src('none'), src('folder', { saved: {} }), src('data', { data: true }),
      src('broken', { fail: true })])).toEqual(['folder', 'data', 'broken']);
  });
});
