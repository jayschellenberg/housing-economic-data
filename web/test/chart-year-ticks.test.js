import { describe, it, expect } from 'vitest';
import { yearAxisTicks } from '../src/chart.js';

// Year ticks on the CMHC rental / starts cards: both endpoints always show,
// and a tick next to an endpoint is dropped so their labels cannot collide.

describe('yearAxisTicks', () => {
  it('ticks every year on a short range', () => {
    expect(yearAxisTicks(2020, 2025)).toEqual([2020, 2021, 2022, 2023, 2024, 2025]);
  });

  it('is unchanged on a range that starts on the step', () => {
    expect(yearAxisTicks(1990, 2025)).toEqual([1990, 1995, 2000, 2005, 2010, 2015, 2020, 2025]);
  });

  it('keeps 2021 off 2025 on a 1991-2025 Average Rent Change axis', () => {
    expect(yearAxisTicks(1991, 2025)).toEqual([1991, 2000, 2005, 2010, 2015, 2020, 2025]);
  });

  it('drops a step tick less than a full step from an endpoint', () => {
    // 1995 is two years from 1993 and 2020 four from 2024: both dropped.
    expect(yearAxisTicks(1993, 2024)).toEqual([1993, 2000, 2005, 2010, 2015, 2024]);
    expect(yearAxisTicks(2001, 2025)).toEqual([2001, 2004, 2006, 2008, 2010, 2012, 2014, 2016, 2018, 2020, 2022, 2025]);
  });

  it('handles a single year and missing input', () => {
    expect(yearAxisTicks(2025, 2025)).toEqual([2025]);
    expect(yearAxisTicks(undefined, 2025)).toEqual([]);
  });
});
