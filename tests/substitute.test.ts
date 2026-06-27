import { describe, it, expect } from 'vitest'
import { createPlan, addStop, substituteStops } from '../src/domain/plan'
import type { Place, Stop } from '../src/domain/types'

function stop(id: string, name: string): Stop {
  return { id, dwellMins: 60, place: { id, name, lat: 35, lon: 139, kind: 'station' } }
}

describe('substituteStops', () => {
  it('replaces places by stopId, keeping id and dwell, immutably', () => {
    let p = createPlan('t', '20260627')
    p = addStop(p, stop('a', '嵐山'))
    p = addStop(p, stop('b', '金閣寺'))
    const ginkaku: Place = { id: 'gk', name: '銀閣寺', lat: 35.02, lon: 135.79, kind: 'place' }
    const out = substituteStops(p, [{ stopId: 'b', place: ginkaku }])
    expect(out.stops[1].place.name).toBe('銀閣寺')
    expect(out.stops[1].id).toBe('b')
    expect(out.stops[1].dwellMins).toBe(60)
    expect(p.stops[1].place.name).toBe('金閣寺') // 元は不変
  })
})
