import { create } from 'zustand'
import type { Plan, Stop, Leg } from '../domain/types'
import { createPlan, addStop, removeStop, reorderStops, deriveLegs } from '../domain/plan'
import { computeMetrics, type PlanMetrics } from '../domain/metrics'
import { runStrategies } from '../suggestions/registry'
import type { Suggestion } from '../suggestions/strategy'
import { createEmissionModel } from '../co2/emissionModel'
import { fetchJourneys } from '../api/transit'

const co2 = createEmissionModel()

interface PlanState {
  plan: Plan
  legs: Leg[]
  metrics: PlanMetrics
  suggestions: Suggestion[]
  loading: boolean
  addStop: (stop: Stop) => void
  removeStop: (stopId: string) => void
  reorder: (from: number, to: number) => void
  applySuggestion: (s: Suggestion) => void
}

type Setter = (partial: Partial<PlanState>) => void

// 連続操作で recompute が重なったとき、古い完了が新しい結果を上書きしないよう
// 最新呼び出しのトークンだけを反映する（非同期レース対策）。
let runToken = 0

async function recompute(set: Setter, plan: Plan) {
  const myToken = ++runToken
  set({ plan, loading: true })
  const legs = await deriveLegs(plan.stops, fetchJourneys, co2)
  if (myToken !== runToken) return // より新しい recompute が進行中なので破棄
  const metrics = computeMetrics(legs)
  set({ legs, metrics }) // メトリクスを先に表示（LLM 提案は後追い）
  const suggestions = await runStrategies(plan, { co2, legs, metrics })
  if (myToken !== runToken) return
  set({ suggestions, loading: false })
}

export const usePlanStore = create<PlanState>((set, get) => ({
  plan: createPlan('わたしの旅', '20260627'),
  legs: [],
  metrics: { totalCo2g: 0, totalDistanceM: 0, totalDurationSecs: 0, hasUnknownCo2: false },
  suggestions: [],
  loading: false,
  addStop: (stop) => recompute(set, addStop(get().plan, stop)),
  removeStop: (stopId) => recompute(set, removeStop(get().plan, stopId)),
  reorder: (from, to) => recompute(set, reorderStops(get().plan, from, to)),
  applySuggestion: (s) => recompute(set, s.apply(get().plan)),
}))
