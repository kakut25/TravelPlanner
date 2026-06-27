import type { Stop } from '../domain/types'
import type { SuggestionStrategy } from './strategy'
import { haversineM } from '../utils/geo'

const NOMINAL_FACTOR = 17 // g-CO2/km（鉄道想定の概算）
const NOMINAL_SPEED = 12 // m/s

function totalDistance(stops: Stop[]): number {
  let d = 0
  for (let i = 0; i < stops.length - 1; i++) {
    d += haversineM(
      stops[i].place.lat,
      stops[i].place.lon,
      stops[i + 1].place.lat,
      stops[i + 1].place.lon,
    )
  }
  return d
}

/** 始点固定の最近傍法で訪問順を並べ替える。 */
function nearestNeighborOrder(stops: Stop[]): Stop[] {
  if (stops.length <= 2) return stops
  const remaining = stops.slice(1)
  const ordered: Stop[] = [stops[0]]
  while (remaining.length > 0) {
    const last = ordered[ordered.length - 1]
    let best = 0
    let bestD = Infinity
    remaining.forEach((s, i) => {
      const d = haversineM(last.place.lat, last.place.lon, s.place.lat, s.place.lon)
      if (d < bestD) {
        bestD = d
        best = i
      }
    })
    ordered.push(remaining.splice(best, 1)[0])
  }
  return ordered
}

export const reorderStrategy: SuggestionStrategy = {
  id: 'reorder',
  generate(plan) {
    if (plan.stops.length < 3) return []
    const optimized = nearestNeighborOrder(plan.stops)
    const before = totalDistance(plan.stops)
    const after = totalDistance(optimized)
    if (after >= before - 1) return [] // 改善なし
    const deltaM = after - before // 負
    return [
      {
        id: `reorder-${plan.id}`,
        strategyId: 'reorder',
        title: '訪問順を最適化',
        rationale: `移動距離を約 ${Math.round(-deltaM / 1000)}km 短縮できます`,
        apply: (p) => ({ ...p, stops: nearestNeighborOrder(p.stops) }),
        estimatedDelta: {
          distanceM: deltaM,
          durationSecs: Math.round(deltaM / NOMINAL_SPEED),
          co2g: (deltaM / 1000) * NOMINAL_FACTOR,
        },
      },
    ]
  },
}
