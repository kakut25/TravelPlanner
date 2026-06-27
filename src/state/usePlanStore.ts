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

async function recompute(set: Setter, plan: Plan) {
  set({ plan, loading: true })
  const legs = await deriveLegs(plan.stops, fetchJourneys, co2)
  const metrics = computeMetrics(legs)
  const suggestions = runStrategies(plan, { co2 })
  set({ legs, metrics, suggestions, loading: false })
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
