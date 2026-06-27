import { usePlanStore } from '../state/usePlanStore'
import { PlaceSearch } from './PlaceSearch'
import { StopRow } from './StopRow'
import type { Place } from '../domain/types'

export function PlanEditor() {
  const { plan, legs, addStop, removeStop, reorder } = usePlanStore()

  function handleSelect(p: Place) {
    addStop({ id: `${p.id}-${plan.stops.length}`, place: p, dwellMins: 60 })
  }

  return (
    <section className="plan-editor">
      <h2>プラン</h2>
      {plan.stops.map((stop, i) => (
        <div key={stop.id} className="stop-block">
          <StopRow stop={stop} leg={legs[i]} onRemove={() => removeStop(stop.id)} />
          <div className="reorder">
            {i > 0 && <button onClick={() => reorder(i, i - 1)}>↑</button>}
            {i < plan.stops.length - 1 && <button onClick={() => reorder(i, i + 1)}>↓</button>}
          </div>
        </div>
      ))}
      <PlaceSearch onSelect={handleSelect} />
    </section>
  )
}
