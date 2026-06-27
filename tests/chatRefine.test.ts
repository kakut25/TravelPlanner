import { describe, it, expect } from 'vitest'
import { assembleProposals } from '../src/llm/chatRefine'
import type { Plan, Stop, Place } from '../src/domain/types'

function stop(id: string, name: string, lat: number, lon: number): Stop {
  return { id, dwellMins: 60, place: { id, name, lat, lon, kind: 'station' } }
}
const plan: Plan = {
  id: 'p',
  title: 't',
  date: '20260627',
  stops: [stop('a', '京都駅', 34.98, 135.75), stop('b', '嵐山', 35.01, 135.67)],
}
const resolve = (name: string): Place | undefined =>
  name === '円山公園' ? { id: 'mp', name: '円山公園', lat: 35.0, lon: 135.78, kind: 'place' } : undefined

describe('assembleProposals', () => {
  it('builds a proposal resolving the replacement place and delta', () => {
    const out = assembleProposals(
      plan,
      [{ swaps: [{ replace: '嵐山', with: '円山公園' }], reason: '東山に集約' }],
      resolve,
    )
    expect(out).toHaveLength(1)
    expect(out[0].swaps[0].stopId).toBe('b')
    expect(out[0].swaps[0].toPlace.name).toBe('円山公園')
    expect(out[0].reason).toBe('東山に集約')
    expect(typeof out[0].estDeltaCo2g).toBe('number')
  })
  it('drops swaps that cannot be resolved and skips empty proposals', () => {
    const out = assembleProposals(
      plan,
      [{ swaps: [{ replace: '嵐山', with: '存在しない地名' }], reason: 'x' }],
      resolve,
    )
    expect(out).toHaveLength(0)
  })
})
