import { usePlanStore } from '../state/usePlanStore'

export function SuggestionsPanel() {
  const { suggestions, applySuggestion } = usePlanStore()
  return (
    <aside className="suggestions-panel">
      <h2>改善提案</h2>
      {suggestions.length === 0 && <p className="empty">提案はありません</p>}
      {suggestions.map((s) => (
        <div key={s.id} className="suggestion-card">
          <div className="title">{s.title}</div>
          <div className="rationale">{s.rationale}</div>
          <div className="delta">
            {s.estimatedDelta.co2g < 0
              ? `−${Math.round(-s.estimatedDelta.co2g)}g`
              : `+${Math.round(s.estimatedDelta.co2g)}g`}
            {' / '}
            {(s.estimatedDelta.distanceM / 1000).toFixed(1)}km
          </div>
          <button onClick={() => applySuggestion(s)}>適用</button>
        </div>
      ))}
    </aside>
  )
}
