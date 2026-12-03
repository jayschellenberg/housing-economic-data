/*
 * reset-defaults.js — the "Reset to defaults" button every Local Data tab
 * carries under its Data folder section (Jason, 2026-12-03).
 *
 * Each tab keeps the viewer's choices in one saved object (prefs.js) and
 * draws its controls from it, falling back to the built-in default wherever
 * a choice is absent. So "reset" is: forget the saved choices, then run the
 * tab's own draw again — the same code path a first visit takes, with no
 * second copy of the defaults to keep in step.
 *
 * It resets options only. The data folder, the data read from it and the
 * Company name in the header are not touched (folder-panel.js owns the
 * folder; this module never calls a store).
 */

import { getPref, setPref } from './prefs.js';

/**
 * Forget a tab's saved options and return the new (near-empty) object.
 * `keep` names the keys that are not options and stay: the viewer's initials
 * on the Neighbourhood tab, for one.
 */
export function resetPrefs(prefKey, keep = []) {
  const old = getPref(prefKey);
  const next = {};
  if (old && typeof old === 'object') {
    for (const k of keep) if (old[k] != null) next[k] = old[k];
  }
  setPref(prefKey, next);
  return next;
}

/**
 * Wire #<prefix>-reset-defaults to `onReset`. The button says so for a moment
 * afterwards: on a tab already at its defaults nothing else would change.
 */
export function wireResetButton(prefix, onReset) {
  const $btn = document.getElementById(`${prefix}-reset-defaults`);
  if (!$btn) return;
  const label = $btn.textContent.trim();
  let timer = 0;
  $btn.addEventListener('click', async () => {
    try {
      await onReset();
      $btn.textContent = 'Defaults restored';
    } catch (err) {
      console.error('[reset to defaults]', prefix, err);
      $btn.textContent = 'Reset failed';
    }
    clearTimeout(timer);
    timer = setTimeout(() => { $btn.textContent = label; }, 1500);
  });
}
