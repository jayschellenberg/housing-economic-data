/*
 * folder-panel.js — the "Data folder" sidebar section every Local Data tab
 * shares, so each one reacts the same way. Modelled on the Commercial
 * dashboard's Data panel (Jason, 2026-12-02):
 *
 *   Header            "Data folder ▾" folds the section. It starts open while
 *                     no folder is connected (so Choose folder is in view) and
 *                     folded once one is, on every visit; a click on it wins
 *                     for the rest of the visit.
 *   Summary line      always shown: "Not connected", or the tab's one-line
 *                     headline ("12 quarters · Q1 2023 – Q4 2025"), plus an
 *                     "Updated" flag when new data was read on this visit.
 *   Facts             open: a Label / value list (the tab's facts plus when
 *                     the folder was read), then the status line and buttons.
 *   Choose folder     pick AppMarketData, a tier folder or the tab's own
 *                     subfolder (the store steps down to it); read it now.
 *                     Shown only while no folder is connected: to switch
 *                     folders, Disconnect first.
 *   Linked            when the tab reads the folder the Data folders section
 *                     linked (market-data-links.js), the panel says so and
 *                     hides Choose folder and Disconnect: links are managed in
 *                     one place. "Use a different folder…" still lets the
 *                     viewer pick one for this tab alone, and a tab on a
 *                     folder of its own offers "Use the linked folder" back.
 *   Reload folder     re-read the saved folder (asks Chrome once if needed).
 *   Disconnect        forget the data and the folder on this tab. It sticks:
 *                     the AppMarketData strip does not refill a tab the viewer
 *                     disconnected until a folder is chosen again.
 *
 * New data: the saved folder is checked whenever the tab is opened and when
 * the viewer comes back to the window (at most once every 30 s). A newer file
 * is read straight away (Jason: keep auto-reading, flag it) and the summary
 * line shows "Updated <time>" until the section is opened. When Chrome wants
 * a click before it will show the folder again this visit, the summary line
 * offers "Check for new data".
 *
 * Browsers without the folder picker get the file input instead.
 *
 * Markup (index.html), with <p> the tab's id prefix:
 *   #<p>-folder-toggle  #<p>-folder-summary  #<p>-folder-error  #<p>-folder-body
 *   #<p>-folder-facts  #<p>-folder-status
 *   #<p>-pick-folder  #<p>-pick-fallback  #<p>-rescan  #<p>-clear
 */

import { announceSources } from './market-data-channel.js';
import { linkState } from './market-data-links.js';

/** '2026-12-02T14:05:00Z' → 'Dec 2, 2026, 2:05 p.m.' (local time). */
export function readLabel(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('en-CA', { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** 10024 → '10,024'; '' when not a number. */
export function count(v) {
  const n = Number(v);
  return v != null && v !== '' && Number.isFinite(n) ? n.toLocaleString('en-CA') : '';
}

/** 'Q1 2023', 'Q4 2025' → 'Q1 2023 – Q4 2025'; '' unless both ends are known. */
export function span(first, last) {
  return first && last ? (first === last ? String(first) : `${first} – ${last}`) : '';
}

/** '2026-12-02T14:05:00Z' → 'Dec 2, 2026'. */
export function dayLabel(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return d.toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' });
}

/** The formatters the tabs' headline / facts use, under one import name. */
export const panelFmt = { count, span, when: readLabel, day: dayLabel };

/**
 * @param {Object} o
 * @param {string} o.prefix        id prefix ('cr', 'bk', …)
 * @param {Object} o.store         the tab's store module: fsAccessSupported, pickDirectory,
 *                                 getSavedDirectory, directoryPermission, importFromDirectory,
 *                                 importFromFileList, checkForUpdates, getManifest, disconnect
 * @param {string} o.what          'cap-rate data', 'Brokerage Reports data', …
 * @param {string} o.folder        the tab's AppMarketData subfolder ('CapRates')
 * @param {(manifest: Object) => string} o.headline  the collapsed one-line summary
 * @param {(manifest: Object) => Array<[string, string]>} o.facts  label / value rows;
 *                                 "Read" (when the folder was read) is added after them
 * @param {(manifest: Object) => string} [o.note]  a sentence under the facts, when one is due
 * @param {() => Promise<boolean>} o.reload  re-read the store and redraw; resolves true when data is held
 * @param {(err: Error) => void} [o.onError]
 * @param {boolean} [o.rereadEachVisit] the store's checkForUpdates always says changed;
 *                                 word the status as a plain re-read and raise no flag
 * @param {string[]} [o.announce]  sources to announce after this tab reads or
 *                                 disconnects the folder, so other tabs on the
 *                                 same store redraw (Newmark ↔ Brokerage Reports, …)
 */
export function createFolderPanel(o) {
  const $ = (s) => document.getElementById(`${o.prefix}-${s}`);
  const el = {
    toggle: $('folder-toggle'), summary: $('folder-summary'), error: $('folder-error'), body: $('folder-body'),
    facts: $('folder-facts'), status: $('folder-status'),
    pick: $('pick-folder'), fallback: $('pick-fallback'), rescan: $('rescan'), clear: $('clear'),
  };
  let loaded = false;
  let hasFolder = false;   // a folder handle is saved (Reload can work)
  let manifest = null;
  let reading = false;
  let checkNote = '';      // the last new-data check, e.g. "Checked … at 2:14 p.m.: none."
  let flag = '';           // "Updated 2:14 p.m." — new data read on this visit, until opened
  let checkBtn = null;     // "Check for new data", when Chrome wants a click first
  let lastCheck = 0;
  let userOpen = null;     // the viewer's own open/closed choice this visit, once they make one
  let link = { linked: false }; // how the tab's folder relates to the Data folders links
  const clock = () => new Date().toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' });

  const showError = (msg) => {
    if (!el.error) return;
    el.error.textContent = msg || '';
    el.error.hidden = !msg;
  };
  const noDataText = () => (link.link
    ? `No ${o.what} is held yet. ${link.tier} is linked on the Folders tab (first Local Data tab): `
      + 'use the linked folder, or allow access there.'
    : `No ${o.what} is published with this site. Link the firm's AppMarketData folders once on the Folders tab `
      + `(the first Local Data tab), or choose the ${o.folder} folder for this tab alone. `
      + 'The data stays in this browser — it is not uploaded.');
  const linkedText = () => `Linked through ${link.tier} (Folders tab, first in Local Data).`;

  // Extra buttons, beside Reload / Disconnect: pick a folder for this tab
  // alone while it is linked, or go back to the linked folder.
  const extraButton = (text, role) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.role = role;
    b.className = 'text-xs underline text-neutral-600';
    b.textContent = text;
    b.hidden = true;
    (el.clear || el.rescan)?.after(b);
    return b;
  };
  const otherBtn = o.store.fsAccessSupported() && (el.clear || el.rescan) ? extraButton('Use a different folder…', 'other-folder') : null;
  const relinkBtn = o.store.fsAccessSupported() && o.store.saveDirectory && (el.clear || el.rescan)
    ? extraButton('Use the linked folder', 'relink-folder') : null;

  const isOpen = () => (userOpen ?? !loaded);

  function renderSummary() {
    if (!el.summary) return;
    el.summary.textContent = '';
    const text = reading ? 'Reading folder…'
      : loaded && manifest ? String(o.headline(manifest)) : 'Not connected';
    el.summary.append(text);
    if (flag && !reading) {
      const b = document.createElement('span');
      b.className = 'cmhc-folder-flag';
      b.textContent = flag;
      el.summary.append(' ', b);
    }
    if (checkBtn && !reading) el.summary.append(' ', checkBtn);
  }

  function renderFacts() {
    if (!el.facts) return;
    el.facts.textContent = '';
    if (!loaded || !manifest) { el.facts.hidden = true; return; }
    const rows = [...(o.facts(manifest) || [])].filter(([, v]) => v != null && v !== '');
    if (manifest.imported_at) rows.push(['Read', readLabel(manifest.imported_at)]);
    for (const [k, v] of rows) {
      const dt = document.createElement('dt'); dt.textContent = k;
      const dd = document.createElement('dd'); dd.textContent = String(v);
      el.facts.append(dt, dd);
    }
    el.facts.hidden = rows.length === 0;
  }

  function renderStatus() {
    if (!el.status) return;
    let text;
    if (!loaded) text = noDataText();
    else {
      // The manifest arrives a moment after the data, and a link change can redraw in between.
      const note = manifest ? o.note?.(manifest) : '';
      text = manifest?.no_handle
        ? ['Held in this browser only; choose the folder again to load an update.', note].filter(Boolean).join(' ')
        : [link.linked ? linkedText() : 'Held in this browser only.', note, checkNote].filter(Boolean).join(' ');
    }
    el.status.textContent = text;
  }

  function render() {
    const open = isOpen();
    if (o.store.fsAccessSupported()) {
      // Choose folder only while nothing is connected (and nothing is linked);
      // Reload only when a folder is saved.
      if (el.pick) el.pick.hidden = (loaded && hasFolder) || link.linked;
      if (el.rescan) el.rescan.hidden = !hasFolder;
    }
    // A linked tab is unlinked under Data folders, not here.
    if (el.clear) el.clear.hidden = !loaded || link.linked;
    if (otherBtn) otherBtn.hidden = !link.linked;
    if (relinkBtn) relinkBtn.hidden = link.linked || !link.link;
    if (el.body) el.body.hidden = !open;
    if (el.toggle) el.toggle.setAttribute('aria-expanded', String(open));
    renderSummary();
    renderFacts();
    renderStatus();
  }

  /** Re-read the store, redraw the tab, and bring the panel up to date. */
  async function readLink(saved) {
    link = o.store.fsAccessSupported() ? await linkState(o.folder, saved).catch(() => ({ linked: false })) : { linked: false };
  }

  async function refresh() {
    loaded = !!(await o.reload());
    const saved = o.store.fsAccessSupported() ? await o.store.getSavedDirectory().catch(() => null) : null;
    hasFolder = !!saved;
    await readLink(saved);
    manifest = loaded ? await o.store.getManifest() : null;
    if (!loaded) { checkNote = ''; flag = ''; }
    render();
    return loaded;
  }

  async function runImport(handle, { force = false, note = null, fresh = false } = {}) {
    reading = true;
    renderSummary();
    if (el.status) el.status.textContent = 'Reading folder…';
    try {
      await o.store.importFromDirectory(handle, { force });
    } finally {
      reading = false;
    }
    lastCheck = Date.now();
    checkNote = note ?? `Read from the folder at ${clock()}.`;
    if (fresh) flag = `Updated ${clock()}`;
    checkBtn = null;
    await refresh();
    announceSources(o.announce || []);
  }
  const fail = (err) => {
    reading = false;
    if (err?.name === 'AbortError') { render(); return; }
    showError(err?.message || String(err));
    o.onError?.(err);
    render();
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
        try {
          reading = true; renderSummary();
          await o.store.importFromFileList(el.fallback.files);
          reading = false;
          await refresh();
          announceSources(o.announce || []);
        } catch (err) { fail(err); await refresh(); }
        finally { el.fallback.value = ''; }
      });
    }
  }
  el.clear?.addEventListener('click', async () => {
    showError('');
    try { await o.store.disconnect(); } catch (err) { fail(err); }
    userOpen = null;      // back to the default: open, so Choose folder shows
    checkBtn = null;
    await refresh();
    announceSources(o.announce || []);
  });
  otherBtn?.addEventListener('click', async () => {
    showError('');
    try { await runImport(await o.store.pickDirectory(), { force: true }); } catch (err) { fail(err); }
  });
  relinkBtn?.addEventListener('click', async () => {
    showError('');
    try {
      const h = link.link;
      if (!h) return;
      if ((await o.store.directoryPermission(h, { request: true })) !== 'granted') {
        showError('Access to the linked folder was not granted.');
        return;
      }
      await o.store.saveDirectory(h);
      await runImport(h, { force: true });
    } catch (err) { fail(err); }
  });
  // The Data folders section linked or unlinked something.
  window.addEventListener('hed:links-changed', async () => {
    const saved = o.store.fsAccessSupported() ? await o.store.getSavedDirectory().catch(() => null) : null;
    hasFolder = !!saved;
    await readLink(saved);
    render();
  });
  el.toggle?.addEventListener('click', () => {
    userOpen = !isOpen();
    if (userOpen) flag = '';   // seen
    render();
  });

  /**
   * Check the saved folder for new data: read it when its file changed (or
   * nothing is held yet) and Chrome already allows it; when Chrome wants a
   * click first, offer one. Runs on opening the tab and on coming back to it.
   */
  async function autoRefresh() {
    if (!o.store.fsAccessSupported()) return;
    const handle = await o.store.getSavedDirectory();
    if (!handle) return;
    lastCheck = Date.now();
    const perm = await o.store.directoryPermission(handle);
    if (perm === 'granted') {
      try {
        const upd = await o.store.checkForUpdates(handle);
        const changed = Array.isArray(upd?.changed) ? upd.changed.length > 0 : upd?.changed === true;
        if (changed || !loaded) {
          // A tab that re-reads on every visit (Neighbourhood's edits) cannot tell new from same.
          const fresh = loaded && !o.rereadEachVisit;
          await runImport(handle, { note: fresh ? `New data read from the folder at ${clock()}.` : null, fresh });
        } else {
          checkNote = upd ? `Checked the folder for new data at ${clock()}: none.` : '';
          if (loaded) renderStatus();
        }
      } catch (err) { fail(err); }
      return;
    }
    if (perm === 'prompt' && !checkBtn) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.role = 'check-folder';
      btn.className = 'cmhc-folder-check';
      btn.textContent = loaded ? 'Check for new data' : 'Re-open the saved folder';
      btn.addEventListener('click', async () => {
        checkBtn = null;
        renderSummary();
        try {
          const h = await reopenSaved();
          if (!h) return;
          lastCheck = 0;
          await autoRefresh();
        } catch (err) { fail(err); }
      });
      checkBtn = btn;
      renderSummary();
    }
  }

  // Check again when this tab is opened or the window comes back into view.
  const onScreen = () => !!el.summary && el.summary.getClientRects().length > 0;
  const recheck = () => {
    if (!onScreen() || Date.now() - lastCheck < 30_000) return;
    autoRefresh().catch(fail);
  };
  window.addEventListener('hed:tab-activated', () => setTimeout(recheck, 0));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') recheck(); });
  window.addEventListener('focus', recheck);

  render();
  return {
    refresh, autoRefresh, showError,
    setStatus: (text) => { if (el.status) el.status.textContent = text; },
    isLoaded: () => loaded,
  };
}
