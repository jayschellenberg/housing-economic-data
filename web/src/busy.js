/*
 * Loading state for a tab's main area. Marks the given containers
 * aria-busy="true" until `work` settles; tailwind.css (.cmhc-busy) turns that
 * into a "Loading…" note over a reserved min-height, so the area is not blank
 * and the footer does not jump when the data arrives. Returns `work`'s promise.
 */
export function withBusy(ids, work) {
  const els = ids.map((id) => document.getElementById(id)).filter(Boolean);
  els.forEach((el) => {
    el.classList.add('cmhc-busy');
    el.setAttribute('aria-busy', 'true');
  });
  return Promise.resolve(work).finally(() => {
    els.forEach((el) => el.removeAttribute('aria-busy'));
  });
}
