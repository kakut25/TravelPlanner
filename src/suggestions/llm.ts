import type { Plan, Stop, Place } from '../domain/types'
import type { SuggestionStrategy, Suggestion, PlanContext } from './strategy'
import { haversineM } from '../utils/geo'
import { chatJson, isLlmConfigured } from '../llm/azure'
import { suggestPlaces } from '../api/transit'

const NOMINAL_FACTOR = 17 // g-CO2/km（概算）
const NOMINAL_SPEED = 12 // m/s

/** LLM が返す提案の生スキーマ。 */
interface LlmProposal {
  orderedStops: string[]
  substitutions?: { replace: string; with: string; reason?: string }[]
  rationale?: string
}

interface Substitution {
  stopId: string
  place: Place
}

function matchStop(stops: Stop[], name: string): Stop | undefined {
  return (
    stops.find((s) => s.place.name === name) ??
    stops.find((s) => s.place.name.includes(name) || name.includes(s.place.name))
  )
}

/** 提案（並べ替え + 置換）を現プランへ適用する純粋変換。元の Stop は不変。 */
export function applyProposal(
  plan: Plan,
  orderedIds: string[],
  subs: Substitution[],
): Plan {
  const byId = new Map(plan.stops.map((s) => [s.id, s]))
  const ordered: Stop[] = []
  for (const id of orderedIds) {
    const s = byId.get(id)
    if (s) ordered.push(s)
  }
  // orderedIds に含まれなかった Stop は末尾に残す（取りこぼし防止）。
  for (const s of plan.stops) {
    if (!orderedIds.includes(s.id)) ordered.push(s)
  }
  const subById = new Map(subs.map((x) => [x.stopId, x.place]))
  const stops = ordered.map((s) => {
    const place = subById.get(s.id)
    return place ? { ...s, place } : s
  })
  return { ...plan, stops }
}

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

export const llmStrategy: SuggestionStrategy = {
  id: 'llm',
  async generate(plan: Plan, ctx: PlanContext): Promise<Suggestion[]> {
    if (!isLlmConfigured() || plan.stops.length < 2) return []

    const stopsDesc = plan.stops
      .map(
        (s, i) =>
          `${i + 1}. ${s.place.name} (lat:${s.place.lat.toFixed(4)}, lon:${s.place.lon.toFixed(4)}, 滞在${s.dwellMins}分)`,
      )
      .join('\n')
    const legsDesc = ctx.legs
      .map(
        (l, i) =>
          `${plan.stops[i]?.place.name}→${plan.stops[i + 1]?.place.name}: ${(l.distanceM / 1000).toFixed(1)}km, ${l.co2g === undefined ? 'CO2不明' : Math.round(l.co2g) + 'g'}`,
      )
      .join('\n')

    const proposal = await chatJson<LlmProposal>([
      {
        role: 'system',
        content:
          '日本の旅行プランのCO2排出を減らすアシスタント。移動はほぼ電車かバス。' +
          '総移動距離を減らすことで排出を下げる。手段は変えず、(1)訪問順の並べ替え、' +
          '(2)遠方の訪問地を同じ目的を満たす近場の代替地に置換、の2手段のみ使う。' +
          '最初の訪問地は出発地として固定。必ず次のJSONのみ返す: ' +
          '{"orderedStops": string[](既存の訪問地名を並べ替えた配列), ' +
          '"substitutions": [{"replace": 既存訪問地名, "with": 代替地名, "reason": 理由}], ' +
          '"rationale": 全体の提案理由(日本語1-2文)}。置換が不要なら substitutions は空配列。',
      },
      {
        role: 'user',
        content: `現在のプラン（訪問順）:\n${stopsDesc}\n\n区間別CO2:\n${legsDesc}\n\n総CO2: ${Math.round(ctx.metrics.totalCo2g)}g。より排出の少ないプランを提案して。`,
      },
    ])

    // 並べ替えを ID に解決
    const orderedIds: string[] = []
    for (const name of proposal.orderedStops ?? []) {
      const s = matchStop(plan.stops, name)
      if (s && !orderedIds.includes(s.id)) orderedIds.push(s.id)
    }
    if (orderedIds.length === 0) plan.stops.forEach((s) => orderedIds.push(s.id))

    // 置換先の地点名を Transit API で座標解決
    const subs: Substitution[] = []
    for (const sub of proposal.substitutions ?? []) {
      const target = matchStop(plan.stops, sub.replace)
      if (!target) continue
      const places = await suggestPlaces(sub.with, 1)
      if (places.length > 0) subs.push({ stopId: target.id, place: places[0] })
    }

    const orderChanged = orderedIds.join(',') !== plan.stops.map((s) => s.id).join(',')
    if (!orderChanged && subs.length === 0) return []

    const proposed = applyProposal(plan, orderedIds, subs)
    const before = totalDistance(plan.stops)
    const after = totalDistance(proposed.stops)
    const deltaM = after - before

    const subText =
      subs.length > 0
        ? `（${proposal.substitutions?.map((s) => `${s.replace}→${s.with}`).join('、')}）`
        : ''

    return [
      {
        id: `llm-${plan.id}-${proposed.stops.map((s) => s.id).join('|')}`,
        strategyId: 'llm',
        title: 'AIのおすすめプラン',
        rationale: (proposal.rationale ?? 'より移動の少ないプランを提案します') + subText,
        apply: (p) => applyProposal(p, orderedIds, subs),
        estimatedDelta: {
          distanceM: deltaM,
          durationSecs: Math.round(deltaM / NOMINAL_SPEED),
          co2g: (deltaM / 1000) * NOMINAL_FACTOR,
        },
      },
    ]
  },
}
