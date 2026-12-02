import { describe, it, expect, beforeEach } from 'vitest';
import { initNavMenus, syncNavMenus } from '../src/nav-menus.js';

// One bar as index.html builds it: two category menus and a plain tab.
function markup() {
  document.body.innerHTML = `
    <nav id="bar" class="cmhc-menubar">
      <div class="cmhc-menu">
        <button class="cmhc-menu-trigger" aria-expanded="false">
          <span class="cmhc-menu-label">Rental</span><span class="cmhc-menu-current"></span>
        </button>
        <div class="cmhc-menu-panel" hidden>
          <button class="cmhc-menu-item" data-tab="charts">Rental Charts</button>
          <button class="cmhc-menu-item" data-tab="secondary">Secondary Rental</button>
        </div>
      </div>
      <div class="cmhc-menu">
        <button class="cmhc-menu-trigger" aria-expanded="false">
          <span class="cmhc-menu-label">Housing</span><span class="cmhc-menu-current"></span>
        </button>
        <div class="cmhc-menu-panel" hidden>
          <button class="cmhc-menu-item" data-tab="affordability">Affordability</button>
        </div>
      </div>
      <button class="cmhc-tab" data-tab="census">Community Census Profile</button>
    </nav>`;
}

const triggers = () => [...document.querySelectorAll('.cmhc-menu-trigger')];

describe('syncNavMenus', () => {
  beforeEach(() => { markup(); initNavMenus(); });

  it('names the open tab on its menu, with the group in the accessible name', () => {
    syncNavMenus('secondary');
    const [rental, housing] = triggers();
    expect(rental.querySelector('.cmhc-menu-current').textContent).toBe('Secondary Rental');
    expect(rental.getAttribute('aria-label')).toBe('Rental, Secondary Rental');
    expect(rental.closest('.cmhc-menu').classList.contains('cmhc-menu-active')).toBe(true);
    // The other menu keeps its plain group name.
    expect(housing.hasAttribute('aria-label')).toBe(false);
    expect(housing.querySelector('.cmhc-menu-current').textContent).toBe('');
  });

  it('clears the menu labels when a bar tab is open', () => {
    syncNavMenus('affordability');
    syncNavMenus('census');
    for (const t of triggers()) {
      expect(t.hasAttribute('aria-label')).toBe(false);
      expect(t.closest('.cmhc-menu').classList.contains('cmhc-menu-active')).toBe(false);
    }
  });
});
