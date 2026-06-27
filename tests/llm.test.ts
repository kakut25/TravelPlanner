import { describe, it, expect } from 'vitest'
import { applyProposal } from '../src/suggestions/llm'
import type { Plan, Stop, Place } from '../src/domain/types'

function stop(id: string, name: string, lat: number, lon: number): Stop {
  return { id, dwellMins: 60, place: { id, name, lat, lon, kind: 'station' } }
}

const plan: Plan = {
  id: 'p',
  title: 't',
  date: '20260627',
  stops: [stop('a', '東京', 35.68, 139.76), stop('b', '新大阪', 34.73, 135.5), stop('c', '新宿', 35.69, 139.7)],
}

describe('applyProposal', () => {
  it('reorders stops by the given id order, immutably', () => {
    const out = applyProposal(plan, ['a', 'c', 'b'], [])
    expect(out.stops.map((s) => s.place.name)).toEqual(['東京', '新宿', '新大阪'])
    expect(plan.stops.map((s) => s.id)).toEqual(['a', 'b', 'c']) // 元は不変
  })

  it('appends stops missing from the order to the end', () => {
    const out = applyProposal(plan, ['a'], [])
    expect(out.stops.map((s) => s.id)).toEqual(['a', 'b', 'c'])
  })

  it('substitutes a stop place while keeping its id and dwell', () => {
    const yokohama: Place = { id: 'yk', name: '横浜', lat: 35.46, lon: 139.62, kind: 'station' }
    const out = applyProposal(plan, ['a', 'b', 'c'], [{ stopId: 'b', place: yokohama }])
    const swapped = out.stops.find((s) => s.id === 'b')!
    expect(swapped.place.name).toBe('横浜')
    expect(swapped.dwellMins).toBe(60)
  })
})
