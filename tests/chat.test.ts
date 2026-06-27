import { describe, it, expect } from 'vitest'
import { totalHaversineM, estimateSwapDeltaCo2, matchStop } from '../src/domain/chat'
import type { Stop } from '../src/domain/types'

function stop(id: string, name: string, lat: number, lon: number): Stop {
  return { id, dwellMins: 60, place: { id, name, lat, lon, kind: 'station' } }
}

const far = [
  stop('a', '東京', 35.68, 139.76),
  stop('b', '新大阪', 34.73, 135.5),
  stop('c', '新宿', 35.69, 139.7),
]

describe('totalHaversineM', () => {
  it('sums adjacent distances', () => {
    expect(totalHaversineM(far)).toBeGreaterThan(700000) // 東京-新大阪-新宿 往復気味(~797km)
  })
  it('is 0 for a single stop', () => {
    expect(totalHaversineM([far[0]])).toBe(0)
  })
})

describe('estimateSwapDeltaCo2', () => {
  it('is negative when the new plan is shorter', () => {
    const after = [far[0], stop('b', '横浜', 35.46, 139.62), far[2]] // 新大阪 -> 横浜（近い）
    expect(estimateSwapDeltaCo2(far, after)).toBeLessThan(0)
  })
})

describe('matchStop', () => {
  it('matches by exact then partial name', () => {
    expect(matchStop(far, '新大阪')?.id).toBe('b')
    expect(matchStop(far, '新宿駅')?.id).toBe('c') // partial: 新宿 を含む
    expect(matchStop(far, '札幌')).toBeUndefined()
  })
})
