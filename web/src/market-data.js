/*
 * market-data.js — connect every Local Data tab from one folder pick.
 *
 * Each Local Data tab keeps its own IndexedDB store and its own saved folder
 * handle (local-folder-store.js and friends). Clearing site data wipes them
 * all, which used to mean picking nine folders again. This module keeps one
 * more saved handle, or a few, to a folder that CONTAINS the tabs' folders —
 * normally AppMarketData itself — and from it fills in each tab:
 *
 *   - a tab with no saved folder gets the matching subfolder saved as its own,
 *     so its usual "re-check each visit" logic works unchanged;
 *   - a tab with no data yet gets that subfolder imported;
 *   - a tab whose saved folder is somewhere else (the viewer picked it on the
 *     tab) is left alone — a per-tab pick always wins;
 *   - a tab that already has data is not re-imported here. Its own update
 *     check runs as before; the dashboards in particular only ever offer a
 *     reload, never swap data mid-analysis.
 *
 * The Data folders section (market-data-bar.js) links one folder per
 * permission tier (TIERS in market-data-links.js), or AppMarketData itself,
 * which covers all three. Colleagues who get only some tiers find them at the
 * top of their own Dropbox and link each one. The subfolder found for each tab
 * is recorded as that tab's link, so its own panel can show it is linked.
 *
 * Chrome grants access to a folder and everything inside it, so one "Allow"
 * on the connected folder re-opens every tab's subfolder for the visit.
 *
 * SalesData is deliberately not in SOURCES: no tab on this site reads it, and
 * it is never opened when the whole AppMarketData folder is connected.
 */

import { appMarketDataChildren } from './app-market-data.js';
import { fsAccessSupported, storeAvailable, directoryPermission } from './local-folder-store.js';
import {
  TIERS, tierOfFolder, getRoots, putRoots, getSlots, putSlots, getLinks, addLinks, clearLinks, sameEntry,
} from './market-data-links.js';
import { announceSources } from './market-data-channel.js';
// The tab stores are in the main bundle already; the two dashboards' stores
// load only when needed.
import * as capRatesStore from './cap-rates-store.js';
import * as johnsonStore from './johnson-store.js';
import * as yardiStore from './yardi-store.js';
import * as rentalsCaStore from './rentalsca-store.js';
import * as fccStore from './fcc-store.js';
import * as altusStore from './altus-store.js';
import * as wrrebStore from './wrreb-store.js';
import * as creaStore from './crea-store.js';
import * as marketReturnsStore from './market-returns-store.js';
import * as paradeStore from './parade-store.js';
import * as brokerageStore from './brokerage-store.js';
import * as zoningStore from './zoning-store.js';
import * as neighbourhoodStore from './neighbourhood-store.js';
import * as aptCompsStore from './apartment-comps-store.js';

export { fsAccessSupported, storeAvailable, getRoots, getSlots, TIERS };

const hasFolderData = async (s) => Boolean(await s.getData());

// checkForUpdates answers { changed: boolean } for one-file stores and
// { changed: [files…] } for the multi-file ones (Johnson, the dashboards);
// null when it cannot tell.
export const fileChanged = (upd) => (Array.isArray(upd?.changed) ? upd.changed.length > 0 : upd?.changed === true);
const hasDashboardData = async (s) => Boolean((await s.describeImport())?.present);

/**
 * The tabs this site fills from AppMarketData. `folder` is the subfolder
 * name; `label` names the tab(s) in the status list.
 */
export const SOURCES = [
  { id: 'caprates',   label: 'Cap Rates (and Cap Rates vs Interest)', folder: 'CapRates',
    load: async () => capRatesStore, hasData: hasFolderData },
  { id: 'johnson',    label: 'Johnson Report', folder: 'JohnsonReport',
    load: async () => johnsonStore,
    hasData: async (s) => ((await s.listEditionIds()) || []).length > 0 },
  { id: 'yardi',      label: 'Yardi Rental', folder: 'RentalData',
    load: async () => yardiStore, hasData: hasFolderData },
  { id: 'rentalsca',  label: 'Rentals.ca', folder: 'RentalData',
    load: async () => rentalsCaStore, hasData: hasFolderData },
  { id: 'fcc',        label: 'FCC Farmland', folder: 'FCCFarmland',
    load: async () => fccStore, hasData: hasFolderData },
  { id: 'altus',      label: 'Altus Costs', folder: 'AltusCostGuide',
    load: async () => altusStore, hasData: hasFolderData },
  { id: 'wrreb',      label: 'WRREB market figures (MB Economic Update)', folder: 'WRREBMarket',
    load: async () => wrrebStore, hasData: hasFolderData },
  { id: 'crea',       label: 'MLS® HPI (also MB Economic Update, Affordability)', folder: 'CREAHPI',
    load: async () => creaStore, hasData: hasFolderData },
  { id: 'returns',    label: 'Market returns, XIC & ZFL (Market Discount Rates)', folder: 'MarketReturns',
    load: async () => marketReturnsStore, hasData: hasFolderData },
  { id: 'parade',     label: 'Parade of Homes', folder: 'ParadeOfHomes',
    load: async () => paradeStore, hasData: hasFolderData },
  { id: 'brokerage',  label: 'Brokerage Reports', folder: 'BrokerageReports',
    load: async () => brokerageStore, hasData: hasFolderData },
  { id: 'zoning',     label: 'Zoning (Expt)', folder: 'Zoning',
    load: async () => zoningStore, hasData: hasFolderData },
  { id: 'neighbourhood', label: 'Neighbourhood (Expt)', folder: 'Neighbourhood',
    load: async () => neighbourhoodStore, hasData: hasFolderData },
  { id: 'aptcomps',   label: 'Apartment Income & Expenses', folder: 'ApartmentComps',
    load: async () => aptCompsStore, hasData: hasFolderData },
  { id: 'rental',     label: 'Rental Dashboard', folder: 'RentalDashboard',
    load: () => import('../rental/src/lib/store.js'), hasData: hasDashboardData },
  { id: 'commercial', label: 'Commercial Dashboard', folder: 'CommercialAvailability',
    load: () => import('../commercial/src/lib/store.js'), hasData: hasDashboardData },
];

const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

async function childDirectory(dir, name) {
  for await (const [n, h] of dir.entries()) {
    if (h.kind === 'directory' && same(n, name)) return h;
  }
  return null;
}

/**
 * The `folder` subfolder reachable from a connected folder, or null. Accepts
 * the subfolder itself, a folder holding it (a tier folder such as
 * AppMarketData-Internal, or a folder the viewer gathered shared subfolders
 * into), or a folder holding tier folders or AppMarketData, two levels deep:
 * SharedInfo > AppMarketData > AppMarketData-Internal > Zoning.
 */
export async function findSourceFolder(root, folder, depth = 2) {
  if (!root) return null;
  if (same(root.name, folder)) return root;
  const direct = await childDirectory(root, folder);
  if (direct || depth <= 0) return direct;
  for (const amd of await appMarketDataChildren(root)) {
    const found = await findSourceFolder(amd, folder, depth - 1);
    if (found) return found;
  }
  return null;
}

// False only when the folder is known to be gone (moved or deleted since it
// was picked: Chrome keeps the handle but listing it throws NotFoundError).
// Without read access this visit we cannot tell, so assume it is still there.
async function stillExists(handle) {
  try {
    await handle.entries().next();
    return true;
  } catch (err) {
    return err?.name !== 'NotFoundError';
  }
}

// --- Linked folders --------------------------------------------------------------

/**
 * Which tiers a linked folder covers: the tier folder itself, AppMarketData
 * (or a folder above it) holding it, or a folder the viewer gathered app
 * folders into directly.
 */
export async function tiersCovered(root) {
  const out = [];
  for (const t of TIERS) {
    let hit = false;
    try {
      hit = Boolean(await findSourceFolder(root, t.name));
      for (const f of t.folders) {
        if (hit) break;
        hit = Boolean(await findSourceFolder(root, f, 0));
      }
    } catch { hit = false; }
    if (hit) out.push(t.id);
  }
  return out;
}

/**
 * Ask for a folder and add it to the linked list. Needs a user gesture.
 * A folder that holds none of the tiers is not kept. Returns the tier ids the
 * new folder covers.
 */
export async function connectFolder() {
  if (!fsAccessSupported()) throw new Error('This browser cannot remember folders. Use Chrome or Edge.');
  const picked = await window.showDirectoryPicker({ id: 'app-market-data', mode: 'read' });
  const covers = await tiersCovered(picked);
  if (!covers.length) {
    throw new Error(`"${picked.name}" does not hold any AppMarketData folder. Pick AppMarketData, `
      + 'or one of AppMarketData-External, -Internal or -Limited.');
  }
  const roots = await getRoots();
  const kept = [];
  for (const r of roots) if (!(await sameEntry(r, picked))) kept.push(r);
  await putRoots([...kept, picked]);
  const slots = await getSlots();
  for (const id of covers) slots[id] = picked.name;
  await putSlots(slots);
  return covers;
}

/**
 * Unlink a tier: drop every linked folder that covers it (a whole
 * AppMarketData link covers all three, so that goes too). Tabs keep the data
 * they already loaded. Returns the names of the folders dropped.
 */
export async function unlinkTier(tierId) {
  const slots = await getSlots();
  const name = slots[tierId];
  const roots = await getRoots();
  const kept = [];
  const dropped = [];
  for (const r of roots) {
    let covers = (await directoryPermission(r)) === 'granted' ? (await tiersCovered(r)).includes(tierId) : false;
    if (!covers && name && r.name === name) covers = true;
    (covers ? dropped : kept).push(r);
  }
  await putRoots(kept);
  const keptNames = new Set(kept.map((r) => r.name));
  for (const t of TIERS) if (slots[t.id] && !keptNames.has(slots[t.id])) delete slots[t.id];
  delete slots[tierId];
  await putSlots(slots);
  await clearLinks();
  return dropped.map((r) => r.name);
}

/** Forget every linked folder. Tabs keep what they already imported. */
export async function forgetFolders() {
  await putRoots([]);
  await putSlots({});
  await clearLinks();
}

/** The folder name each tier is linked through, refreshed from the open folders. */
async function refreshSlots(open, all) {
  const slots = await getSlots();
  const lockedNames = new Set(all.filter((r) => !open.includes(r)).map((r) => r.name));
  const next = {};
  for (const t of TIERS) {
    for (const r of open) {
      if ((await tiersCovered(r)).includes(t.id)) { next[t.id] = r.name; break; }
    }
    if (!next[t.id] && slots[t.id] && lockedNames.has(slots[t.id])) next[t.id] = slots[t.id];
  }
  if (JSON.stringify(next) !== JSON.stringify(slots)) await putSlots(next);
  return next;
}

/**
 * 'none' with nothing connected, 'granted' when every connected folder is
 * open for this visit, 'prompt' when Chrome wants one click first, 'denied'.
 */
export async function rootsPermission({ request = false } = {}) {
  const roots = await getRoots();
  if (!roots.length) return 'none';
  const states = [];
  for (const r of roots) states.push(await directoryPermission(r, { request }));
  if (states.every((s) => s === 'granted')) return 'granted';
  if (states.some((s) => s === 'prompt')) return 'prompt';
  return states.some((s) => s === 'granted') ? 'granted' : 'denied';
}

// --- Filling the tabs ------------------------------------------------------------

/**
 * Fill one tab from the open connected folders (`roots`). Exported for tests.
 * Status of one source after a sync:
 *   'loaded'      read from the connected folder (or already held)
 *   'own-folder'  the tab has its own folder pick, left as it is
 *   'not-shared'  no connected folder holds it
 *   'locked'      a connected folder still needs "Allow" this visit
 *   'error'       found, but the import failed (`message` says why)
 *   'disconnected' the viewer pressed Disconnect on the tab
 */
export async function syncSource(src, roots, { anyLocked = false, reconnect = false, onFound = null } = {}) {
  // A tab the viewer disconnected stays empty until a folder is chosen again
  // on it, or the viewer clicks Connect / Add on the strip (`reconnect`).
  if (!reconnect) {
    const st = await src.load();
    if (await st.isDisconnected?.()) return { status: 'disconnected' };
  }
  let sub = null;
  for (const r of roots) {
    try { sub = await findSourceFolder(r, src.folder); } catch { sub = null; }
    if (sub) break;
  }
  if (sub) onFound?.(sub);

  if (!sub) {
    // No connected folder holds it, but the tab may have its own folder pick:
    // say so, and whether that folder has a newer file than the tab holds.
    const store = await src.load();
    const saved = await store.getSavedDirectory();
    if (saved && (await directoryPermission(saved)) !== 'denied' && await stillExists(saved)) {
      return ownFolderStatus(src, store, saved);
    }
    return { status: anyLocked ? 'locked' : 'not-shared' };
  }

  const store = await src.load();
  const saved = await store.getSavedDirectory();
  if (saved && !(await sameEntry(saved, sub))) {
    // A different folder picked on the tab. If it is still reachable it is
    // the viewer's choice; if Chrome has lost it outright, or the folder was
    // moved away (AppMarketData's split into tier folders), take ours.
    if ((await directoryPermission(saved)) !== 'denied' && await stillExists(saved)) {
      return ownFolderStatus(src, store, saved);
    }
  }
  const newFolder = !saved || !(await sameEntry(saved, sub));
  if (newFolder) await store.saveDirectory(sub);
  // Data already held is re-read only when the folder's file has changed
  // since (a republish); reconnecting used to keep the stale copy.
  if (await src.hasData(store) && !fileChanged(await store.checkForUpdates?.(sub))) {
    return newFolder ? { status: 'loaded', newFolder } : { status: 'loaded' };
  }
  try {
    await store.importFromDirectory(sub);
    return { status: 'loaded', imported: true };
  } catch (err) {
    return { status: 'error', message: err?.message || String(err) };
  }
}

/**
 * A tab reading a folder picked on the tab itself. Nothing is imported here:
 * the tab re-reads a changed file when it is opened (the dashboards offer a
 * Reload), so this only flags it. `stale` is true when the folder holds a
 * newer file than the tab last read; `unchecked` when Chrome wants a click on
 * the tab before that folder can be read this visit.
 */
async function ownFolderStatus(src, store, saved) {
  if ((await directoryPermission(saved)) !== 'granted') return { status: 'own-folder', unchecked: true };
  if (!(await src.hasData(store))) return { status: 'own-folder' };
  return { status: 'own-folder', stale: fileChanged(await store.checkForUpdates?.(saved)) };
}

/**
 * Does the tab's saved folder hold a newer file than the tab last read?
 * Stats files only. False when it cannot tell (no folder, no access, no data).
 */
export async function sourceIsStale(id) {
  const src = SOURCES.find((s) => s.id === id);
  if (!src) return false;
  try {
    const store = await src.load();
    const saved = await store.getSavedDirectory();
    if (!saved || (await directoryPermission(saved)) !== 'granted') return false;
    if (!(await src.hasData(store))) return false;
    return fileChanged(await store.checkForUpdates?.(saved));
  } catch { return false; }
}

/**
 * The ids of the sources a tab could show something for: a folder is linked
 * or was chosen on the tab, or data is held from before. Reads only this
 * browser's own records (no folder, no permission prompt), so it is quick
 * enough to decide the tab bar at startup. When a store cannot be read its tab
 * is listed, so a fault never hides one.
 */
export async function availableSources(sources = SOURCES) {
  const links = await getLinks();
  const ids = await Promise.all(sources.map(async (src) => {
    if (links[src.folder]) return src.id;
    try {
      const store = await src.load();
      return (await store.getSavedDirectory()) || (await src.hasData(store)) ? src.id : null;
    } catch { return src.id; }
  }));
  return ids.filter(Boolean);
}

/**
 * Fill every tab from the connected folders and say what happened.
 * `request` asks Chrome for access (needs a user gesture).
 * @returns {Promise<{ permission: string, slots: Object, sources: Array<{id,label,folder,tier,status,message?}> }>}
 */
export async function syncSources({ request = false, reconnect = false } = {}) {
  const permission = await rootsPermission({ request });
  const all = await getRoots();
  const open = [];
  for (const r of all) if ((await directoryPermission(r)) === 'granted') open.push(r);
  const anyLocked = open.length < all.length;

  const slots = await refreshSlots(open, all);
  const sources = [];
  const imported = [];
  const touched = [];
  const found = {};
  for (const src of SOURCES) {
    let res;
    const onFound = (sub) => { found[src.folder] = sub; };
    try { res = await syncSource(src, open, { anyLocked, reconnect, onFound }); }
    catch (err) { res = { status: 'error', message: err?.message || String(err) }; }
    if (res.imported) imported.push(src.id);
    if (res.imported || res.newFolder) touched.push(src.id);
    sources.push({
      id: src.id, label: src.label, folder: src.folder, tier: tierOfFolder(src.folder)?.id || null,
      status: res.status, message: res.message,
      stale: Boolean(res.stale), unchecked: Boolean(res.unchecked), imported: Boolean(res.imported),
    });
  }
  // Announce every source we touched: an import, or a newly saved folder a
  // tab that is already open should now re-check with this visit's access.
  // Nothing else: the strip re-runs this on every window focus, and an
  // announcement makes the open tab reload what it shows.
  await addLinks(found);
  announceSources(touched);
  return { permission, sources, imported, slots };
}
