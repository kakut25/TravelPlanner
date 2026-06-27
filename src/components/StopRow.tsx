import type { Stop, Leg, Segment, Mode } from '../domain/types'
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

/** 区間を代表する1本（最も乗車時間が長いセグメント）を返す。乗換の詳細は乗換回数で補う。 */
function primarySegment(leg: Leg): Segment | undefined {
  if (leg.segments.length === 0) return undefined
  return leg.segments.reduce((a, b) => (b.durationSecs > a.durationSecs ? b : a))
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
      {leg &&
        (() => {
          const primary = primarySegment(leg)
          return (
            <div className="leg">
              {primary && (
                <span className="seg">
                  {MODE_ICON[primary.mode]} {primary.routeName ?? primary.mode}
                </span>
              )}
              {leg.transferCount > 0 && (
                <span className="transfer">乗換{leg.transferCount}回</span>
              )}
              <span className="leg-meta">
                {secsToDuration(leg.durationSecs)} / {(leg.distanceM / 1000).toFixed(1)}km /{' '}
                {leg.co2g === undefined ? 'CO2不明' : `${Math.round(leg.co2g)}g`}
              </span>
            </div>
          )
        })()}
    </div>
  )
}
