const DAY = 86400

/** サービス日 0:00 からの秒数を "H:MM" に変換（86400 超・負値も巡回させる）。 */
export function secsToClock(secs: number): string {
  const minutesInDay = DAY / 60
  const m = ((Math.floor(secs / 60) % minutesInDay) + minutesInDay) % minutesInDay
  const h = Math.floor(m / 60)
  const mm = String(m % 60).padStart(2, '0')
  return `${h}:${mm}`
}

/** 秒数を所要時間表記 "N時間M分" / "M分" に変換。 */
export function secsToDuration(secs: number): string {
  const total = Math.max(0, Math.round(secs / 60))
  const h = Math.floor(total / 60)
  const m = total % 60
  return h > 0 ? `${h}時間${m}分` : `${m}分`
}
