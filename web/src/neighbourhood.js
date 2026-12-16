/*
 * Neighbourhood (Experimental) tab — pre-written neighbourhood and community
 * narratives in two layers:
 *   - Winnipeg: neighbourhood cluster (overview) → neighbourhood
 *   - Manitoba municipality (overview) → community (Blumenort, Kleefeld …)
 *
 * NO DATA SHIPS WITH THE SITE. web/scripts/build-neighbourhood.mjs writes
 * neighbourhood.json to SharedInfo\AppMarketData\AppMarketData-Internal\
 * Neighbourhood; the viewer nominates the folder (neighbourhood-store.js).
 * Each write-up shows as one text box per section; "Save edits" writes the
 * changed sections back into the folder's edits/ subfolder, so everyone with
 * the folder sees the reviewed version.
 */

import { escapeHtml } from './escape.js';
import { getPref, setPref } from './prefs.js';
import { sectionsOf, applyEdit, editStatus, editRecord, plainText, oneParagraph, wordBlocks, areaGroups } from './neighbourhood-data.js';
import { forWord } from './skill-writeup.js';
import * as nbStore from './neighbourhood-store.js';
import { onSourcesUpdated } from './market-data-channel.js';
import { resetPrefs, wireResetButton } from './reset-defaults.js';
import { createFolderPanel, panelFmt as pf } from './folder-panel.js';

const { getData, getEdits, saveEdit, removeEdit } = nbStore;

const PREF_KEY = 'neighbourhood.v1';
const OVERVIEW = '';

let ui = null;

function loadPrefs() {
  const p = getPref(PREF_KEY);
  return p && typeof p === 'object' ? p : {};
}
function savePrefs(patch) {
  const next = { ...loadPrefs(), ...patch };
  setPref(PREF_KEY, next);
  return next;
}

export async function initNeighbourhood() {
  const $status = document.getElementById('nb-folder-status');
  const $main = document.getElementById('nb-content');
  if (!$status || !$main) return;
  ui = {
    $main,
    $area: document.getElementById('nb-area'),
    $item: document.getElementById('nb-item'),
    $initials: document.getElementById('nb-initials'),
    $empty: document.getElementById('nb-empty'),
    data: null,
    edits: {},
    prefs: loadPrefs(),
  };
  if (!nbStore.storeAvailable()) {
    const $error = document.getElementById('nb-folder-error');
    if ($error) {
      $error.textContent = 'This browser cannot store the neighbourhood data locally (IndexedDB is unavailable).';
      $error.hidden = false;
    }
    return;
  }
  // Edits change more often than the main file, so every visit with access
  // re-reads the folder: report it as changed and let the import skip what is not.
  const store = { ...nbStore, checkForUpdates: async () => ({ changed: true }) };
  ui.panel = createFolderPanel({
    prefix: 'nb', store, what: 'neighbourhood data', folder: 'Neighbourhood', rereadEachVisit: true,
    headline: (m) => `${pf.count(m.areas)} areas · ${pf.count(m.items)} write-ups`,
    facts: (m) => [
      ['Areas', pf.count(m.areas)],
      ['Neighbourhoods and communities', pf.count(m.items)],
      ['Saved edits', pf.count(m.edits)],
    ],
    note: (m) => (m.no_handle ? 'Saving edits needs Chrome or Edge.' : ''),
    reload: loadFromStore,
  });
  wireControls();
  await ui.panel.refresh();
  onSourcesUpdated(['neighbourhood'], () => ui.panel.refresh());
  await ui.panel.autoRefresh();
}

const showError = (msg) => ui.panel?.showError(msg);

// --- Controls ----------------------------------------------------------------

function wireControls() {
  // Reset to defaults: the first area, overview only. The initials are who
  // is editing, not an option, and stay.
  wireResetButton('nb', () => {
    ui.prefs = resetPrefs(PREF_KEY, ['initials']);
    renderAll();
  });
  ui.$area.addEventListener('change', () => {
    ui.prefs = savePrefs({ area: ui.$area.value, item: OVERVIEW });
    renderItemPicker(); renderContent();
  });
  ui.$item.addEventListener('change', () => {
    ui.prefs = savePrefs({ item: ui.$item.value });
    renderContent();
  });
  ui.$initials.value = ui.prefs.initials || '';
  ui.$initials.addEventListener('change', () => { ui.prefs = savePrefs({ initials: ui.$initials.value.trim() }); });
}

async function loadFromStore() {
  ui.data = (await getData()) || null;
  ui.edits = await getEdits();
  renderAll();
  return !!ui.data;
}

// --- Selection ---------------------------------------------------------------

const groups = () => ui.data?.groups || [];
const currentArea = () => groups().find(g => g.id === ui.$area.value) || null;
const currentItem = () => currentArea()?.items.find(i => i.id === ui.$item.value) || null;
const mark = (id) => (ui.edits[id] ? ' ✎' : '');

function renderAll() {
  renderAreaPicker();
  renderItemPicker();
  renderContent();
}

function renderAreaPicker() {
  const opt = (g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.name)}${g.items.length ? ` (${g.items.length})` : ''}${mark(g.id)}</option>`;
  ui.$area.innerHTML = areaGroups(ui.data).map(grp =>
    `<optgroup label="${escapeHtml(grp.label)}">${grp.areas.map(opt).join('')}</optgroup>`).join('');
  ui.$area.disabled = !groups().length;
  if (groups().some(g => g.id === ui.prefs.area)) ui.$area.value = ui.prefs.area;
}

function renderItemPicker() {
  const a = currentArea();
  const items = a?.items || [];
  const noun = a?.kind === 'wpg' ? 'neighbourhood' : 'community';
  ui.$item.innerHTML = `<option value="${OVERVIEW}">${items.length ? `Overview only — choose a ${noun}` : 'Overview only'}</option>` +
    items.map(i => `<option value="${escapeHtml(i.id)}">${escapeHtml(i.name)}${i.tier ? ` · ${TIER_SHORT[i.tier]}` : ''}${mark(i.id)}</option>`).join('');
  ui.$item.disabled = !items.length;
  ui.$item.value = items.some(i => i.id === ui.prefs.item) ? ui.prefs.item : OVERVIEW;
}

// --- Write-up cards ------------------------------------------------------------

function renderContent() {
  ui.$empty.hidden = !!ui.data;
  ui.$main.innerHTML = '';
  const a = currentArea();
  if (!a) return;
  const item = currentItem();
  // The focus write-up first when one is chosen; the area overview under it.
  if (item) ui.$main.appendChild(card({ id: item.id, title: item.name, blocks: item.blocks, flags: item.flags, tables: item.tables, tier: item.tier, skill: item.skill,
    sub: `${a.kind === 'wpg' ? 'Neighbourhood' : 'Community'} in ${a.name}` }));
  ui.$main.appendChild(card({ id: a.id, title: a.name, blocks: a.overview.blocks, flags: a.overview.flags, tables: a.overview.tables, tier: a.overview.tier, skill: a.overview.skill,
    sub: a.kind === 'wpg' ? 'Neighbourhood cluster overview' : 'Municipality overview' }));
}

// Community service level (community-narrative.js communityServices).
const TIER_SHORT = { regional: 'regional centre', full: 'full-service', limited: 'limited-service', minimal: 'minimal-service' };
const TIER_CLS = { regional: 'bg-blue-100 text-blue-800', full: 'bg-blue-50 text-blue-800', limited: 'bg-neutral-100 text-neutral-700', minimal: 'bg-neutral-100 text-neutral-500' };

const STATUS = {
  generated: ['bg-neutral-100 text-neutral-700', 'Generated — not yet reviewed'],
  edited: ['bg-green-100 text-green-800', 'Reviewed'],
  stale: ['bg-amber-100 text-amber-800', 'Reviewed — but the generated text has changed since'],
};

function card({ id, title, sub, blocks, flags = [], tables = [], tier = null, skill = null }) {
  const meta = blocks.find(b => b.type === 'meta')?.text || '';
  const applied = applyEdit(sectionsOf(blocks), ui.edits[id]);
  const edit = ui.edits[id];
  const status = editStatus(applied);
  const [cls, label] = STATUS[status];
  const $card = document.createElement('section');
  $card.className = 'chart-card cmhc-indicator-card';
  $card.innerHTML = `
    <header class="chart-title">${escapeHtml(title)}</header>
    <p class="chart-sub">${escapeHtml(sub)}${meta ? ` · ${escapeHtml(meta)}` : ''}</p>
    <p class="text-sm my-1"><span class="inline-block rounded px-2 py-0.5 text-xs font-semibold ${cls}">${escapeHtml(label)}</span>
      ${skill ? `<span class="inline-block rounded px-2 py-0.5 text-xs font-semibold bg-violet-100 text-violet-800" title="Researched and written to the neighbourhood-area-narrative skill; rebuilt every six months">Skill write-up · ${escapeHtml(skill.effectiveDate || '')}</span>` : ''}
      ${TIER_SHORT[tier] ? `<span class="inline-block rounded px-2 py-0.5 text-xs font-semibold ${TIER_CLS[tier]}" title="Service level from the data found — see Supporting figures">${escapeHtml(TIER_SHORT[tier])}</span>` : ''}
      ${edit ? `<span class="text-xs text-neutral-500 ml-1">saved ${escapeHtml(new Date(edit.editedAt).toLocaleDateString('en-CA'))}${edit.by ? ` by ${escapeHtml(edit.by)}` : ''}</span>` : ''}</p>
    ${flags.length ? `<div class="text-sm my-2 rounded border-2 border-red-500 bg-red-50 text-red-900 px-3 py-2" role="alert">
      <p class="font-bold uppercase tracking-wide">⚠ Verify${flags.length > 1 ? ` (${flags.length})` : ''}</p>
      ${flags.length === 1 ? `<p class="mt-1">${escapeHtml(flags[0])}</p>`
        : `<ul class="list-disc pl-5 mt-1 space-y-0.5">${flags.map(f => `<li>${escapeHtml(f)}</li>`).join('')}</ul>`}</div>` : ''}
    ${applied.map((s, i) => `
      <label class="block text-xs font-semibold text-neutral-500 uppercase tracking-wider mt-3 mb-1" for="nb-s-${i}-${escapeHtml(id)}">${escapeHtml(s.heading)}${s.stale ? ' <span class="normal-case text-amber-700">(generated text changed — compare)</span>' : ''}</label>
      <textarea id="nb-s-${i}-${escapeHtml(id)}" data-i="${i}" rows="2"
        class="w-full resize-y overflow-hidden border ${s.edited ? 'border-green-400' : 'border-neutral-300'} rounded p-2 text-sm leading-relaxed font-serif">${escapeHtml(s.text)}</textarea>
      ${s.stale ? `<details class="text-xs text-neutral-600"><summary>Current generated text</summary><p class="mt-1 font-serif whitespace-pre-line">${escapeHtml(s.generated)}</p></details>` : ''}`).join('')}
    <p class="text-xs text-neutral-500 mt-1" data-role="dirty" hidden>Unsaved changes.</p>
    <div class="chart-actions">
      <button type="button" data-role="save">Save edits</button>
      ${edit ? '<button type="button" data-role="revert">Revert to generated</button>' : ''}
      <button type="button" data-role="copy-word" title="The report text (Location to Conclusion) with bold headings, ready to paste into Word. Assumptions, Sources and Data gaps stay here for the work-file.">Copy for Word</button>
      <button type="button" data-role="copy">Copy text</button>
      <button type="button" data-role="copy-para" title="All sections as one paragraph: no headings or line breaks, so it pastes into a single Excel cell. Unfilled appraiser-note placeholders are left out.">Copy as one paragraph</button>
      <button type="button" data-role="docx">Download Word</button>
    </div>
    ${tables.length ? `<details class="mt-3"><summary class="text-sm cursor-pointer">Supporting figures</summary>${tables.map(tableHtml).join('')}</details>` : ''}`;

  const $areas = [...$card.querySelectorAll('textarea')];
  const current = () => $areas.map(t => t.value);
  const sectionsNow = () => applied.map((s, i) => ({ heading: s.heading, text: $areas[i].value.trim() }));
  // Each box grows to its text (after the card is in the page, so it has a width).
  const fit = (t) => { t.style.height = 'auto'; t.style.height = `${t.scrollHeight + 2}px`; };
  requestAnimationFrame(() => $areas.forEach(fit));
  $areas.forEach(t => t.addEventListener('input', () => { fit(t); $card.querySelector('[data-role="dirty"]').hidden = false; }));

  const $save = $card.querySelector('[data-role="save"]');
  $save.addEventListener('click', async () => {
    showError('');
    const rec = editRecord(id, title, applied, current(), ui.$initials.value || ui.prefs.initials);
    try {
      $save.textContent = 'Saving…';
      if (rec) await saveEdit(rec); else if (edit) await removeEdit(id);
      ui.edits = await getEdits();
      renderAreaPicker(); renderItemPicker(); renderContent();
    } catch (err) {
      $save.textContent = 'Save edits';
      showError(err?.message || String(err));
    }
  });
  $card.querySelector('[data-role="revert"]')?.addEventListener('click', async () => {
    if (!window.confirm(`Discard the saved edits for ${title} and show the generated text again? Everyone using the folder will see the change.`)) return;
    showError('');
    try {
      await removeEdit(id);
      ui.edits = await getEdits();
      renderAreaPicker(); renderItemPicker(); renderContent();
    } catch (err) { showError(err?.message || String(err)); }
  });
  // Rich copy: Word takes the HTML (bold headings, paragraphs); anything else gets plain text.
  const $copyWord = $card.querySelector('[data-role="copy-word"]');
  $copyWord.addEventListener('click', async () => {
    const reset = () => setTimeout(() => { $copyWord.textContent = 'Copy for Word'; }, 1500);
    const { html, text } = forWord(sectionsNow());
    try {
      if (window.ClipboardItem && navigator.clipboard.write) {
        await navigator.clipboard.write([new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([text], { type: 'text/plain' }),
        })]);
      } else {
        await navigator.clipboard.writeText(text);
      }
      $copyWord.textContent = 'Copied'; reset();
    } catch { $copyWord.textContent = 'Copy failed'; reset(); }
  });
  const $copy = $card.querySelector('[data-role="copy"]');
  $copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(plainText(title, sectionsNow())); $copy.textContent = 'Copied'; setTimeout(() => { $copy.textContent = 'Copy text'; }, 1500); }
    catch { $copy.textContent = 'Copy failed'; }
  });
  const $copyPara = $card.querySelector('[data-role="copy-para"]');
  $copyPara.addEventListener('click', async () => {
    const reset = () => setTimeout(() => { $copyPara.textContent = 'Copy as one paragraph'; }, 1500);
    try { await navigator.clipboard.writeText(oneParagraph(sectionsNow())); $copyPara.textContent = 'Copied'; reset(); }
    catch { $copyPara.textContent = 'Copy failed'; reset(); }
  });
  $card.querySelector('[data-role="docx"]').addEventListener('click', async () => {
    try {
      const { exportNarrativeToWord } = await import('./word-export.js');
      const safe = title.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
      await exportNarrativeToWord(wordBlocks(title, sectionsNow()), {
        filename: `Neighbourhood_${safe}_${new Date().toISOString().slice(0, 10)}.docx`,
        description: `${title} — ${sub}`,
      });
    } catch (err) {
      console.error('[neighbourhood word]', err);
      showError('Word export failed: ' + (err?.message || err));
    }
  });
  return $card;
}

function tableHtml(tbl) {
  return `
    <div class="cmhc-table-title mt-3">${escapeHtml(tbl.title)}</div>
    <div class="cmhc-chart-table-scroll"><table class="cmhc-table cmhc-table-compact">
      <thead><tr><th></th>${tbl.columns.map(c => `<th>${escapeHtml(c)}</th>`).join('')}</tr></thead>
      <tbody>${tbl.rows.map(r => `<tr><td>${escapeHtml(r.area)}</td>${r.values.map(v => `<td>${escapeHtml(v)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>
    ${tbl.note ? `<p class="text-sm mt-1 rounded border border-amber-300 bg-amber-50 text-amber-900 px-2 py-1">${escapeHtml(tbl.note)}</p>` : ''}`;
}
