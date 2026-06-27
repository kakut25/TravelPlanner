import { describe, it, expect } from 'vitest'
import { haversineM, geoRef } from '../src/utils/geo'

describe('haversineM', () => {
  it('returns ~0 for identical points', () => {
    expect(haversineM(35.68, 139.76, 35.68, 139.76)).toBeLessThan(1)
  })
  it('approximates Tokyo->Shinjuku (~6km)', () => {
    const d = haversineM(35.681, 139.767, 35.69, 139.7)
    expect(d).toBeGreaterThan(5000)
    expect(d).toBeLessThan(8000)
  })
})

describe('geoRef', () => {
  it('builds a geo: reference string', () => {
    expect(geoRef({ lat: 35.681, lon: 139.767 })).toBe('geo:35.681,139.767')
  })
})
