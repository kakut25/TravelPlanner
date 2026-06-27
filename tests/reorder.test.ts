import { describe, it, expect } from 'vitest'
import { reorderStrategy } from '../src/suggestions/reorder'
import { createEmissionModel } from '../src/co2/emissionModel'
import type { Plan, Stop } from '../src/domain/types'

function stop(id: string, lat: number, lon: number): Stop {
  return { id, dwellMins: 60, place: { id, name: id, lat, lon, kind: 'station' } }
}

// 始点固定で a -> c -> b は a -> b -> c より遠回り（b が a の近く、c が遠い配置）
const plan: Plan = {
  id: 'p',
  title: 't',
  date: '20260627',
  stops: [stop('a', 35.0, 139.0), stop('c', 35.5, 139.0), stop('b', 35.05, 139.0)],
}

describe('reorderStrategy', () => {
  it('suggests a shorter visit order keeping the first stop', () => {
    const ctx = { co2: createEmissionModel(), legs: [], metrics: { totalCo2g: 0, totalDistanceM: 0, totalDurationSecs: 0, hasUnknownCo2: false } }
    const suggestions = reorderStrategy.generate(plan, ctx)
    expect(suggestions).toHaveLength(1)
    const newOrder = suggestions[0].apply(plan).stops.map((s) => s.id)
    expect(newOrder[0]).toBe('a') // 始点固定
    expect(newOrder).toEqual(['a', 'b', 'c']) // 近い順
    expect(suggestions[0].estimatedDelta.distanceM).toBeLessThan(0) // 短縮
  })
  it('returns no suggestion when already optimal', () => {
    const optimal: Plan = {
      ...plan,
      stops: [stop('a', 35.0, 139.0), stop('b', 35.05, 139.0), stop('c', 35.5, 139.0)],
    }
    expect(
      reorderStrategy.generate(optimal, {
        co2: createEmissionModel(),
        legs: [],
        metrics: { totalCo2g: 0, totalDistanceM: 0, totalDurationSecs: 0, hasUnknownCo2: false },
      }),
    ).toHaveLength(0)
  })
})
