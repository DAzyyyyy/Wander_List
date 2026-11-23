import { describe, expect, it } from 'vitest';
import { itineraryNavigationUrl } from './navigation';

describe('itineraryNavigationUrl', () => {
  it('iOS uses coordinates and a readable Apple Maps label', () => {
    const url = itineraryNavigationUrl({ title: '武侯祠', lat: 30.645, lng: 104.049 }, 'ios');
    expect(url).toContain('daddr=30.645,104.049');
    expect(url).toContain(encodeURIComponent('武侯祠'));
  });

  it('falls back to the place name when coordinates are unavailable', () => {
    expect(itineraryNavigationUrl({ title: '早餐待定', lat: null, lng: null }, 'ios'))
      .toContain(`daddr=${encodeURIComponent('早餐待定')}`);
  });
});
