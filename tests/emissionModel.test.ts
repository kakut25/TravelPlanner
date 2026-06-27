import { describe, it, expect } from 'vitest'
import { createEmissionModel } from '../src/co2/emissionModel'
import type { Leg } from '../src/domain/types'

const model = createEmissionModel()

function leg(partial: Partial<Leg>): Leg {
  return {
    fromStopId: 'a',
    toStopId: 'b',
    segments: [],
    durationSecs: 0,
    transferCount: 0,
    distanceM: 0,
    ...partial,
  }
}

describe('emissionModel', () => {
  it('computes rail at 17 g/km', () => {
    const g = model.estimateLeg(
      leg({ segments: [{ mode: 'rail', durationSecs: 0, distanceM: 10000 }] }),
    )
    expect(g).toBeCloseTo(170, 5) // 10km * 17
  })
  it('computes bus at 57 g/km', () => {
    const g = model.estimateLeg(
      leg({ segments: [{ mode: 'bus', durationSecs: 0, distanceM: 10000 }] }),
    )
    expect(g).toBeCloseTo(570, 5)
  })
  it('treats walk as 0', () => {
    const g = model.estimateLeg(
      leg({ segments: [{ mode: 'walk', durationSecs: 0, distanceM: 1000 }] }),
    )
    expect(g).toBe(0)
  })
  it('returns undefined when a segment has an undefined factor (ferry/air)', () => {
    const g = model.estimateLeg(
      leg({ segments: [{ mode: 'ferry', durationSecs: 0, distanceM: 1000 }] }),
    )
    expect(g).toBeUndefined()
  })
})
