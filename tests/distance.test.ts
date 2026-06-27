import { describe, it, expect } from 'vitest'
import { deriveSegmentDistances } from '../src/domain/distance'

const A = { lat: 35.681, lon: 139.767 }
const B = { lat: 35.69, lon: 139.7 }

describe('deriveSegmentDistances', () => {
  it('uses time x speed when it exceeds geographic distance', () => {
    // 局所移動: 30分のバス -> 時間×速度が支配的
    const segs = deriveSegmentDistances(A, A, [{ mode: 'bus', durationSecs: 1800 }])
    expect(segs[0].distanceM).toBeGreaterThan(5000) // 1800 * SPEED.bus
  })
  it('scales up to haversine*detour for under-estimated long rides', () => {
    // 0秒の rail -> 生距離0だが地理距離があるので haversine に整合
    const segs = deriveSegmentDistances(A, B, [{ mode: 'rail', durationSecs: 0 }])
    expect(segs[0].distanceM).toBeGreaterThan(6000) // ~haversine(6.5km)*1.2
  })
  it('splits total across segments preserving speed ratio', () => {
    const segs = deriveSegmentDistances(A, B, [
      { mode: 'rail', durationSecs: 600 },
      { mode: 'bus', durationSecs: 600 },
    ])
    expect(segs).toHaveLength(2)
    expect(segs[0].distanceM).toBeGreaterThan(segs[1].distanceM) // rail faster -> longer
  })
})
