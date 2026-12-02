/*
 * Loading state for a tab's main area. Marks the given containers
 * aria-busy="true" until `work` settles; tailwind.css (.cmhc-busy) turns that
 * into a "Loading…" note over a reserved min-height, so the area is not blank
 * and the footer does not jump when the data arrives. Returns `work`'s promise.
 *
 * Calls may nest (a tab's whole init, and a shard load inside it): the box
 * stays until the last one on that container settles.
 */
const pending = new WeakMap();

export function withBusy(ids, work) {
  const els = ids.map((id) => document.getElementById(id)).filter(Boolean);
  els.forEach((el) => {
    pending.set(el, (pending.get(el) || 0) + 1);
    el.classList.add('cmhc-busy');
    el.setAttribute('aria-busy', 'true');
  });
  return Promise.resolve(work).finally(() => {
    els.forEach((el) => {
      const left = (pending.get(el) || 1) - 1;
      pending.set(el, left);
      if (left === 0) el.removeAttribute('aria-busy');
    });
  });
}
