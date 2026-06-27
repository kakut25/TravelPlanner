import { create } from 'zustand'
import type { Plan, Stop, Leg } from '../domain/types'
import { createPlan, addStop, removeStop, reorderStops, deriveLegs } from '../domain/plan'
import { computeMetrics, type PlanMetrics } from '../domain/metrics'
import { createEmissionModel } from '../co2/emissionModel'
import { fetchJourneys } from '../api/transit'

const co2 = createEmissionModel()

interface PlanState {
  plan: Plan
  legs: Leg[]
  metrics: PlanMetrics
  loading: boolean
  addStop: (stop: Stop) => void
  removeStop: (stopId: string) => void
  reorder: (from: number, to: number) => void
}

type Setter = (partial: Partial<PlanState>) => void

let runToken = 0

async function recompute(set: Setter, plan: Plan) {
  const myToken = ++runToken
  set({ plan, loading: true })
  const legs = await deriveLegs(plan.stops, fetchJourneys, co2)
  if (myToken !== runToken) return
  const metrics = computeMetrics(legs)
  set({ legs, metrics, loading: false })
}

export const usePlanStore = create<PlanState>((set, get) => ({
  plan: createPlan('わたしの旅', '20260627'),
  legs: [],
  metrics: { totalCo2g: 0, totalDistanceM: 0, totalDurationSecs: 0, hasUnknownCo2: false },
  loading: false,
  addStop: (stop) => recompute(set, addStop(get().plan, stop)),
  removeStop: (stopId) => recompute(set, removeStop(get().plan, stopId)),
  reorder: (from, to) => recompute(set, reorderStops(get().plan, from, to)),
}))
