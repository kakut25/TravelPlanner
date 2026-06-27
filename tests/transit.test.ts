import { describe, it, expect } from 'vitest'
import { parsePlaces, parseJourneys } from '../src/api/transit'

describe('parsePlaces', () => {
  it('maps API places to Place[]', () => {
    const raw = {
      places: [{ id: 'osm:1', name: '渋谷駅', kind: 'station', lat: 35.658, lon: 139.701 }],
    }
    expect(parsePlaces(raw)).toEqual([
      { id: 'osm:1', name: '渋谷駅', kind: 'station', lat: 35.658, lon: 139.701 },
    ])
  })
})

describe('parseJourneys', () => {
  it('maps transit legs to segments with durationSecs', () => {
    const raw = {
      journeys: [
        {
          durationSecs: 969,
          transferCount: 0,
          legs: [
            {
              kind: 'transit',
              mode: 'rail',
              routeName: '中央線快速',
              departureSecs: 52980,
              arrivalSecs: 53820,
            },
          ],
        },
      ],
    }
    expect(parseJourneys(raw)).toEqual([
      {
        durationSecs: 969,
        transferCount: 0,
        segments: [{ mode: 'rail', routeName: '中央線快速', durationSecs: 840 }],
      },
    ])
  })
  it('coerces unknown modes to rail', () => {
    const raw = {
      journeys: [
        {
          durationSecs: 60,
          transferCount: 0,
          legs: [{ kind: 'transit', mode: 'monorail', departureSecs: 0, arrivalSecs: 60 }],
        },
      ],
    }
    expect(parseJourneys(raw)[0].segments[0].mode).toBe('rail')
  })
  it('returns [] when there are no journeys', () => {
    expect(parseJourneys({ journeys: [] })).toEqual([])
  })
})
