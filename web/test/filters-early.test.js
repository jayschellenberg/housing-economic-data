import { describe, it, expect } from 'vitest';
import { earlySelection } from '../src/filters-early.js';

const geo = {
  levels: {
    province: [
      { uid: '48', name: 'Alberta', prov: '48' },
      { uid: '46', name: 'Manitoba', prov: '46' },
    ],
    cma: [
      { uid: '46602', name: 'Winnipeg', prov: '46' },
      { uid: '48825', name: 'Calgary', prov: '48' },
    ],
    zone: [{ uid: 'z1', name: 'Fort Rouge', parentName: 'Winnipeg', prov: '46' }],
  },
};
const noSaved = (provs, fallback) => fallback;

describe('earlySelection', () => {
  it('opens on Manitoba, whole province, with no URL state', () => {
    expect(earlySelection(geo, {}, noSaved))
      .toEqual({ province: 'Manitoba', level: 'Entire province', area: null });
  });

  it('follows the URL: a province', () => {
    expect(earlySelection(geo, { geoLevel: 'province', geoUid: '48' }, noSaved))
      .toEqual({ province: 'Alberta', level: 'Entire province', area: null });
  });

  it('follows the URL: a centre, province taken from the area', () => {
    expect(earlySelection(geo, { geoLevel: 'cma', geoUid: '48825' }, noSaved))
      .toEqual({ province: 'Alberta', level: 'CMA / CA', area: 'Calgary' });
  });

  it('names a zone with its centre', () => {
    expect(earlySelection(geo, { geoLevel: 'zone', geoUid: 'z1' }, noSaved).area)
      .toBe('Fort Rouge — Winnipeg');
  });

  it('uses the saved home province when the URL names no area', () => {
    expect(earlySelection(geo, {}, () => '48').province).toBe('Alberta');
  });

  it('falls back like filters.js: a level the province lacks, an unknown area', () => {
    expect(earlySelection(geo, { geoLevel: 'zone', geoUid: '48' }, noSaved))
      .toEqual({ province: 'Alberta', level: 'Entire province', area: null });
    expect(earlySelection(geo, { geoLevel: 'cma', geoUid: 'nope' }, noSaved))
      .toEqual({ province: 'Manitoba', level: 'CMA / CA', area: 'Winnipeg' });
  });

  it('is null without data', () => {
    expect(earlySelection({ levels: {} }, {}, noSaved)).toBeNull();
  });
});
