/*
 * market-data-bar.js — the "Data folders" section on Local Data's Folders tab
 * (first tab of the Local Data bar): one box per permission tier (External, Internal, Limited), each linked
 * once, or the whole AppMarketData folder linked at a stroke. The links (and
 * one "Allow" on later visits) fill every Local Data tab the viewer has
 * access to; see market-data.js for the rules.
 *
 * The other Local Data tabs show only a one-line notice (#md-notice), and only
 * while Chrome needs an Allow click (or blocked a folder).
 *
 * Chrome / Edge only: without the File System Access API a browser cannot keep
 * a folder between visits, so the Folders tab says so and each tab's own
 * folder input carries on as before.
 */

import {
  fsAccessSupported, storeAvailable, connectFolder, forgetFolders, unlinkTier,
  syncSources, sourceIsStale, availableSources, SOURCES, TIERS,
} from './market-data.js';
import { tierOfFolder } from './market-data-links.js';
import { TAB_SOURCES, localTabAvailable, paintLocalTabs } from './local-tabs.js';

// The tab buttons each source feeds. Cap Rates vs Interest reads the Cap
// Rates store; Rent Comparison only re-reads the Yardi / Rentals.ca stores, so
// it is not flagged.
const SOURCE_TABS = { crea: ['hpi'], caprates: ['caprates', 'capvsint'], brokerage: ['brokerage', 'newmark'] };
const tabsOf = (id) => SOURCE_TABS[id] || [id];
const DASHBOARDS = new Set(['rental', 'commercial']);

const STATUS_TEXT = {
  'loaded': 'connected',
  'own-folder': 'connected (uses the folder chosen on that tab)',
  'not-shared': 'not found — not shared with you',
  'locked': 'waiting for Allow',
  'error': 'could not be read',
  'disconnected': 'disconnected on that tab (choose a folder there to reconnect)',
};

/** True when any folder is linked, or any tab has a folder of its own. */
export function hasLocalData(slots, sources) {
  return Object.values(slots || {}).some(Boolean)
    || (sources || []).some((s) => s.status === 'loaded' || s.status === 'own-folder');
}

/**
 * Someone followed a link to a tab that is not shown yet: say, on the Folders
 * tab, which folder brings it up. Goes once that tab is available.
 */
let wantedTab = null;
export function explainMissingTab(tab) { wantedTab = tab; paintWanted(); }
function paintWanted() {
  const $note = document.getElementById('md-tab-note');
  if (!$note) return;
  if (wantedTab && localTabAvailable(wantedTab)) wantedTab = null;
  $note.hidden = !wantedTab;
  if (!wantedTab) return;
  const name = document.getElementById(`tab-btn-${wantedTab}`)?.textContent.trim() || wantedTab;
  const { folder } = SOURCES.find((s) => s.id === TAB_SOURCES[wantedTab][0]);
  $note.textContent = `${name} appears once its folder is linked. Link ${tierOfFolder(folder).name} below, `
    + `or just its ${folder} folder.`;
}

async function paintTabs() {
  paintLocalTabs(await availableSources());
  paintWanted();
}

// Fold the "New here?" note away once there is data. Only on a change, so a
// refresh never undoes the viewer's own click on it.
let aboutOpen = true;
function paintAbout(open) {
  if (open === aboutOpen) return;
  aboutOpen = open;
  document.getElementById('md-about')?.toggleAttribute('open', open);
}

let ui = null;
let busy = false;
const stale = new Set();   // source ids whose folder holds a newer file

/** Resolves once the tab bar shows only the tabs with something to read. */
export async function initMarketDataBar() {
  const $bar = document.getElementById('market-data-bar');
  if (!$bar) return;
  if (!fsAccessSupported() || !storeAvailable()) {
    $bar.textContent = 'This browser cannot keep linked folders between visits. Use Chrome or Edge to link '
      + 'the AppMarketData folders once; meanwhile each Local Data tab can still read a folder you choose on it.';
    return;
  }
  ui = {
    $bar,
    $status: document.getElementById('md-status'),
    $error: document.getElementById('md-error'),
    $connect: document.getElementById('md-connect'),
    $allow: document.getElementById('md-allow'),
    $forget: document.getElementById('md-forget'),
    $list: document.getElementById('md-list'),
    $slots: document.getElementById('md-slots'),
    $notice: document.getElementById('md-notice'),
    $noticeText: document.getElementById('md-notice-text'),
    $noticeAllow: document.getElementById('md-notice-allow'),
  };
  ui.$noticeAllow?.addEventListener('click', () => run(() => syncSources({ request: true })));
  document.getElementById('md-notice-open')?.addEventListener('click',
    () => document.getElementById('tab-btn-folders')?.click());
  ui.$connect.addEventListener('click', () => link());
  ui.$allow.addEventListener('click', () => run(() => syncSources({ request: true })));
  ui.$forget.addEventListener('click', async () => {
    const ok = window.confirm('Unlink every data folder in this browser? '
      + 'Each Local Data tab keeps the data it already loaded, and nothing on disk changes.');
    if (!ok) return;
    await forgetFolders();
    await refresh();
  });
  const painted = paintTabs().catch((err) => console.error('[local tabs]', err));
  refresh().catch((err) => console.error('[market-data bar]', err));

  // A flagged tab re-reads its folder when opened (the dashboards on Reload).
  // Watch its folder for a while after it is opened and clear the flag once
  // the tab holds the newer file; also look again whenever the page regains
  // focus, in case something was republished while it sat in the background.
  // main.js marks the open tab with aria-current (it switches tabs through
  // replaceState, so there is no hashchange to listen for).
  const $nav = document.getElementById('nav-local');
  if ($nav) {
    new MutationObserver(() => { const t = activeLocalTab(); if (t) watchTab(t); paintNotice(); paintLocalTabs(); })
      .observe($nav, { subtree: true, attributeFilter: ['aria-current'] });
  }
  window.addEventListener('focus', () => { if (!busy) refresh().catch(() => {}); });
  await painted;
}

const activeLocalTab = () => document.querySelector('#nav-local [data-tab][aria-current="page"]')?.dataset.tab || null;

const watching = new Map();   // source id -> interval
function watchTab(tab) {
  for (const id of stale) {
    if (!tabsOf(id).includes(tab) || watching.has(id)) continue;
    let tries = 0;
    // Dashboards wait for a Reload click, so watch them longer.
    const max = DASHBOARDS.has(id) ? 300 : 30;
    const timer = setInterval(async () => {
      tries += 1;
      if (!(await sourceIsStale(id))) markFresh(id);
      if (!stale.has(id) || tries >= max) { clearInterval(timer); watching.delete(id); }
    }, 2000);
    watching.set(id, timer);
  }
}

/** Dot the tab buttons (and their menus, and the Local Data link) of stale sources. */
function paintFlags() {
  const tip = "A newer file is in this tab's folder. Open the tab to load it.";
  const flagged = new Set([...stale].flatMap(tabsOf));
  for (const btn of document.querySelectorAll('#nav-local [data-tab]')) {
    const on = flagged.has(btn.dataset.tab);
    btn.classList.toggle('md-stale', on);
    if (on) btn.title = DASHBOARDS.has(btn.dataset.tab)
      ? "A newer file is in this dashboard's folder. Open it and click Reload folder." : tip;
    else if (btn.title?.startsWith('A newer file')) btn.removeAttribute('title');
  }
  for (const menu of document.querySelectorAll('#nav-local .cmhc-menu')) {
    const on = Boolean(menu.querySelector('[data-tab].md-stale'));
    menu.querySelector('.cmhc-menu-trigger')?.classList.toggle('md-stale', on);
  }
  const $link = document.getElementById('group-link-local');
  if ($link) {
    $link.classList.toggle('md-stale', stale.size > 0);
    $link.dataset.staleCount = String(stale.size);
  }
}

/** Pick a folder for a tier box (or the whole AppMarketData) and fill the tabs. */
function link(tier = null) {
  return run(async () => {
    const covers = await connectFolder();
    const res = await syncSources({ reconnect: true });
    if (tier && !covers.includes(tier.id)) {
      const got = TIERS.filter((t) => covers.includes(t.id)).map((t) => t.label).join(' and ');
      res.note = `That folder holds ${got}, not ${tier.label}; it is linked there instead.`;
    }
    return res;
  });
}

async function unlink(tier) {
  const others = TIERS.filter((t) => t.id !== tier.id && lastResult?.slots?.[t.id]
    && lastResult.slots[t.id] === lastResult.slots[tier.id]).map((t) => t.label);
  const also = others.length ? ` The same folder also covers ${others.join(' and ')}, so that is unlinked too.` : '';
  if (!window.confirm(`Unlink ${tier.name} in this browser?${also} `
    + 'Tabs keep the data they already loaded, and nothing on disk changes.')) return;
  await run(async () => { await unlinkTier(tier.id); return syncSources(); });
}

async function run(job) {
  if (busy) return;
  busy = true;
  showError('');
  setStatus('Reading your folders…');
  try {
    const result = await job();
    await render(result);
  } catch (err) {
    if (err?.name !== 'AbortError') showError(err?.message || String(err));
    await refresh();
  } finally { busy = false; }
}

/** Show the state without asking Chrome for anything. */
async function refresh() {
  // syncSources reads only folders already open this visit, so it is safe
  // without a click; it also checks folders picked on the tabs themselves.
  return render(await syncSources());
}

let lastResult = null;

/** The one-line notice on the other Local Data tabs: only when a click is needed. */
function paintNotice() {
  if (!ui?.$notice) return;
  const perm = lastResult?.permission;
  const need = (perm === 'prompt' || perm === 'denied') && activeLocalTab() !== 'folders';
  ui.$notice.hidden = !need;
  if (!need) return;
  ui.$noticeAllow.hidden = perm !== 'prompt';
  ui.$noticeText.textContent = perm === 'prompt'
    ? 'Your linked data folders are remembered. Chrome needs one click to open them for this visit.'
    : 'Chrome blocked access to a linked data folder. Unlink it and link it again on the Folders tab.';
}

function markFresh(id) {
  stale.delete(id);
  if (!lastResult) { paintFlags(); return; }
  for (const s of lastResult.sources) if (s.id === id) s.stale = false;
  render(lastResult).catch(() => {});
}

function setStatus(text) { ui.$status.textContent = text; }
function showError(msg) {
  ui.$error.textContent = msg || '';
  ui.$error.hidden = !msg;
}
function show(el, on) { el.hidden = !on; }

function sourceText(s) {
  if (stale.has(s.id)) {
    return DASHBOARDS.has(s.id)
      ? 'newer file in its folder — open it and click Reload folder'
      : 'newer file in its folder — open the tab to load it';
  }
  let text = STATUS_TEXT[s.status] || s.status;
  if (s.status === 'loaded' && s.imported) text += ' (newer file loaded)';
  if (s.status === 'own-folder' && s.unchecked) text += '; not checked for updates until you re-open it on the tab';
  return text;
}

function renderList(sources) {
  ui.$list.textContent = '';
  for (const s of sources) {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'font-medium';
    name.textContent = s.label;
    li.append(name, ` — ${sourceText(s)}`);
    if (s.message) li.append(`: ${s.message}`);
    if (stale.has(s.id)) li.className = 'text-amber-700';
    else if (s.status === 'not-shared' || s.status === 'error') li.className = 'text-neutral-500';
    ui.$list.appendChild(li);
  }
}

/** The tab names a tier feeds, from the source list ('Cap Rates, FCC Farmland, …'). */
function tierTabs(tier, sources) {
  const names = sources.filter((s) => s.tier === tier.id).map((s) => s.label.replace(/ \(.*\)$/, ''));
  return [...new Set(names)];
}

function renderSlots(slots, sources, permission) {
  ui.$slots.textContent = '';
  for (const tier of TIERS) {
    const via = slots[tier.id];
    const mine = sources.filter((s) => s.tier === tier.id);
    const loaded = mine.filter((s) => s.status === 'loaded' || s.status === 'own-folder').length;
    const box = document.createElement('div');
    box.className = `md-slot rounded border px-3 py-2 ${via ? 'border-emerald-300 bg-emerald-50' : 'border-neutral-300'}`;
    box.dataset.tier = tier.id;

    const head = document.createElement('div');
    head.className = 'flex items-baseline justify-between gap-2';
    const title = document.createElement('span');
    title.className = 'font-medium';
    title.textContent = tier.label;
    const state = document.createElement('span');
    state.className = `md-slot-state text-xs ${via ? 'text-emerald-800' : 'text-neutral-500'}`;
    state.textContent = !via ? 'Not linked'
      : permission === 'prompt' ? 'Linked · needs Allow'
        : mine.length ? `Linked · ${loaded} of ${mine.length} loaded` : 'Linked';
    head.append(title, state);

    const folder = document.createElement('p');
    folder.className = 'text-xs text-neutral-600';
    const code = document.createElement('code');
    code.textContent = tier.name;
    folder.append(code);
    if (via && via !== tier.name) folder.append(` · through ${via}`);

    const tabs = document.createElement('p');
    tabs.className = 'text-xs text-neutral-500 mt-0.5';
    const names = tierTabs(tier, sources);
    tabs.textContent = names.length ? names.join(', ') : 'Sales data; no tab on this site reads it yet.';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = via ? 'mt-1 text-xs underline text-neutral-600'
      : 'mt-1 text-xs bg-accent-500 hover:bg-accent-600 text-white rounded px-2 py-0.5';
    btn.textContent = via ? 'Unlink' : `Link ${tier.label} folder`;
    btn.addEventListener('click', () => (via ? unlink(tier) : link(tier)));

    box.append(head, folder, tabs, btn);
    ui.$slots.append(box);
  }
}

async function render(result) {
  const { permission, sources } = result;
  lastResult = result;
  await paintTabs();
  stale.clear();
  for (const s of sources) if (s.stale) stale.add(s.id);
  paintFlags();
  const active = activeLocalTab();
  if (active) watchTab(active);
  const slots = result.slots || {};
  const linked = TIERS.filter((t) => slots[t.id]).length;
  show(ui.$allow, permission === 'prompt');
  show(ui.$connect, linked < TIERS.length);
  show(ui.$forget, permission !== 'none');

  paintAbout(!hasLocalData(slots, sources));
  renderSlots(slots, sources, permission);
  renderList(sources);
  paintNotice();

  if (permission === 'none') {
    setStatus('Link each folder once and every Local Data tab loads from it.');
  } else if (permission === 'prompt') {
    setStatus('Your linked folders are remembered. Chrome needs one click to open them for this visit.');
  } else if (permission === 'denied') {
    setStatus('Chrome blocked access to a linked folder. Unlink it and link it again.');
  } else {
    const ok = sources.filter((s) => s.status === 'loaded' || s.status === 'own-folder').length;
    setStatus(`${linked} of ${TIERS.length} linked · ${ok} of ${sources.length} Local Data sources loaded.`);
  }
  if (result.note) setStatus(`${ui.$status.textContent} ${result.note}`);
  if (stale.size) {
    const names = sources.filter((s) => stale.has(s.id)).map((s) => s.label).join(', ');
    setStatus(`${ui.$status.textContent} Newer file waiting: ${names}.`);
  }
}
