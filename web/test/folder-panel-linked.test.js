import { describe, it, expect, beforeEach, vi } from 'vitest';

// The Data folders links, stubbed: each test sets what linkState answers.
const linkStub = { state: { linked: false } };
vi.mock('../src/market-data-links.js', () => ({
  linkState: async () => linkStub.state,
}));

const { createFolderPanel } = await import('../src/folder-panel.js');

function markup() {
  document.body.innerHTML = `
    <button id="t-folder-toggle" aria-expanded="true">Data folder</button>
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

function fakeStore() {
  const st = { handle: { name: 'CapRates' }, held: { m: 1 }, saved: [] };
  st.api = {
    fsAccessSupported: () => true,
    pickDirectory: async () => { st.handle = { name: 'Mine' }; return st.handle; },
    getSavedDirectory: async () => st.handle,
    saveDirectory: async (h) => { st.handle = h; st.saved.push(h); },
    directoryPermission: async () => 'granted',
    importFromDirectory: async () => {},
    importFromFileList: async () => {},
    checkForUpdates: async () => ({ changed: false }),
    getManifest: async () => ({ imported_at: '2026-12-16T15:00:00Z' }),
    disconnect: async () => {},
  };
  return st;
}
const $ = (id) => document.getElementById(id);
const role = (r) => document.querySelector(`[data-role="${r}"]`);
const panelFor = (st) => createFolderPanel({
  prefix: 't', store: st.api, what: 'test data', folder: 'CapRates',
  headline: () => 'held', facts: () => [], reload: async () => !!st.held,
});
const tick = async () => { for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0)); };

describe('folder-panel, linked through Data folders', () => {
  beforeEach(markup);

  it('says where a linked tab reads from and hides Choose / Disconnect', async () => {
    linkStub.state = { linked: true, tier: 'AppMarketData-External' };
    const panel = panelFor(fakeStore());
    await panel.refresh();
    expect($('t-pick-folder').hidden).toBe(true);
    expect($('t-clear').hidden).toBe(true);
    expect($('t-rescan').hidden).toBe(false);
    expect(role('other-folder').hidden).toBe(false);
    expect(role('relink-folder').hidden).toBe(true);
    expect($('t-folder-status').textContent).toContain('Linked through AppMarketData-External');
  });

  it('redraws safely when a link changes before the manifest is held', async () => {
    linkStub.state = { linked: true, tier: 'AppMarketData-Internal' };
    const st = fakeStore();
    st.api.getManifest = async () => null;
    const panel = createFolderPanel({
      prefix: 't', store: st.api, what: 'test data', folder: 'CREAHPI',
      headline: () => 'held', facts: () => [], note: (m) => (m.stale ? 'old' : ''), reload: async () => true,
    });
    await panel.refresh();
    expect($('t-folder-status').textContent).toContain('Linked through AppMarketData-Internal');
    expect($('t-folder-error').hidden).toBe(true);
  });

  it('offers the linked folder back to a tab on a folder of its own', async () => {
    const link = { name: 'CapRates' };
    linkStub.state = { linked: false, link, tier: 'AppMarketData-External' };
    const st = fakeStore();
    st.handle = { name: 'Mine' };
    const panel = panelFor(st);
    await panel.refresh();
    expect($('t-clear').hidden).toBe(false);
    expect(role('other-folder').hidden).toBe(true);
    expect(role('relink-folder').hidden).toBe(false);

    linkStub.state = { linked: true, tier: 'AppMarketData-External' };
    role('relink-folder').click();
    await tick();
    expect(st.saved).toEqual([link]);
    expect($('t-clear').hidden).toBe(true);
  });

  it('behaves as before when nothing is linked', async () => {
    linkStub.state = { linked: false };
    const panel = panelFor(fakeStore());
    await panel.refresh();
    expect($('t-clear').hidden).toBe(false);
    expect(role('other-folder').hidden).toBe(true);
    expect(role('relink-folder').hidden).toBe(true);
  });
});
