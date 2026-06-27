import type { Stop, Leg, Mode } from '../domain/types'
import { secsToDuration } from '../utils/time'

const MODE_ICON: Record<Mode, string> = {
  rail: '🚆',
  subway: '🚇',
  tram: '🚊',
  bus: '🚌',
  ferry: '⛴️',
  air: '✈️',
  walk: '🚶',
  transfer: '🔁',
}

export function StopRow({
  stop,
  leg,
  onRemove,
}: {
  stop: Stop
  leg?: Leg
  onRemove: () => void
}) {
  return (
    <div className="stop-row">
      <div className="stop">
        <span className="dot">○</span>
        <span className="name">{stop.place.name}</span>
        <span className="dwell">滞在{stop.dwellMins}分</span>
        <button className="remove" onClick={onRemove}>
          ×
        </button>
      </div>
      {leg && (
        <div className="leg">
          {leg.segments.map((s, i) => (
            <span key={i} className="seg">
              {MODE_ICON[s.mode]} {s.routeName ?? s.mode}
            </span>
          ))}
          <span className="leg-meta">
            {secsToDuration(leg.durationSecs)} / {(leg.distanceM / 1000).toFixed(1)}km /{' '}
            {leg.co2g === undefined ? 'CO2不明' : `${Math.round(leg.co2g)}g`}
          </span>
        </div>
      )}
    </div>
  )
}
