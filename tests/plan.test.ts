import { describe, it, expect } from 'vitest'
import { createPlan, addStop, removeStop, reorderStops, deriveLegs } from '../src/domain/plan'
import { createEmissionModel } from '../src/co2/emissionModel'
import type { Stop, JourneyResult } from '../src/domain/types'

function stop(id: string, lat: number, lon: number): Stop {
  return { id, dwellMins: 60, place: { id, name: id, lat, lon, kind: 'station' } }
}

describe('plan transforms', () => {
  it('adds, removes and reorders stops immutably', () => {
    let p = createPlan('旅', '20260627')
    const a = stop('a', 35.68, 139.76)
    const b = stop('b', 35.69, 139.7)
    p = addStop(p, a)
    p = addStop(p, b)
    expect(p.stops.map((s) => s.id)).toEqual(['a', 'b'])
    const reordered = reorderStops(p, 0, 1)
    expect(reordered.stops.map((s) => s.id)).toEqual(['b', 'a'])
    expect(p.stops.map((s) => s.id)).toEqual(['a', 'b']) // 元は不変
    expect(removeStop(p, 'a').stops.map((s) => s.id)).toEqual(['b'])
  })
})

describe('deriveLegs', () => {
  const a = stop('a', 35.681, 139.767)
  const b = stop('b', 35.69, 139.7)
  const co2 = createEmissionModel()

  it('derives a leg from the first journey with CO2', async () => {
    const fetcher = async (): Promise<JourneyResult[]> => [
      {
        durationSecs: 840,
        transferCount: 0,
        segments: [{ mode: 'rail', routeName: '中央線', durationSecs: 840 }],
      },
    ]
    const legs = await deriveLegs([a, b], fetcher, co2)
    expect(legs).toHaveLength(1)
    expect(legs[0].fromStopId).toBe('a')
    expect(legs[0].co2g).toBeGreaterThan(0)
    expect(legs[0].distanceM).toBeGreaterThan(0)
  })

  it('falls back to a walk leg when no journey is found', async () => {
    const fetcher = async (): Promise<JourneyResult[]> => []
    const legs = await deriveLegs([a, b], fetcher, co2)
    expect(legs[0].segments[0].mode).toBe('walk')
    expect(legs[0].co2g).toBe(0)
  })
})
