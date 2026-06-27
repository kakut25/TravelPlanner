import type { Plan, Leg } from '../domain/types'
import type { Co2Model } from '../co2/model'
import type { PlanMetrics } from '../domain/metrics'

export interface PlanContext {
  co2: Co2Model
  legs: Leg[]
  metrics: PlanMetrics
}

export interface Suggestion {
  id: string
  strategyId: string
  title: string
  rationale: string
  apply(plan: Plan): Plan
  estimatedDelta: { co2g: number; durationSecs: number; distanceM: number }
}

export interface SuggestionStrategy {
  id: string
  /** 同期戦略も Promise を返してよい（registry が一律 await する）。 */
  generate(plan: Plan, ctx: PlanContext): Suggestion[] | Promise<Suggestion[]>
}
