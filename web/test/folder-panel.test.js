import { describe, it, expect, beforeEach } from 'vitest';
import { createFolderPanel, span, count } from '../src/folder-panel.js';

// The sidebar markup every Local Data tab carries (index.html), prefix "t".
function markup() {
  document.body.innerHTML = `
    <h2><button id="t-folder-toggle" aria-controls="t-folder-body" aria-expanded="true">Data folder</button></h2>
    <p id="t-folder-summary"></p>
    <p id="t-folder-error" hidden></p>
    <div id="t-folder-body">
      <dl id="t-folder-facts" hidden></dl>
      <p id="t-folder-status"></p>
      <button id="t-pick-folder">Choose folder</button>
      <input id="t-pick-fallback" type="file" hidden />
      <button id="t-rescan">Reload folder</button>
      <button id="t-clear" hidden>Disconnect</button>
    </div>`;
}

// A store with one data file whose "mtime" the test can bump.
function fakeStore({ perm = 'granted' } = {}) {
  const st = { handle: null, held: null, fileMtime: 1, perm, imports: 0 };
  st.api = {
    fsAccessSupported: () => true,
    pickDirectory: async () => { st.handle = { name: 'X' }; return st.handle; },
    getSavedDirectory: async () => st.handle,
    directoryPermission: async (_h, { request } = {}) => (request ? 'granted' : st.perm),
    importFromDirectory: async () => { st.imports++; st.held = { mtime: st.fileMtime }; },
    importFromFileList: async () => {},
    checkForUpdates: async () => ({ changed: st.held?.mtime !== st.fileMtime }),
    getManifest: async () => (st.held
      ? { editions: 3, first: 'Q1 2025', last: 'Q3 2025', imported_at: '2026-12-02T20:05:00Z' } : null),
    disconnect: async () => { st.handle = null; st.held = null; },
  };
  return st;
}

const $ = (id) => document.getElementById(id);
const panelFor = (st) => createFolderPanel({
  prefix: 't', store: st.api, what: 'test data', folder: 'Test',
  headline: (m) => `${m.editions} editions · ${span(m.first, m.last)}`,
  facts: (m) => [['Editions', count(m.editions)], ['Covers', span(m.first, m.last)], ['Empty', '']],
  reload: async () => !!st.held,
});
const tick = async () => { for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0)); };

describe('folder-panel', () => {
  beforeEach(markup);

  it('shows Choose folder only while no folder is connected', async () => {
    const st = fakeStore();
    const panel = panelFor(st);
    await panel.refresh();
    expect($('t-pick-folder').hidden).toBe(false);
    expect($('t-rescan').hidden).toBe(true);
    expect($('t-clear').hidden).toBe(true);

    $('t-pick-folder').click();
    await tick();
    expect(panel.isLoaded()).toBe(true);
    expect($('t-pick-folder').hidden).toBe(true);
    expect($('t-rescan').hidden).toBe(false);
    expect($('t-clear').hidden).toBe(false);

    $('t-clear').click();
    await tick();
    expect($('t-pick-folder').hidden).toBe(false);
    expect($('t-rescan').hidden).toBe(true);
  });

  it('is open while not connected and folded once data is held', async () => {
    const st = fakeStore();
    const panel = panelFor(st);
    await panel.refresh();
    expect($('t-folder-body').hidden).toBe(false);
    expect($('t-folder-summary').textContent).toBe('Not connected');

    st.handle = { name: 'X' };
    st.held = { mtime: 1 };
    await panel.refresh();
    expect($('t-folder-body').hidden).toBe(true);
    expect($('t-folder-toggle').getAttribute('aria-expanded')).toBe('false');
    expect($('t-folder-summary').textContent).toBe('3 editions · Q1 2025 – Q3 2025');

    $('t-folder-toggle').click();                     // the viewer's choice wins
    expect($('t-folder-body').hidden).toBe(false);
    await panel.refresh();
    expect($('t-folder-body').hidden).toBe(false);
  });

  it('lists the facts plus when the folder was read, skipping empty ones', async () => {
    const st = fakeStore();
    st.handle = { name: 'X' };
    st.held = { mtime: 1 };
    const panel = panelFor(st);
    await panel.refresh();
    const terms = [...$('t-folder-facts').querySelectorAll('dt')].map((d) => d.textContent);
    expect(terms).toEqual(['Editions', 'Covers', 'Read']);
    expect($('t-folder-facts').hidden).toBe(false);
  });

  it('says when it checked, reads a newer file, and flags it until opened', async () => {
    const st = fakeStore();
    st.handle = { name: 'X' };
    const panel = panelFor(st);
    await panel.refresh();
    await panel.autoRefresh();                       // nothing held: reads it
    expect(st.imports).toBe(1);
    expect($('t-folder-summary').querySelector('.cmhc-folder-flag')).toBe(null);

    await panel.autoRefresh();                       // unchanged
    expect(st.imports).toBe(1);
    expect($('t-folder-status').textContent).toMatch(/Checked the folder for new data at .+: none\./);

    st.fileMtime = 2;                                // a republish
    await panel.autoRefresh();
    expect(st.imports).toBe(2);
    expect($('t-folder-status').textContent).toMatch(/New data read from the folder at /);
    expect($('t-folder-summary').querySelector('.cmhc-folder-flag')?.textContent).toMatch(/^Updated /);

    $('t-folder-toggle').click();                    // opening it counts as seen
    expect($('t-folder-summary').querySelector('.cmhc-folder-flag')).toBe(null);
  });

  it('offers a click on the summary line when Chrome needs one before it can check', async () => {
    const st = fakeStore({ perm: 'prompt' });
    st.handle = { name: 'X' };
    st.held = { mtime: 1 };
    const panel = panelFor(st);
    await panel.refresh();
    await panel.autoRefresh();
    await panel.autoRefresh();                       // no second link
    const links = $('t-folder-summary').querySelectorAll('[data-role="check-folder"]');
    expect(links.length).toBe(1);
    expect(links[0].textContent).toBe('Check for new data');
  });
});
