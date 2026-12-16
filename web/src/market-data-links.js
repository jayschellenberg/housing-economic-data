/*
 * market-data-links.js — what the Data folders section has linked, kept small
 * so every tab's folder panel can read it without loading every tab's store.
 *
 * Three things live in the 'hed-market-data' IndexedDB database:
 *   roots  the linked folder handles (AppMarketData, a tier folder, or a
 *          folder the viewer gathered tier folders into), oldest first
 *   slots  { external, internal, limited } → the name of the linked folder
 *          that covers that tier, remembered so the section can show what is
 *          linked before Chrome has re-opened the folder this visit
 *   links  { CapRates: handle, Zoning: handle, … } → the subfolder a link
 *          found for each app folder. A tab whose saved folder is that same
 *          folder is "linked": its panel shows where the data comes from and
 *          hides Choose folder / Disconnect.
 */

import { createFolderStore, storeAvailable } from './local-folder-store.js';

/**
 * The three permission tiers, each its own Dropbox share. `folders` are the
 * app folders each one holds (SharedInfo\AppMarketData\AppMarketData-…).
 * No tab reads SalesData; Limited is listed so a viewer can see it is there.
 */
export const TIERS = [
  { id: 'external', label: 'External', name: 'AppMarketData-External',
    folders: ['AltusCostGuide', 'BrokerageReports', 'CapRates', 'FCCFarmland', 'ParadeOfHomes'] },
  { id: 'internal', label: 'Internal', name: 'AppMarketData-Internal',
    folders: ['ApartmentComps', 'CREAHPI', 'CommercialAvailability', 'JohnsonReport', 'MarketReturns',
      'Neighbourhood', 'RentalDashboard', 'RentalData', 'WRREBMarket', 'Zoning'] },
  { id: 'limited', label: 'Limited', name: 'AppMarketData-Limited', folders: ['SalesData'] },
];

const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

/** The tier an app folder sits in, or null. */
export const tierOfFolder = (folder) => TIERS.find((t) => t.folders.some((f) => same(f, folder))) || null;

const store = createFolderStore({ dbName: 'hed-market-data', pickerId: 'app-market-data', stores: [] });

async function meta(key, fallback) {
  if (!storeAvailable()) return fallback;
  try { return (await store.getMeta(key)) ?? fallback; } catch { return fallback; }
}

function changed() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('hed:links-changed'));
}

export const getRoots = () => meta('roots', []);
export const putRoots = (roots) => store.putMeta('roots', roots);
export const getSlots = () => meta('slots', {});
export async function putSlots(slots) { await store.putMeta('slots', slots); changed(); }
export const getLinks = () => meta('links', {});

/** Add found subfolders to the links (never drops one: see clearLinks). */
export async function addLinks(found) {
  const keys = Object.keys(found || {});
  if (!keys.length) return;
  const links = await getLinks();
  let diff = false;
  for (const k of keys) {
    if (links[k] !== found[k] && !(await sameEntry(links[k], found[k]))) { links[k] = found[k]; diff = true; }
  }
  if (diff) { await store.putMeta('links', links); changed(); }
}

/** Forget every link (on unlinking); the next sync re-adds what is still linked. */
export async function clearLinks() { await store.putMeta('links', {}); changed(); }

export async function sameEntry(a, b) {
  try { return Boolean(a && b && await a.isSameEntry(b)); } catch { return false; }
}

/**
 * How a tab's folder relates to the Data folders links:
 *   { linked: true, tier }    the tab reads the linked subfolder
 *   { linked: false, link }   a link exists for this folder, but the tab
 *                             reads a folder of its own (`link` is the handle)
 *   { linked: false }         nothing linked for it
 */
export async function linkState(folder, saved) {
  const link = (await getLinks())[folder] || null;
  if (!link) return { linked: false };
  const tier = tierOfFolder(folder);
  if (saved && await sameEntry(saved, link)) return { linked: true, tier: tier?.name || 'the linked folder' };
  return { linked: false, link, tier: tier?.name || 'the linked folder' };
}
