import type { Plan } from '../domain/types'
import type { Suggestion, SuggestionStrategy, PlanContext } from './strategy'
import { reorderStrategy } from './reorder'

const STRATEGIES: SuggestionStrategy[] = [reorderStrategy]

/** 登録済み戦略を全実行し、CO2 削減効果（小さいほど良い）の順に並べる。 */
export function runStrategies(plan: Plan, ctx: PlanContext): Suggestion[] {
  return STRATEGIES.flatMap((s) => s.generate(plan, ctx)).sort(
    (a, b) => a.estimatedDelta.co2g - b.estimatedDelta.co2g,
  )
}
