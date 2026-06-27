import { describe, it, expect } from 'vitest'
import { computeMetrics } from '../src/domain/metrics'
import type { Leg } from '../src/domain/types'

function leg(co2g: number | undefined, distanceM: number, durationSecs: number): Leg {
  return {
    fromStopId: 'a',
    toStopId: 'b',
    segments: [],
    transferCount: 0,
    distanceM,
    durationSecs,
    co2g,
  }
}

describe('computeMetrics', () => {
  it('sums co2, distance and duration', () => {
    const m = computeMetrics([leg(100, 1000, 600), leg(200, 2000, 900)])
    expect(m.totalCo2g).toBe(300)
    expect(m.totalDistanceM).toBe(3000)
    expect(m.totalDurationSecs).toBe(1500)
    expect(m.hasUnknownCo2).toBe(false)
  })
  it('flags unknown CO2 and excludes it from the sum', () => {
    const m = computeMetrics([leg(100, 1000, 600), leg(undefined, 2000, 900)])
    expect(m.totalCo2g).toBe(100)
    expect(m.hasUnknownCo2).toBe(true)
  })
})
