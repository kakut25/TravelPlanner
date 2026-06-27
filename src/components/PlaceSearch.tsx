import { useState } from 'react'
import type { Place } from '../domain/types'
import { suggestPlaces } from '../api/transit'

export function PlaceSearch({ onSelect }: { onSelect: (p: Place) => void }) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState<Place[]>([])

  async function search(value: string) {
    setQ(value)
    if (value.trim().length < 2) {
      setResults([])
      return
    }
    try {
      setResults(await suggestPlaces(value))
    } catch {
      setResults([])
    }
  }

  return (
    <div className="place-search">
      <input
        value={q}
        placeholder="訪問地を検索（駅・施設）"
        onChange={(e) => search(e.target.value)}
      />
      {results.length > 0 && (
        <ul className="suggestions">
          {results.map((p) => (
            <li key={p.id}>
              <button
                onClick={() => {
                  onSelect(p)
                  setQ('')
                  setResults([])
                }}
              >
                {p.name} <span className="kind">{p.kind}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
