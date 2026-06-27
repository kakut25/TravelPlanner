import type { Plan } from '../domain/types'
import type { Suggestion, SuggestionStrategy, PlanContext } from './strategy'
import { reorderStrategy } from './reorder'
import { llmStrategy } from './llm'

const STRATEGIES: SuggestionStrategy[] = [reorderStrategy, llmStrategy]

/**
 * 登録済み戦略を全実行し、CO2 削減効果（小さいほど良い）の順に並べる。
 * 1 つの戦略が失敗（LLM のネットワークエラー等）しても他の提案は返す。
 */
export async function runStrategies(plan: Plan, ctx: PlanContext): Promise<Suggestion[]> {
  const results = await Promise.all(
    STRATEGIES.map(async (s) => {
      try {
        return await s.generate(plan, ctx)
      } catch {
        return [] as Suggestion[]
      }
    }),
  )
  return results.flat().sort((a, b) => a.estimatedDelta.co2g - b.estimatedDelta.co2g)
}
