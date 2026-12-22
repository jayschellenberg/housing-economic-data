import { describe, it, expect } from 'vitest';
import { buildStampText } from '../src/lib/buildStamp.js';
import { hasLocalData } from '../src/market-data-bar.js';

describe('build stamp', () => {
  const iso = new Date(2026, 10, 11, 9, 5).toISOString();
  it('shows the short commit and local build time, full commit on hover', () => {
    const s = buildStampText('1dc7566abcde', iso);
    expect(s.text).toBe('1dc7566 · 2026-11-11 09:05');
    expect(s.title).toContain('1dc7566abcde');
  });
  it('falls back to the time alone, then to dev', () => {
    expect(buildStampText('unknown', iso).text).toBe('2026-11-11 09:05');
    expect(buildStampText(null, null).text).toBe('dev');
  });
});

describe('hasLocalData (where the Local Data link lands)', () => {
  it('is false for a public visitor', () => {
    expect(hasLocalData({}, [{ status: 'not-shared' }])).toBe(false);
    expect(hasLocalData(undefined, undefined)).toBe(false);
  });
  it('is true once a tier is linked or a tab has its own data', () => {
    expect(hasLocalData({ external: 'AppMarketData' }, [])).toBe(true);
    expect(hasLocalData({}, [{ status: 'own-folder' }])).toBe(true);
  });
});
