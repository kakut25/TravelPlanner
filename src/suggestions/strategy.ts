import type { Plan } from '../domain/types'
import type { Co2Model } from '../co2/model'

export interface PlanContext {
  co2: Co2Model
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
  generate(plan: Plan, ctx: PlanContext): Suggestion[]
}
