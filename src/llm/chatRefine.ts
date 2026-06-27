import type { Plan, Place, Leg } from '../domain/types'
import type { PlanMetrics } from '../domain/metrics'
import type { ChatMessage, SwapProposal, Swap } from '../domain/chat'
import { matchStop, estimateSwapDeltaCo2 } from '../domain/chat'
import { substituteStops } from '../domain/plan'
import { chatJson, type ChatMessage as LlmMsg } from './azure'
import { suggestPlaces } from '../api/transit'

export interface LlmProposal {
  swaps: { replace: string; with: string }[]
  reason: string
}
export interface LlmRefine {
  reply: string
  proposals: LlmProposal[]
}
export interface RefineResult {
  reply: string
  proposals: SwapProposal[]
}

/** LLM 提案を解決済み SwapProposal に変換する純粋関数。resolve は地点名→Place。 */
export function assembleProposals(
  plan: Plan,
  llmProposals: LlmProposal[],
  resolve: (placeName: string) => Place | undefined,
): SwapProposal[] {
  const out: SwapProposal[] = []
  llmProposals.forEach((lp, pi) => {
    const swaps: Swap[] = []
    for (const sw of lp.swaps ?? []) {
      const target = matchStop(plan.stops, sw.replace)
      const place = resolve(sw.with)
      if (target && place) {
        swaps.push({ stopId: target.id, fromName: target.place.name, toPlace: place })
      }
    }
    if (swaps.length === 0) return
    const after = substituteStops(
      plan,
      swaps.map((s) => ({ stopId: s.stopId, place: s.toPlace })),
    )
    out.push({
      id: `prop-${pi}-${swaps.map((s) => s.stopId).join('|')}`,
      swaps,
      reason: lp.reason ?? '',
      estDeltaCo2g: estimateSwapDeltaCo2(plan.stops, after.stops),
    })
  })
  return out
}

function planStateText(plan: Plan, legs: Leg[], metrics: PlanMetrics): string {
  const stops = plan.stops
    .map(
      (s, i) =>
        `${i + 1}. ${s.place.name} (lat:${s.place.lat.toFixed(4)}, lon:${s.place.lon.toFixed(4)})`,
    )
    .join('\n')
  const legText = legs
    .map(
      (l, i) =>
        `${plan.stops[i]?.place.name}→${plan.stops[i + 1]?.place.name}: ${(l.distanceM / 1000).toFixed(1)}km, ${l.co2g === undefined ? 'CO2不明' : Math.round(l.co2g) + 'g'}`,
    )
    .join('\n')
  return `現在の訪問順:\n${stops}\n\n区間別CO2:\n${legText}\n\n総CO2: ${Math.round(metrics.totalCo2g)}g`
}

const SYSTEM =
  'あなたは日本の旅行プランのCO2を減らすアシスタント。移動はほぼ電車かバス。' +
  '同じ体験価値（自然/寺社/食/景観など）を保ちつつ、より近く移動の少ない代替観光地を推薦する。' +
  '手段は変えない。1つの提案で複数スポットを同時に差し替えてもよい（連動する変更）。' +
  '各提案に日本語の理由を付ける。必ず次のJSONのみ返す: ' +
  '{"reply": 会話文(日本語), "proposals": [{"swaps": [{"replace": 既存訪問地名, "with": 代替地名}], "reason": 理由}]}。' +
  '代替が不要なら proposals は空配列。'

export async function chatRefine(
  history: ChatMessage[],
  plan: Plan,
  legs: Leg[],
  metrics: PlanMetrics,
  userText: string,
): Promise<RefineResult> {
  const messages: LlmMsg[] = [{ role: 'system', content: SYSTEM }]
  for (const m of history) {
    messages.push({ role: m.role, content: m.text })
  }
  messages.push({
    role: 'user',
    content: `${planStateText(plan, legs, metrics)}\n\n要望: ${userText}`,
  })

  const llm = await chatJson<LlmRefine>(messages)

  // 代替地名を一意に集めて座標解決 → Map
  const names = new Set<string>()
  for (const p of llm.proposals ?? []) for (const s of p.swaps ?? []) names.add(s.with)
  const map = new Map<string, Place>()
  await Promise.all(
    [...names].map(async (name) => {
      const places = await suggestPlaces(name, 1)
      if (places.length > 0) map.set(name, places[0])
    }),
  )

  return {
    reply: llm.reply ?? '',
    proposals: assembleProposals(plan, llm.proposals ?? [], (n) => map.get(n)),
  }
}
