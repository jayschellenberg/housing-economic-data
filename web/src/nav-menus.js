/*
 * nav-menus.js — the category menus that hold each group's tabs (Rental /
 * Housing; Multifamily / Commercial). Economy & People tabs sit on the bar.
 *
 * A menu is a disclosure: its trigger button shows and hides a panel of the
 * group's ordinary tab buttons (tab-btn-*), which setupTabs in main.js still
 * wires and activates. This module only opens and closes panels, handles the
 * keyboard, and labels each trigger with the tab open under it.
 *
 * Keyboard: Enter / Space / ↓ on a trigger opens it and focuses the open tab
 * (or the first); ↑ / ↓ / Home / End move through the items; Esc closes and
 * returns to the trigger; ← / → move between triggers in the bar. Tabbing out
 * or clicking anywhere else closes the panel.
 */

let menus = [];
const wired = new WeakSet();   // menu roots (and the document) already wired

const visibleItems = (m) => [...m.panel.querySelectorAll('.cmhc-menu-item')].filter((b) => !b.hidden);

function isOpen(m) { return !m.panel.hidden; }

function close(m, { focusTrigger = false } = {}) {
  if (!isOpen(m)) return;
  m.panel.hidden = true;
  m.trigger.setAttribute('aria-expanded', 'false');
  if (focusTrigger) m.trigger.focus();
}

function closeAll(except = null) {
  for (const m of menus) if (m !== except) close(m);
}

function open(m, { focus = null } = {}) {
  closeAll(m);
  m.panel.hidden = false;
  m.trigger.setAttribute('aria-expanded', 'true');
  if (!focus) return;
  const items = visibleItems(m);
  const target = focus === 'last' ? items[items.length - 1]
    : items.find((b) => b.classList.contains('cmhc-tab-active')) || items[0];
  target?.focus();
}

function moveFocus(m, step) {
  const items = visibleItems(m);
  if (!items.length) return;
  const i = items.indexOf(document.activeElement);
  const next = step === 'first' ? 0
    : step === 'last' ? items.length - 1
      : (i + step + items.length) % items.length;
  items[next].focus();
}

function siblingTrigger(m, step) {
  const bar = menus.filter((x) => x.bar === m.bar && !x.root.hidden);
  const i = bar.indexOf(m);
  return bar[(i + step + bar.length) % bar.length];
}

function wire(m) {
  m.trigger.addEventListener('click', () => (isOpen(m) ? close(m) : open(m)));
  m.trigger.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); open(m, { focus: 'active' }); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); open(m, { focus: 'last' }); }
    else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      close(m);
      siblingTrigger(m, e.key === 'ArrowRight' ? 1 : -1).trigger.focus();
    } else if (e.key === 'Escape') close(m);
  });
  m.panel.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); moveFocus(m, 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveFocus(m, -1); }
    else if (e.key === 'Home') { e.preventDefault(); moveFocus(m, 'first'); }
    else if (e.key === 'End') { e.preventDefault(); moveFocus(m, 'last'); }
    else if (e.key === 'Escape') { e.preventDefault(); close(m, { focusTrigger: true }); }
  });
  // Picking a tab closes the menu; main.js's own click handler activates it.
  m.panel.addEventListener('click', (e) => {
    if (e.target.closest('.cmhc-menu-item')) close(m, { focusTrigger: true });
  });
  m.root.addEventListener('focusout', (e) => {
    if (!m.root.contains(e.relatedTarget)) close(m);
  });
}

export function initNavMenus() {
  menus = [...document.querySelectorAll('.cmhc-menu')].map((root) => ({
    root,
    bar: root.closest('.cmhc-menubar'),
    trigger: root.querySelector('.cmhc-menu-trigger'),
    panel: root.querySelector('.cmhc-menu-panel'),
    current: root.querySelector('.cmhc-menu-current'),
  })).filter((m) => m.trigger && m.panel);
  // Called twice on the site (nav-boot.js early, then main.js): wire each
  // menu, and the document, only once or a click would open and close it.
  for (const m of menus) {
    if (wired.has(m.root)) continue;
    wired.add(m.root);
    wire(m);
  }
  if (!wired.has(document)) {
    wired.add(document);
    document.addEventListener('pointerdown', (e) => {
      for (const m of menus) if (!m.root.contains(e.target)) close(m);
    });
  }
  // Measure once the web font is in, or the widths are for the fallback face.
  (document.fonts?.ready ?? Promise.resolve()).then(measureNameWidths);
}

/*
 * Constant row height. A trigger shows the open tab's name in place of the
 * group's ("Rental" → "Secondary Rental", CSS), so its width changes with the
 * tab; before, as "Rental · Secondary Rental", that pushed Agriculture onto a
 * second row at 1280px and the bar changed height as you changed tabs. Only one menu in a
 * bar shows a name at a time, so each bar ends in an invisible spacer sized to
 * (widest name any of its menus can show) − (the name showing now): the row's
 * total width, and so its wrapping, is the same whichever tab is open. Long
 * names are capped by the label's CSS max-width (ellipsis).
 */
const GROWTH = new WeakMap();   // menu → Map(tab name → px the name adds)
const SPACERS = new Map();      // bar → { el, widest }

function measureNameWidths() {
  const bars = new Set(menus.map((m) => m.bar).filter(Boolean));
  for (const bar of bars) {
    // A hidden bar (Local Data while Housing shows) is unhidden only for this
    // synchronous measurement; nothing paints in between.
    const wasHidden = bar.hidden;
    if (wasHidden) bar.hidden = false;
    let widest = 0;
    for (const m of menus.filter((x) => x.bar === bar && x.current)) {
      const kept = m.current.textContent;
      const wasActive = m.root.classList.contains('cmhc-menu-active');
      const widthWith = (name) => {
        m.current.textContent = name;
        m.root.classList.toggle('cmhc-menu-active', Boolean(name));
        return m.trigger.getBoundingClientRect().width;
      };
      const base = widthWith('');
      const growth = new Map();
      for (const name of visibleItems(m).map((b) => b.textContent.trim())) {
        const g = Math.ceil(widthWith(name) - base);
        growth.set(name, g);
        widest = Math.max(widest, g);
      }
      GROWTH.set(m, growth);
      m.current.textContent = kept;
      m.root.classList.toggle('cmhc-menu-active', wasActive);
    }
    if (wasHidden) bar.hidden = true;
    let entry = SPACERS.get(bar);
    if (!entry) {
      // Styled as a tab around a hidden space, so a row it wraps onto is as
      // tall as any other (its height comes from CSS, never from the row).
      const el = document.createElement('span');
      el.className = 'cmhc-tab cmhc-menubar-spacer';
      el.textContent = ' ';
      el.setAttribute('aria-hidden', 'true');
      bar.appendChild(el);
      entry = { el };
      SPACERS.set(bar, entry);
      // Whether the spacer wraps alone depends on the bar's width: re-check on
      // a resize, and when a hidden bar is shown (it measured nothing before).
      if (typeof ResizeObserver === 'function') {
        let lastW = -1;
        new ResizeObserver(() => {
          const w = Math.round(bar.clientWidth);
          if (w === lastW) return;
          lastW = w;
          sizeSpacers();
        }).observe(bar);
      }
    }
    entry.widest = widest;
  }
  sizeSpacers();
}

/*
 * In a band of widths (about 1210-1270px for the Housing bar) every tab fits
 * on one row but the spacer does not: it wraps alone, leaving an empty row
 * under the tabs. There the bar goes "compact": open menus keep their group
 * name ("Rental ▾") instead of showing the tab's name, so nothing grows and no
 * spacer is needed. The trigger's aria-label and title still name the tab.
 * Whether to go compact is decided in the compact layout itself (no tab name
 * showing), so it is the same on every tab and the bar keeps one height as
 * you change tabs.
 */
function spacerAlone(bar, el) {
  const others = [...bar.children].filter((c) => c !== el && c.getClientRects().length);
  return others.length > 0 && el.offsetTop > Math.max(...others.map((c) => c.offsetTop));
}

function sizeSpacers() {
  for (const [bar, { el, widest }] of SPACERS) {
    const gap = parseFloat(getComputedStyle(bar).columnGap) || 0;
    const active = menus.find((m) => m.bar === bar && m.root.classList.contains('cmhc-menu-active'));
    // The spacer's own flex gap counts too; at zero it is removed from the row.
    const size = (w) => {
      el.hidden = w <= 0;
      el.style.width = `${Math.max(0, w)}px`;
    };
    const showing = active ? (GROWTH.get(active)?.get(active.current.textContent) ?? 0) : 0;
    if (!bar.getClientRects().length) {           // hidden: measured when shown
      bar.classList.remove('cmhc-menubar-compact');
      size(widest - showing - gap);
      continue;
    }
    // Measure with every menu on its group name and the full spacer.
    bar.classList.add('cmhc-menubar-compact');
    size(widest - gap);
    if (!el.hidden && spacerAlone(bar, el)) {
      size(0);
      continue;
    }
    const height = bar.offsetHeight;
    bar.classList.remove('cmhc-menubar-compact');
    size(widest - showing - gap);
    // Flex wrapping is not exactly additive: at a few narrow widths a long
    // name pushes a tab onto an extra row. Keep the group name there.
    if (bar.offsetHeight > height) {
      bar.classList.add('cmhc-menubar-compact');
      size(widest - gap);
    }
  }
}

/** Measure again after tabs were shown or hidden (local-tabs.js). */
export function refreshNavMenus() { measureNameWidths(); }

/** Mark the menu holding `tab` as current and show the tab's name on it. */
export function syncNavMenus(tab) {
  for (const m of menus) {
    const item = m.panel.querySelector(`.cmhc-menu-item[data-tab="${tab}"]`);
    m.root.classList.toggle('cmhc-menu-active', Boolean(item));
    if (m.current) {
      m.current.textContent = item ? item.textContent.trim() : '';
      m.current.title = m.current.textContent;   // full name when the label is cut short
    }
    // The trigger shows only the open tab's name, so its accessible name
    // carries the group too: "Rental, Secondary Rental".
    const group = m.root.querySelector('.cmhc-menu-label')?.textContent.trim() || '';
    if (item) m.trigger.setAttribute('aria-label', `${group}, ${item.textContent.trim()}`);
    else m.trigger.removeAttribute('aria-label');
  }
  sizeSpacers();
}
