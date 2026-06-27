import { usePlanStore } from '../state/usePlanStore'
import { secsToDuration } from '../utils/time'

export function MetricsBar() {
  const { metrics, loading } = usePlanStore()
  return (
    <header className="metrics-bar">
      <h1>EcoTrip Planner</h1>
      <div className="metrics">
        {loading && <span className="metric loading">計算中…</span>}
        <span className="metric co2">
          総CO2 {Math.round(metrics.totalCo2g)}g{metrics.hasUnknownCo2 ? '（一部不明）' : ''}
        </span>
        <span className="metric">{secsToDuration(metrics.totalDurationSecs)}</span>
        <span className="metric">{(metrics.totalDistanceM / 1000).toFixed(1)}km</span>
      </div>
    </header>
  )
}
