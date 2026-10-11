import { describe, expect, it } from 'vitest';
import { poiPhotoSource } from './photo';

const base = 'https://api.example.com';

describe('poiPhotoSource', () => {
  it('国内走 amap，带 token 和宽度', () => {
    const s = poiPhotoSource({ kind: 'poi', poi_id: 'B001' }, 'domestic', 'tok', base);
    expect(s?.uri).toBe('https://api.example.com/api/photos/amap/B001?w=720');
    expect(s?.headers.Authorization).toBe('Bearer tok');
  });
  it('海外走 google，poi_id 会被转义', () => {
    const s = poiPhotoSource({ kind: 'meal', poi_id: 'ChIJ/a b' }, 'overseas', 'tok', base);
    expect(s?.uri).toContain('/api/photos/google/ChIJ%2Fa%20b?');
  });
  it('没有 poi_id、没有 token、没有 market 或非 POI 类型都不请求', () => {
    expect(poiPhotoSource({ kind: 'poi', poi_id: null }, 'domestic', 'tok', base)).toBeNull();
    expect(poiPhotoSource({ kind: 'poi', poi_id: 'x' }, 'domestic', undefined, base)).toBeNull();
    expect(poiPhotoSource({ kind: 'poi', poi_id: 'x' }, undefined, 'tok', base)).toBeNull();
    expect(poiPhotoSource({ kind: 'transit', poi_id: 'x' }, 'domestic', 'tok', base)).toBeNull();
    expect(poiPhotoSource({ kind: 'lodging', poi_id: 'x' }, 'domestic', 'tok', base)).toBeNull();
  });
});
