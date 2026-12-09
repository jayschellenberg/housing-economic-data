import { describe, it, expect } from 'vitest';
import { wholePercentAxis } from '../src/plot-theme.js';

// A percent axis of ten points or less is ticked every 1%, on screen and in
// the PNG export alike (Rental Charts vacancy rate).

describe('wholePercentAxis', () => {
  it('ticks a 0-7.9% vacancy axis every 1% up to 8%', () => {
    expect(wholePercentAxis([0, 7.9])).toEqual({ domain: [0, 8], ticks: [0, 1, 2, 3, 4, 5, 6, 7, 8] });
  });

  it('covers a rent-change axis that dips below zero', () => {
    expect(wholePercentAxis([-1.2, 4.5])).toEqual({ domain: [-2, 5], ticks: [-2, -1, 0, 1, 2, 3, 4, 5] });
  });

  it('still applies at exactly 10%', () => {
    expect(wholePercentAxis([0, 10]).ticks).toHaveLength(11);
  });

  it('leaves wide and very narrow axes to Plot', () => {
    expect(wholePercentAxis([0, 10.4])).toBeNull();
    expect(wholePercentAxis([0, 1.3])).toBeNull();
    expect(wholePercentAxis([0, 0])).toBeNull();
    expect(wholePercentAxis(undefined)).toBeNull();
  });
});
