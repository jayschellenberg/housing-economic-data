/*
 * folder-panel.js — the "Data folder" sidebar section every Local Data tab
 * shares, so each one reacts the same way (Jason, 2026-12-02):
 *
 *   Choose folder     pick AppMarketData, a tier folder or the tab's own
 *                     subfolder (the store steps down to it); read it now.
 *   Reload folder     re-read the saved folder (asks Chrome once if needed).
 *   Disconnect        forget the data and the folder on this tab. It sticks:
 *                     the AppMarketData strip does not refill a tab the viewer
 *                     disconnected until a folder is chosen again.
 *   Hide / Show       folds the buttons away once data is loaded (remembered).
 *
 * Status line wording is the same everywhere:
 *   no data    "No <what> is published with this site. Choose the firm's shared
 *               AppMarketData folder or its <Folder> subfolder. …"
 *   loaded     "<summary>. Held in this browser only; the folder is re-checked each visit."
 *   'prompt'   a "Check the saved folder for an update" / "Re-open the saved folder" link
 *   reading    "Reading folder…"
 *
 * Browsers without the folder picker get the file input instead.
 *
 * Markup (index.html), with <p> the tab's id prefix:
 *   #<p>-folder-toggle  #<p>-folder-status  #<p>-folder-error  #<p>-folder-body
 *   #<p>-pick-folder  #<p>-pick-fallback  #<p>-rescan  #<p>-clear
 */

import { getPref, setPref } from './prefs.js';
import { announceSources } from './market-data-channel.js';

/**
 * @param {Object} o
 * @param {string} o.prefix        id prefix ('cr', 'bk', …)
 * @param {Object} o.store         the tab's store module: fsAccessSupported, pickDirectory,
 *                                 getSavedDirectory, directoryPermission, importFromDirectory,
 *                                 importFromFileList, checkForUpdates, getManifest, disconnect
 * @param {string} o.what          'cap-rate data', 'Brokerage Reports data', …
 * @param {string} o.folder        the tab's AppMarketData subfolder ('CapRates')
 * @param {(manifest: Object) => string} o.describe  the loaded summary, no trailing full stop
 * @param {() => Promise<boolean>} o.reload  re-read the store and redraw; resolves true when data is held
 * @param {string} [o.prefKey]     where the Hide/Show choice is kept (default `folderPanel.<prefix>`)
 * @param {(err: Error) => void} [o.onError]
 * @param {string[]} [o.announce]  sources to announce after this tab reads or
 *                                 disconnects the folder, so other tabs on the
 *                                 same store redraw (Newmark ↔ Brokerage Reports, …)
 */
export function createFolderPanel(o) {
  const $ = (s) => document.getElementById(`${o.prefix}-${s}`);
  const el = {
    toggle: $('folder-toggle'), status: $('folder-status'), error: $('folder-error'), body: $('folder-body'),
    pick: $('pick-folder'), fallback: $('pick-fallback'), rescan: $('rescan'), clear: $('clear'),
  };
  const prefKey = o.prefKey || `folderPanel.${o.prefix}`;
  let loaded = false;

  const showError = (msg) => {
    if (!el.error) return;
    el.error.textContent = msg || '';
    el.error.hidden = !msg;
  };
  const setStatus = (text) => { if (el.status) el.status.textContent = text; };
  const noDataText = () => `No ${o.what} is published with this site. Choose the firm's shared AppMarketData folder `
    + `or its ${o.folder} subfolder. The data stays in this browser — it is not uploaded.`;
  const summaryText = (m) => {
    if (!m) return noDataText();
    // A summary ending in "p.m." must not gain a second full stop.
    return `${String(o.describe(m)).replace(/\.$/, '')}. ` + (m.no_handle
      ? 'Held in this browser only; choose the folder again to load an update.'
      : 'Held in this browser only; the folder is re-checked each visit.');
  };

  const collapsed = () => !!getPref(prefKey)?.collapsed;
  function renderBody() {
    const fold = loaded && collapsed();
    if (el.body) el.body.hidden = fold;
    if (el.toggle) {
      el.toggle.hidden = !loaded;
      el.toggle.textContent = fold ? 'Show' : 'Hide';
      el.toggle.setAttribute('aria-expanded', String(!fold));
    }
    if (el.clear) el.clear.hidden = !loaded;
  }

  /** Re-read the store, redraw the tab, and bring the status line up to date. */
  async function refresh() {
    loaded = !!(await o.reload());
    setStatus(loaded ? summaryText(await o.store.getManifest()) : noDataText());
    renderBody();
    return loaded;
  }

  async function runImport(handle, { force = false } = {}) {
    setStatus('Reading folder…');
    await o.store.importFromDirectory(handle, { force });
    await refresh();
    announceSources(o.announce || []);
  }
  const fail = (err) => {
    if (err?.name === 'AbortError') return;
    showError(err?.message || String(err));
    o.onError?.(err);
  };

  async function reopenSaved() {
    const handle = await o.store.getSavedDirectory();
    if (!handle) { showError(`No folder is saved yet — choose the ${o.folder} folder first.`); return null; }
    if ((await o.store.directoryPermission(handle, { request: true })) !== 'granted') {
      showError('Access to the saved folder was not granted.');
      return null;
    }
    return handle;
  }

  if (o.store.fsAccessSupported()) {
    if (el.pick) el.pick.hidden = false;
    if (el.fallback) el.fallback.hidden = true;
    el.pick?.addEventListener('click', async () => {
      showError('');
      try { await runImport(await o.store.pickDirectory(), { force: true }); } catch (err) { fail(err); }
    });
    el.rescan?.addEventListener('click', async () => {
      showError('');
      try { const h = await reopenSaved(); if (h) await runImport(h, { force: true }); } catch (err) { fail(err); }
    });
  } else {
    if (el.pick) el.pick.hidden = true;
    if (el.rescan) el.rescan.hidden = true;
    if (el.fallback) {
      el.fallback.hidden = false;
      el.fallback.addEventListener('change', async () => {
        showError('');
        try { setStatus('Reading folder…'); await o.store.importFromFileList(el.fallback.files); await refresh(); announceSources(o.announce || []); }
        catch (err) { fail(err); await refresh(); }
        finally { el.fallback.value = ''; }
      });
    }
  }
  el.clear?.addEventListener('click', async () => {
    showError('');
    try { await o.store.disconnect(); } catch (err) { fail(err); }
    await refresh();
    announceSources(o.announce || []);
  });
  el.toggle?.addEventListener('click', () => {
    setPref(prefKey, { ...(getPref(prefKey) || {}), collapsed: !collapsed() });
    renderBody();
  });

  /**
   * On opening the tab: re-read the saved folder when its file changed and
   * Chrome already allows it; when Chrome wants a click first, offer one.
   */
  async function autoRefresh() {
    if (!o.store.fsAccessSupported()) return;
    const handle = await o.store.getSavedDirectory();
    if (!handle) return;
    const perm = await o.store.directoryPermission(handle);
    if (perm === 'granted') {
      try {
        const upd = await o.store.checkForUpdates(handle);
        const changed = Array.isArray(upd?.changed) ? upd.changed.length > 0 : upd?.changed === true;
        if (changed || !loaded) await runImport(handle);
      } catch (err) { fail(err); }
      return;
    }
    if (perm === 'prompt' && el.status) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'text-xs underline text-accent-600 ml-1';
      btn.textContent = loaded ? 'Check the saved folder for an update' : 'Re-open the saved folder';
      btn.addEventListener('click', async () => {
        btn.remove();
        try { const h = await reopenSaved(); if (h) await runImport(h); } catch (err) { fail(err); }
      });
      el.status.appendChild(btn);
    }
  }

  renderBody();
  return { refresh, autoRefresh, showError, setStatus, isLoaded: () => loaded };
}
