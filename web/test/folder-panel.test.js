import { describe, it, expect, beforeEach } from 'vitest';
import { createFolderPanel } from '../src/folder-panel.js';

// The sidebar markup every Local Data tab carries (index.html), prefix "t".
function markup() {
  document.body.innerHTML = `
    <button id="t-folder-toggle" hidden>Hide</button>
    <p id="t-folder-status"></p><p id="t-folder-error" hidden></p>
    <div id="t-folder-body">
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
    getManifest: async () => (st.held ? { summary: 'Edition 1' } : null),
    disconnect: async () => { st.handle = null; st.held = null; },
  };
  return st;
}

const $ = (id) => document.getElementById(id);
const panelFor = (st) => createFolderPanel({
  prefix: 't', store: st.api, what: 'test data', folder: 'Test',
  describe: (m) => m.summary, reload: async () => !!st.held,
});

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
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(panel.isLoaded()).toBe(true);
    expect($('t-pick-folder').hidden).toBe(true);
    expect($('t-rescan').hidden).toBe(false);
    expect($('t-clear').hidden).toBe(false);

    $('t-clear').click();
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect($('t-pick-folder').hidden).toBe(false);
    expect($('t-rescan').hidden).toBe(true);
  });

  it('says when it checked and reads a newer file on the next check', async () => {
    const st = fakeStore();
    st.handle = { name: 'X' };
    const panel = panelFor(st);
    await panel.refresh();
    await panel.autoRefresh();                       // nothing held: reads it
    expect(st.imports).toBe(1);

    await panel.autoRefresh();                       // unchanged
    expect(st.imports).toBe(1);
    expect($('t-folder-status').textContent).toMatch(/Checked the folder for new data at .+: none\./);

    st.fileMtime = 2;                                // a republish
    await panel.autoRefresh();
    expect(st.imports).toBe(2);
    expect($('t-folder-status').textContent).toMatch(/New data read from the folder at /);
  });

  it('offers a click when Chrome needs one before it can check', async () => {
    const st = fakeStore({ perm: 'prompt' });
    st.handle = { name: 'X' };
    st.held = { mtime: 1 };
    const panel = panelFor(st);
    await panel.refresh();
    await panel.autoRefresh();
    await panel.autoRefresh();                       // no second link
    const links = $('t-folder-status').querySelectorAll('[data-role="check-folder"]');
    expect(links.length).toBe(1);
    expect(links[0].textContent).toBe('Check the folder for new data');
  });
});
