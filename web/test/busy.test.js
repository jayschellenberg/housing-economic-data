import { describe, it, expect, beforeEach } from 'vitest';
import { withBusy } from '../src/busy.js';

describe('withBusy', () => {
  beforeEach(() => { document.body.innerHTML = '<div id="g"></div>'; });

  it('marks the container busy until the work settles', async () => {
    let done;
    const p = withBusy(['g'], new Promise((r) => { done = r; }));
    const g = document.getElementById('g');
    expect(g.getAttribute('aria-busy')).toBe('true');
    done();
    await p;
    expect(g.hasAttribute('aria-busy')).toBe(false);
  });

  it('keeps the box until the last nested call settles', async () => {
    let outerDone, innerDone;
    const outer = withBusy(['g'], new Promise((r) => { outerDone = r; }));
    const inner = withBusy(['g'], new Promise((r) => { innerDone = r; }));
    const g = document.getElementById('g');
    outerDone();
    await outer;
    expect(g.getAttribute('aria-busy')).toBe('true');
    innerDone();
    await inner;
    expect(g.hasAttribute('aria-busy')).toBe(false);
  });

  it('clears the box when the work fails', async () => {
    await withBusy(['g'], Promise.reject(new Error('x'))).catch(() => {});
    expect(document.getElementById('g').hasAttribute('aria-busy')).toBe(false);
  });
});
