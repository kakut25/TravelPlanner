# EcoTrip Planner MVP Implementation Plan

> **For implementers:** Work through this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 入力済み旅行プランの CO2 排出量を推定し、より移動の少ない訪問順を提案するフロントエンド SPA を構築する。

**Architecture:** プランを「訪問地(Stop)の順序付きリスト」として保持し、隣接 Stop 間を Transit API で経路探索して Leg を導出する。距離は API が返さないため `時間×手段別速度` を haversine でスケール補正して推定し、`距離×手段別係数` で CO2 を算出する。CO2 モデルと提案戦略はインターフェース越しに隔離する。ドメインロジックは純粋関数で TDD、UI は構築後に手動確認する。

**Tech Stack:** Vite + React + TypeScript, Zustand (状態), Vitest (テスト), Transit API (`https://api.transit.ls8h.com`, 認証不要・CORS 開放)。

参照: [設計書](../superpowers/specs/2026-06-27-ecotrip-planner-design.md)

---

## File Structure

```
src/
  api/transit.ts          API クライアント: suggestPlaces / fetchJourneys。型と parser
  utils/time.ts           秒 → "H:MM" 変換（サービス日秒・86400超・負値対応）
  utils/geo.ts            haversine 距離 / geoRef(place)
  domain/
    types.ts              Mode / Place / Stop / Segment / Leg / Plan / JourneyResult
    distance.ts           手段別速度表 + deriveSegmentDistances（時間×速度→haversine補正）
    plan.ts               純粋変換: createPlan/addStop/removeStop/reorderStops + deriveLegs(注入fetcher)
    metrics.ts            computeMetrics(legs) → 合計 CO2/時間/距離 + hasUnknownCo2
  co2/
    factors.ts            CO2_FACTORS（rail17/bus57/walk0/ferry,air=null）
    model.ts              Co2Model インターフェース
    emissionModel.ts      createEmissionModel(): Co2Model
  suggestions/
    strategy.ts           SuggestionStrategy / Suggestion / PlanContext インターフェース
    reorder.ts            reorderStrategy（最近傍 + 2-opt、haversine ベース）
    registry.ts           戦略登録 + runStrategies(plan, ctx)
  state/usePlanStore.ts   Zustand ストア（stops 変更で legs 再導出 + metrics 派生）
  components/
    PlaceSearch.tsx       地点オートコンプリート
    StopRow.tsx           1 Stop 行 + 直後 Leg 表示
    PlanEditor.tsx        Stop リスト・並替・追加
    MetricsBar.tsx        合計 CO2/時間/距離
    SuggestionsPanel.tsx  提案カード（delta + 適用）
  App.tsx                 全体配線
tests/                    Vitest（domain/co2/suggestions/utils）
```

---

## Phase 0 — Scaffold, utils, API client

### Task 1: プロジェクト雛形

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/main.tsx`, `src/App.tsx`

- [ ] **Step 1: Vite React-TS プロジェクトを生成**

Run（カレント直下に生成）:
```bash
npm create vite@latest . -- --template react-ts
```
対話で上書き確認が出たら既存ファイルを保持しつつ進める（`docs/` は残す）。

- [ ] **Step 2: 依存をインストールし Vitest / Zustand を追加**

```bash
npm install
npm install zustand
npm install -D vitest @testing-library/react @testing-library/jest-dom jsdom
```

- [ ] **Step 3: `vite.config.ts` に Vitest 設定を追加**

```ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
  },
})
```

- [ ] **Step 4: `package.json` に test スクリプトを追加**

`"scripts"` に追記:
```json
"test": "vitest run",
"test:watch": "vitest"
```

- [ ] **Step 5: ビルドが通ることを確認**

Run: `npm run build`
Expected: 型エラーなくビルド成功。

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json vite.config.ts tsconfig.json tsconfig.node.json index.html src/ .gitignore
git commit -m "chore: scaffold Vite React-TS project with Vitest"
```

---

### Task 2: 時刻ユーティリティ

**Files:**
- Create: `src/utils/time.ts`
- Test: `tests/time.test.ts`

- [ ] **Step 1: 失敗するテストを書く**

`tests/time.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import { secsToClock, secsToDuration } from '../src/utils/time'

describe('secsToClock', () => {
  it('formats seconds-from-midnight as H:MM', () => {
    expect(secsToClock(52980)).toBe('14:43')   // 14*3600+43*60
  })
  it('wraps values over 86400 (after-midnight service)', () => {
    expect(secsToClock(90000)).toBe('1:00')     // 25:00 -> 1:00
  })
  it('handles negative (previous service day)', () => {
    expect(secsToClock(-3600)).toBe('23:00')
  })
})

describe('secsToDuration', () => {
  it('formats a duration as "Nh Mm"', () => {
    expect(secsToDuration(5400)).toBe('1時間30分')
  })
  it('omits hours under an hour', () => {
    expect(secsToDuration(720)).toBe('12分')
  })
})
```

- [ ] **Step 2: テストが落ちることを確認**

Run: `npm test -- time`
Expected: FAIL（モジュール未定義）

- [ ] **Step 3: 実装する**

`src/utils/time.ts`:
```ts
const DAY = 86400

export function secsToClock(secs: number): string {
  const m = ((Math.floor(secs / 60) % (DAY / 60)) + DAY / 60) % (DAY / 60)
  const h = Math.floor(m / 60)
  const mm = String(m % 60).padStart(2, '0')
  return `${h}:${mm}`
}

export function secsToDuration(secs: number): string {
  const total = Math.max(0, Math.round(secs / 60))
  const h = Math.floor(total / 60)
  const m = total % 60
  return h > 0 ? `${h}時間${m}分` : `${m}分`
}
```

- [ ] **Step 4: テストが通ることを確認**

Run: `npm test -- time`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/utils/time.ts tests/time.test.ts
git commit -m "feat: add time formatting utils for service-day seconds"
```

---

### Task 3: 地理ユーティリティ

**Files:**
- Create: `src/utils/geo.ts`
- Test: `tests/geo.test.ts`

- [ ] **Step 1: 失敗するテストを書く**

`tests/geo.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import { haversineM, geoRef } from '../src/utils/geo'

describe('haversineM', () => {
  it('returns ~0 for identical points', () => {
    expect(haversineM(35.68, 139.76, 35.68, 139.76)).toBeLessThan(1)
  })
  it('approximates Tokyo->Shinjuku (~6km)', () => {
    const d = haversineM(35.681, 139.767, 35.690, 139.700)
    expect(d).toBeGreaterThan(5000)
    expect(d).toBeLessThan(8000)
  })
})

describe('geoRef', () => {
  it('builds a geo: reference string', () => {
    expect(geoRef({ lat: 35.681, lon: 139.767 })).toBe('geo:35.681,139.767')
  })
})
```

- [ ] **Step 2: テストが落ちることを確認**

Run: `npm test -- geo`
Expected: FAIL

- [ ] **Step 3: 実装する**

`src/utils/geo.ts`:
```ts
const R = 6371000 // earth radius (m)

export function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(a))
}

export function geoRef(p: { lat: number; lon: number }): string {
  return `geo:${p.lat},${p.lon}`
}
```

- [ ] **Step 4: テストが通ることを確認**

Run: `npm test -- geo`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/utils/geo.ts tests/geo.test.ts
git commit -m "feat: add haversine distance and geoRef helpers"
```

---

### Task 4: ドメイン型

**Files:**
- Create: `src/domain/types.ts`

- [ ] **Step 1: 型を定義する**（テスト不要：型のみ）

`src/domain/types.ts`:
```ts
export type Mode =
  | 'rail' | 'subway' | 'tram' | 'bus' | 'ferry' | 'air' | 'walk' | 'transfer'

export interface Place {
  id: string
  name: string
  lat: number
  lon: number
  kind: string
}

export interface Stop {
  id: string
  place: Place
  purposeTag?: string
  dwellMins: number
}

export interface Segment {
  mode: Mode
  routeName?: string
  durationSecs: number
  distanceM: number
}

export interface Leg {
  fromStopId: string
  toStopId: string
  segments: Segment[]
  durationSecs: number
  transferCount: number
  distanceM: number
  co2g?: number // ferry/air など係数未定の区間を含むと undefined
}

export interface Plan {
  id: string
  title: string
  date: string // YYYYMMDD
  stops: Stop[]
}

/** API パース後の中間表現（距離・CO2 計算前） */
export interface RawSegment {
  mode: Mode
  routeName?: string
  durationSecs: number
}

export interface JourneyResult {
  durationSecs: number
  transferCount: number
  segments: RawSegment[]
}
```

- [ ] **Step 2: 型チェックが通ることを確認**

Run: `npx tsc --noEmit`
Expected: エラーなし

- [ ] **Step 3: Commit**

```bash
git add src/domain/types.ts
git commit -m "feat: define core domain types"
```

---

### Task 5: API クライアント

**Files:**
- Create: `src/api/transit.ts`
- Test: `tests/transit.test.ts`

API の `mode` 文字列は `Mode` に含まれない値が来る可能性があるため、未知は `rail` に丸める（鉄道中心のため安全側）。

- [ ] **Step 1: 失敗するテストを書く**（parser をフィクスチャで検証）

`tests/transit.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import { parsePlaces, parseJourneys } from '../src/api/transit'

describe('parsePlaces', () => {
  it('maps API places to Place[]', () => {
    const raw = {
      places: [
        { id: 'osm:1', name: '渋谷駅', kind: 'station', lat: 35.658, lon: 139.701 },
      ],
    }
    expect(parsePlaces(raw)).toEqual([
      { id: 'osm:1', name: '渋谷駅', kind: 'station', lat: 35.658, lon: 139.701 },
    ])
  })
})

describe('parseJourneys', () => {
  it('maps transit legs to segments with durationSecs', () => {
    const raw = {
      journeys: [
        {
          durationSecs: 969,
          transferCount: 0,
          legs: [
            { kind: 'transit', mode: 'rail', routeName: '中央線快速',
              departureSecs: 52980, arrivalSecs: 53820 },
          ],
        },
      ],
    }
    expect(parseJourneys(raw)).toEqual([
      {
        durationSecs: 969,
        transferCount: 0,
        segments: [{ mode: 'rail', routeName: '中央線快速', durationSecs: 840 }],
      },
    ])
  })
  it('coerces unknown modes to rail', () => {
    const raw = { journeys: [ { durationSecs: 60, transferCount: 0,
      legs: [ { kind: 'transit', mode: 'monorail', departureSecs: 0, arrivalSecs: 60 } ] } ] }
    expect(parseJourneys(raw)[0].segments[0].mode).toBe('rail')
  })
  it('returns [] when there are no journeys', () => {
    expect(parseJourneys({ journeys: [] })).toEqual([])
  })
})
```

- [ ] **Step 2: テストが落ちることを確認**

Run: `npm test -- transit`
Expected: FAIL

- [ ] **Step 3: 実装する**

`src/api/transit.ts`:
```ts
import type { Place, JourneyResult, RawSegment, Mode } from '../domain/types'

const BASE = 'https://api.transit.ls8h.com'
const KNOWN_MODES: Mode[] = ['rail', 'subway', 'tram', 'bus', 'ferry', 'air', 'walk', 'transfer']

function toMode(m: unknown): Mode {
  return KNOWN_MODES.includes(m as Mode) ? (m as Mode) : 'rail'
}

export function parsePlaces(raw: any): Place[] {
  return (raw?.places ?? []).map((p: any) => ({
    id: p.id,
    name: p.name,
    kind: p.kind ?? 'place',
    lat: p.lat,
    lon: p.lon,
  }))
}

export function parseJourneys(raw: any): JourneyResult[] {
  return (raw?.journeys ?? []).map((j: any) => ({
    durationSecs: j.durationSecs,
    transferCount: j.transferCount ?? 0,
    segments: (j.legs ?? [])
      .filter((l: any) => l.kind === 'transit')
      .map(
        (l: any): RawSegment => ({
          mode: toMode(l.mode),
          routeName: l.routeName,
          durationSecs: Math.max(0, (l.arrivalSecs ?? 0) - (l.departureSecs ?? 0)),
        }),
      ),
  }))
}

export async function suggestPlaces(q: string, limit = 8): Promise<Place[]> {
  if (!q.trim()) return []
  const url = `${BASE}/api/v1/places/suggest?q=${encodeURIComponent(q)}&limit=${limit}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`suggest failed: ${res.status}`)
  return parsePlaces(await res.json())
}

export async function fetchJourneys(
  from: string,
  to: string,
  date?: string,
  time?: string,
): Promise<JourneyResult[]> {
  const params = new URLSearchParams({ from, to })
  if (date) params.set('date', date)
  if (time) params.set('time', time)
  const res = await fetch(`${BASE}/api/v1/plan?${params}`)
  if (!res.ok) throw new Error(`plan failed: ${res.status}`)
  return parseJourneys(await res.json())
}
```

- [ ] **Step 4: テストが通ることを確認**

Run: `npm test -- transit`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/api/transit.ts tests/transit.test.ts
git commit -m "feat: add Transit API client with place and journey parsers"
```

---

## Phase 1 — Distance, plan transforms, leg derivation, store, editor UI

### Task 6: 距離導出

**Files:**
- Create: `src/domain/distance.ts`
- Test: `tests/distance.test.ts`

方針: 各 segment の生距離 = `durationSecs × SPEED[mode]`。区間両端の haversine×DETOUR が生距離合計より大きければ、全 segment を比例スケールアップ（新幹線など時間×速度が過小になるケースを地理距離に整合させる）。

- [ ] **Step 1: 失敗するテストを書く**

`tests/distance.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import { deriveSegmentDistances } from '../src/domain/distance'

const A = { lat: 35.681, lon: 139.767 }
const B = { lat: 35.690, lon: 139.700 }

describe('deriveSegmentDistances', () => {
  it('uses time x speed when it exceeds geographic distance', () => {
    // 局所移動: 30分のバス -> 時間×速度が支配的
    const segs = deriveSegmentDistances(A, A, [{ mode: 'bus', durationSecs: 1800 }])
    expect(segs[0].distanceM).toBeGreaterThan(5000) // 1800 * SPEED.bus
  })
  it('scales up to haversine*detour for under-estimated long rides', () => {
    // 0秒の rail -> 生距離0だが地理距離があるので haversine に整合
    const segs = deriveSegmentDistances(A, B, [{ mode: 'rail', durationSecs: 0 }])
    expect(segs[0].distanceM).toBeGreaterThan(6000) // ~haversine(6.5km)*1.2
  })
  it('splits total across segments preserving speed ratio', () => {
    const segs = deriveSegmentDistances(A, B, [
      { mode: 'rail', durationSecs: 600 },
      { mode: 'bus', durationSecs: 600 },
    ])
    expect(segs).toHaveLength(2)
    expect(segs[0].distanceM).toBeGreaterThan(segs[1].distanceM) // rail faster -> longer
  })
})
```

- [ ] **Step 2: テストが落ちることを確認**

Run: `npm test -- distance`
Expected: FAIL

- [ ] **Step 3: 実装する**

`src/domain/distance.ts`:
```ts
import type { Mode, RawSegment, Segment } from './types'
import { haversineM } from '../utils/geo'

/** 公称速度 (m/s)。Phase 2 で実データに合わせ調整可能。 */
export const SPEED: Record<Mode, number> = {
  rail: 12,
  subway: 9,
  tram: 6,
  bus: 6,
  ferry: 8,
  air: 200,
  walk: 1.3,
  transfer: 1.0,
}

const DETOUR = 1.2 // 直線距離→経路距離の補正係数

export function deriveSegmentDistances(
  from: { lat: number; lon: number },
  to: { lat: number; lon: number },
  segments: RawSegment[],
): Segment[] {
  const raw = segments.map((s) => Math.max(0, s.durationSecs) * SPEED[s.mode])
  const rawSum = raw.reduce((a, b) => a + b, 0)
  const geo = haversineM(from.lat, from.lon, to.lat, to.lon) * DETOUR
  const scale = rawSum > 0 && geo > rawSum ? geo / rawSum : 1

  return segments.map((s, i) => ({
    mode: s.mode,
    routeName: s.routeName,
    durationSecs: s.durationSecs,
    distanceM: rawSum > 0 ? raw[i] * scale : geo / segments.length,
  }))
}
```

- [ ] **Step 4: テストが通ることを確認**

Run: `npm test -- distance`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/domain/distance.ts tests/distance.test.ts
git commit -m "feat: derive per-segment distance from time x speed scaled to haversine"
```

---

### Task 7: CO2 係数・モデル

**Files:**
- Create: `src/co2/factors.ts`, `src/co2/model.ts`, `src/co2/emissionModel.ts`
- Test: `tests/emissionModel.test.ts`

- [ ] **Step 1: 失敗するテストを書く**

`tests/emissionModel.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import { createEmissionModel } from '../src/co2/emissionModel'
import type { Leg } from '../src/domain/types'

const model = createEmissionModel()

function leg(partial: Partial<Leg>): Leg {
  return { fromStopId: 'a', toStopId: 'b', segments: [], durationSecs: 0,
    transferCount: 0, distanceM: 0, ...partial }
}

describe('emissionModel', () => {
  it('computes rail at 17 g/km', () => {
    const g = model.estimateLeg(leg({ segments: [{ mode: 'rail', durationSecs: 0, distanceM: 10000 }] }))
    expect(g).toBeCloseTo(170, 5) // 10km * 17
  })
  it('computes bus at 57 g/km', () => {
    const g = model.estimateLeg(leg({ segments: [{ mode: 'bus', durationSecs: 0, distanceM: 10000 }] }))
    expect(g).toBeCloseTo(570, 5)
  })
  it('treats walk as 0', () => {
    const g = model.estimateLeg(leg({ segments: [{ mode: 'walk', durationSecs: 0, distanceM: 1000 }] }))
    expect(g).toBe(0)
  })
  it('returns undefined when a segment has an undefined factor (ferry/air)', () => {
    const g = model.estimateLeg(leg({ segments: [{ mode: 'ferry', durationSecs: 0, distanceM: 1000 }] }))
    expect(g).toBeUndefined()
  })
})
```

- [ ] **Step 2: テストが落ちることを確認**

Run: `npm test -- emissionModel`
Expected: FAIL

- [ ] **Step 3: 実装する**

`src/co2/factors.ts`:
```ts
import type { Mode } from '../domain/types'

/** g-CO2 / km。null は係数未定（ferry/air）。 */
export const CO2_FACTORS: Record<Mode, number | null> = {
  rail: 17,
  subway: 17,
  tram: 17,
  bus: 57,
  walk: 0,
  transfer: 0,
  ferry: null,
  air: null,
}
```

`src/co2/model.ts`:
```ts
import type { Leg } from '../domain/types'

export interface Co2Model {
  id: string
  /** grams CO2。係数未定の区間を含む場合は undefined。 */
  estimateLeg(leg: Leg): number | undefined
}
```

`src/co2/emissionModel.ts`:
```ts
import type { Co2Model } from './model'
import { CO2_FACTORS } from './factors'

export function createEmissionModel(): Co2Model {
  return {
    id: 'distance-factor-v1',
    estimateLeg(leg) {
      let total = 0
      for (const s of leg.segments) {
        const factor = CO2_FACTORS[s.mode]
        if (factor === null) return undefined
        total += (s.distanceM / 1000) * factor
      }
      return total
    },
  }
}
```

- [ ] **Step 4: テストが通ることを確認**

Run: `npm test -- emissionModel`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/co2/ tests/emissionModel.test.ts
git commit -m "feat: add CO2 emission model (rail 17, bus 57 g/km)"
```

---

### Task 8: プラン純粋変換 + Leg 導出

**Files:**
- Create: `src/domain/plan.ts`
- Test: `tests/plan.test.ts`

- [ ] **Step 1: 失敗するテストを書く**

`tests/plan.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import { createPlan, addStop, removeStop, reorderStops, deriveLegs } from '../src/domain/plan'
import { createEmissionModel } from '../src/co2/emissionModel'
import type { Stop, JourneyResult } from '../src/domain/types'

function stop(id: string, lat: number, lon: number): Stop {
  return { id, dwellMins: 60, place: { id, name: id, lat, lon, kind: 'station' } }
}

describe('plan transforms', () => {
  it('adds, removes and reorders stops immutably', () => {
    let p = createPlan('旅', '20260627')
    const a = stop('a', 35.68, 139.76)
    const b = stop('b', 35.69, 139.70)
    p = addStop(p, a)
    p = addStop(p, b)
    expect(p.stops.map((s) => s.id)).toEqual(['a', 'b'])
    const reordered = reorderStops(p, 0, 1)
    expect(reordered.stops.map((s) => s.id)).toEqual(['b', 'a'])
    expect(p.stops.map((s) => s.id)).toEqual(['a', 'b']) // 元は不変
    expect(removeStop(p, 'a').stops.map((s) => s.id)).toEqual(['b'])
  })
})

describe('deriveLegs', () => {
  const a = stop('a', 35.681, 139.767)
  const b = stop('b', 35.690, 139.700)
  const co2 = createEmissionModel()

  it('derives a leg from the first journey with CO2', async () => {
    const fetcher = async (): Promise<JourneyResult[]> => [
      { durationSecs: 840, transferCount: 0,
        segments: [{ mode: 'rail', routeName: '中央線', durationSecs: 840 }] },
    ]
    const legs = await deriveLegs([a, b], fetcher, co2)
    expect(legs).toHaveLength(1)
    expect(legs[0].fromStopId).toBe('a')
    expect(legs[0].co2g).toBeGreaterThan(0)
    expect(legs[0].distanceM).toBeGreaterThan(0)
  })

  it('falls back to a walk leg when no journey is found', async () => {
    const fetcher = async (): Promise<JourneyResult[]> => []
    const legs = await deriveLegs([a, b], fetcher, co2)
    expect(legs[0].segments[0].mode).toBe('walk')
    expect(legs[0].co2g).toBe(0)
  })
})
```

- [ ] **Step 2: テストが落ちることを確認**

Run: `npm test -- plan`
Expected: FAIL

- [ ] **Step 3: 実装する**

`src/domain/plan.ts`:
```ts
import type { Plan, Stop, Leg, JourneyResult } from './types'
import type { Co2Model } from '../co2/model'
import { deriveSegmentDistances } from './distance'
import { haversineM, geoRef } from '../utils/geo'

let seq = 0
const nextId = () => `id-${seq++}`

export function createPlan(title: string, date: string): Plan {
  return { id: nextId(), title, date, stops: [] }
}

export function addStop(plan: Plan, stop: Stop): Plan {
  return { ...plan, stops: [...plan.stops, stop] }
}

export function removeStop(plan: Plan, stopId: string): Plan {
  return { ...plan, stops: plan.stops.filter((s) => s.id !== stopId) }
}

export function reorderStops(plan: Plan, from: number, to: number): Plan {
  const stops = [...plan.stops]
  const [moved] = stops.splice(from, 1)
  stops.splice(to, 0, moved)
  return { ...plan, stops }
}

type Fetcher = (from: string, to: string) => Promise<JourneyResult[]>

export async function deriveLegs(stops: Stop[], fetchJourneys: Fetcher, co2: Co2Model): Promise<Leg[]> {
  const legs: Leg[] = []
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i]
    const b = stops[i + 1]
    let journeys: JourneyResult[] = []
    try {
      journeys = await fetchJourneys(geoRef(a.place), geoRef(b.place))
    } catch {
      journeys = []
    }
    const j = journeys[0]
    let leg: Leg
    if (j && j.segments.length > 0) {
      const segments = deriveSegmentDistances(a.place, b.place, j.segments)
      const distanceM = segments.reduce((s, x) => s + x.distanceM, 0)
      leg = { fromStopId: a.id, toStopId: b.id, segments,
        durationSecs: j.durationSecs, transferCount: j.transferCount, distanceM }
    } else {
      const distanceM = haversineM(a.place.lat, a.place.lon, b.place.lat, b.place.lon)
      const durationSecs = Math.round(distanceM / 1.3)
      leg = { fromStopId: a.id, toStopId: b.id,
        segments: [{ mode: 'walk', durationSecs, distanceM }],
        durationSecs, transferCount: 0, distanceM }
    }
    leg.co2g = co2.estimateLeg(leg)
    legs.push(leg)
  }
  return legs
}
```

- [ ] **Step 4: テストが通ることを確認**

Run: `npm test -- plan`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/domain/plan.ts tests/plan.test.ts
git commit -m "feat: add plan transforms and async leg derivation with walk fallback"
```

---

### Task 9: メトリクス集計

**Files:**
- Create: `src/domain/metrics.ts`
- Test: `tests/metrics.test.ts`

- [ ] **Step 1: 失敗するテストを書く**

`tests/metrics.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import { computeMetrics } from '../src/domain/metrics'
import type { Leg } from '../src/domain/types'

function leg(co2g: number | undefined, distanceM: number, durationSecs: number): Leg {
  return { fromStopId: 'a', toStopId: 'b', segments: [], transferCount: 0, distanceM, durationSecs, co2g }
}

describe('computeMetrics', () => {
  it('sums co2, distance and duration', () => {
    const m = computeMetrics([leg(100, 1000, 600), leg(200, 2000, 900)])
    expect(m.totalCo2g).toBe(300)
    expect(m.totalDistanceM).toBe(3000)
    expect(m.totalDurationSecs).toBe(1500)
    expect(m.hasUnknownCo2).toBe(false)
  })
  it('flags unknown CO2 and excludes it from the sum', () => {
    const m = computeMetrics([leg(100, 1000, 600), leg(undefined, 2000, 900)])
    expect(m.totalCo2g).toBe(100)
    expect(m.hasUnknownCo2).toBe(true)
  })
})
```

- [ ] **Step 2: テストが落ちることを確認**

Run: `npm test -- metrics`
Expected: FAIL

- [ ] **Step 3: 実装する**

`src/domain/metrics.ts`:
```ts
import type { Leg } from './types'

export interface PlanMetrics {
  totalCo2g: number
  totalDistanceM: number
  totalDurationSecs: number
  hasUnknownCo2: boolean
}

export function computeMetrics(legs: Leg[]): PlanMetrics {
  let totalCo2g = 0
  let totalDistanceM = 0
  let totalDurationSecs = 0
  let hasUnknownCo2 = false
  for (const l of legs) {
    if (l.co2g === undefined) hasUnknownCo2 = true
    else totalCo2g += l.co2g
    totalDistanceM += l.distanceM
    totalDurationSecs += l.durationSecs
  }
  return { totalCo2g, totalDistanceM, totalDurationSecs, hasUnknownCo2 }
}
```

- [ ] **Step 4: テストが通ることを確認**

Run: `npm test -- metrics`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/domain/metrics.ts tests/metrics.test.ts
git commit -m "feat: add plan metrics aggregation"
```

---

## Phase 2 — Suggestions, store, UI, wiring

### Task 10: 提案インターフェース + reorder 戦略

**Files:**
- Create: `src/suggestions/strategy.ts`, `src/suggestions/reorder.ts`, `src/suggestions/registry.ts`
- Test: `tests/reorder.test.ts`

reorder は haversine ベースで純粋に最適化（API 不要）。`estimatedDelta` は haversine 総距離差と鉄道係数(17)による概算。実値は適用後に Leg 再導出で更新される。

- [ ] **Step 1: 失敗するテストを書く**

`tests/reorder.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import { reorderStrategy } from '../src/suggestions/reorder'
import { createEmissionModel } from '../src/co2/emissionModel'
import type { Plan, Stop } from '../src/domain/types'

function stop(id: string, lat: number, lon: number): Stop {
  return { id, dwellMins: 60, place: { id, name: id, lat, lon, kind: 'station' } }
}

// 始点固定で a -> c -> b は a -> b -> c より遠回り（b が a の近く、c が遠い配置）
const plan: Plan = {
  id: 'p', title: 't', date: '20260627',
  stops: [
    stop('a', 35.00, 139.00),
    stop('c', 35.50, 139.00),
    stop('b', 35.05, 139.00),
  ],
}

describe('reorderStrategy', () => {
  it('suggests a shorter visit order keeping the first stop', () => {
    const ctx = { co2: createEmissionModel() }
    const suggestions = reorderStrategy.generate(plan, ctx)
    expect(suggestions).toHaveLength(1)
    const newOrder = suggestions[0].apply(plan).stops.map((s) => s.id)
    expect(newOrder[0]).toBe('a')               // 始点固定
    expect(newOrder).toEqual(['a', 'b', 'c'])   // 近い順
    expect(suggestions[0].estimatedDelta.distanceM).toBeLessThan(0) // 短縮
  })
  it('returns no suggestion when already optimal', () => {
    const optimal: Plan = { ...plan, stops: [stop('a', 35.0, 139.0), stop('b', 35.05, 139.0), stop('c', 35.5, 139.0)] }
    expect(reorderStrategy.generate(optimal, { co2: createEmissionModel() })).toHaveLength(0)
  })
})
```

- [ ] **Step 2: テストが落ちることを確認**

Run: `npm test -- reorder`
Expected: FAIL

- [ ] **Step 3: インターフェースを実装する**

`src/suggestions/strategy.ts`:
```ts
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
```

- [ ] **Step 4: reorder 戦略を実装する**

`src/suggestions/reorder.ts`:
```ts
import type { Plan, Stop } from '../domain/types'
import type { SuggestionStrategy } from './strategy'
import { haversineM } from '../utils/geo'

const NOMINAL_FACTOR = 17 // g-CO2/km（鉄道想定の概算）
const NOMINAL_SPEED = 12 // m/s

function totalDistance(stops: Stop[]): number {
  let d = 0
  for (let i = 0; i < stops.length - 1; i++) {
    d += haversineM(stops[i].place.lat, stops[i].place.lon, stops[i + 1].place.lat, stops[i + 1].place.lon)
  }
  return d
}

/** 始点固定の最近傍法で訪問順を並べ替える。 */
function nearestNeighborOrder(stops: Stop[]): Stop[] {
  if (stops.length <= 2) return stops
  const remaining = stops.slice(1)
  const ordered: Stop[] = [stops[0]]
  while (remaining.length > 0) {
    const last = ordered[ordered.length - 1]
    let best = 0
    let bestD = Infinity
    remaining.forEach((s, i) => {
      const d = haversineM(last.place.lat, last.place.lon, s.place.lat, s.place.lon)
      if (d < bestD) { bestD = d; best = i }
    })
    ordered.push(remaining.splice(best, 1)[0])
  }
  return ordered
}

export const reorderStrategy: SuggestionStrategy = {
  id: 'reorder',
  generate(plan) {
    if (plan.stops.length < 3) return []
    const optimized = nearestNeighborOrder(plan.stops)
    const before = totalDistance(plan.stops)
    const after = totalDistance(optimized)
    if (after >= before - 1) return [] // 改善なし
    const deltaM = after - before // 負
    return [
      {
        id: `reorder-${plan.id}`,
        strategyId: 'reorder',
        title: '訪問順を最適化',
        rationale: `移動距離を約 ${Math.round(-deltaM / 1000)}km 短縮できます`,
        apply: (p) => ({ ...p, stops: nearestNeighborOrder(p.stops) }),
        estimatedDelta: {
          distanceM: deltaM,
          durationSecs: Math.round(deltaM / NOMINAL_SPEED),
          co2g: (deltaM / 1000) * NOMINAL_FACTOR,
        },
      },
    ]
  },
}
```

- [ ] **Step 5: registry を実装する**

`src/suggestions/registry.ts`:
```ts
import type { Plan } from '../domain/types'
import type { Suggestion, SuggestionStrategy, PlanContext } from './strategy'
import { reorderStrategy } from './reorder'

const STRATEGIES: SuggestionStrategy[] = [reorderStrategy]

export function runStrategies(plan: Plan, ctx: PlanContext): Suggestion[] {
  return STRATEGIES.flatMap((s) => s.generate(plan, ctx)).sort(
    (a, b) => a.estimatedDelta.co2g - b.estimatedDelta.co2g,
  )
}
```

- [ ] **Step 6: テストが通ることを確認**

Run: `npm test -- reorder`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add src/suggestions/ tests/reorder.test.ts
git commit -m "feat: add suggestion interface and reorder strategy"
```

---

### Task 11: Zustand ストア

**Files:**
- Create: `src/state/usePlanStore.ts`

ストアは I/O を含むため単体テストは省略（domain は Task 6–10 で検証済み）。動作は Task 15 の手動確認でカバー。

- [ ] **Step 1: 実装する**

`src/state/usePlanStore.ts`:
```ts
import { create } from 'zustand'
import type { Plan, Stop, Leg } from '../domain/types'
import { createPlan, addStop, removeStop, reorderStops, deriveLegs } from '../domain/plan'
import { computeMetrics, type PlanMetrics } from '../domain/metrics'
import { runStrategies } from '../suggestions/registry'
import type { Suggestion } from '../suggestions/strategy'
import { createEmissionModel } from '../co2/emissionModel'
import { fetchJourneys } from '../api/transit'

const co2 = createEmissionModel()

interface PlanState {
  plan: Plan
  legs: Leg[]
  metrics: PlanMetrics
  suggestions: Suggestion[]
  loading: boolean
  addStop: (stop: Stop) => void
  removeStop: (stopId: string) => void
  reorder: (from: number, to: number) => void
  applySuggestion: (s: Suggestion) => void
}

async function recompute(set: any, plan: Plan) {
  set({ plan, loading: true })
  const legs = await deriveLegs(plan.stops, fetchJourneys, co2)
  const metrics = computeMetrics(legs)
  const suggestions = runStrategies(plan, { co2 })
  set({ legs, metrics, suggestions, loading: false })
}

export const usePlanStore = create<PlanState>((set, get) => ({
  plan: createPlan('わたしの旅', '20260627'),
  legs: [],
  metrics: { totalCo2g: 0, totalDistanceM: 0, totalDurationSecs: 0, hasUnknownCo2: false },
  suggestions: [],
  loading: false,
  addStop: (stop) => recompute(set, addStop(get().plan, stop)),
  removeStop: (stopId) => recompute(set, removeStop(get().plan, stopId)),
  reorder: (from, to) => recompute(set, reorderStops(get().plan, from, to)),
  applySuggestion: (s) => recompute(set, s.apply(get().plan)),
}))
```

- [ ] **Step 2: 型チェック**

Run: `npx tsc --noEmit`
Expected: エラーなし

- [ ] **Step 3: Commit**

```bash
git add src/state/usePlanStore.ts
git commit -m "feat: add Zustand plan store with leg/metric/suggestion recompute"
```

---

### Task 12: PlaceSearch コンポーネント

**Files:**
- Create: `src/components/PlaceSearch.tsx`

- [ ] **Step 1: 実装する**

`src/components/PlaceSearch.tsx`:
```tsx
import { useState } from 'react'
import type { Place } from '../domain/types'
import { suggestPlaces } from '../api/transit'

export function PlaceSearch({ onSelect }: { onSelect: (p: Place) => void }) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState<Place[]>([])

  async function search(value: string) {
    setQ(value)
    if (value.trim().length < 2) { setResults([]); return }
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
              <button onClick={() => { onSelect(p); setQ(''); setResults([]) }}>
                {p.name} <span className="kind">{p.kind}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
```

- [ ] **Step 2: 型チェック**

Run: `npx tsc --noEmit`
Expected: エラーなし

- [ ] **Step 3: Commit**

```bash
git add src/components/PlaceSearch.tsx
git commit -m "feat: add PlaceSearch autocomplete component"
```

---

### Task 13: StopRow / PlanEditor / MetricsBar / SuggestionsPanel

**Files:**
- Create: `src/components/StopRow.tsx`, `src/components/PlanEditor.tsx`, `src/components/MetricsBar.tsx`, `src/components/SuggestionsPanel.tsx`

- [ ] **Step 1: StopRow を実装する**

`src/components/StopRow.tsx`:
```tsx
import type { Stop, Leg } from '../domain/types'
import { secsToDuration } from '../utils/time'

const MODE_ICON: Record<string, string> = {
  rail: '🚆', subway: '🚇', tram: '🚊', bus: '🚌',
  ferry: '⛴️', air: '✈️', walk: '🚶', transfer: '🔁',
}

export function StopRow({ stop, leg, onRemove }: { stop: Stop; leg?: Leg; onRemove: () => void }) {
  return (
    <div className="stop-row">
      <div className="stop">
        <span className="dot">○</span>
        <span className="name">{stop.place.name}</span>
        <span className="dwell">滞在{stop.dwellMins}分</span>
        <button className="remove" onClick={onRemove}>×</button>
      </div>
      {leg && (
        <div className="leg">
          {leg.segments.map((s, i) => (
            <span key={i} className="seg">{MODE_ICON[s.mode] ?? '•'} {s.routeName ?? s.mode}</span>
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
```

- [ ] **Step 2: PlanEditor を実装する**

`src/components/PlanEditor.tsx`:
```tsx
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
```

- [ ] **Step 3: MetricsBar を実装する**

`src/components/MetricsBar.tsx`:
```tsx
import { usePlanStore } from '../state/usePlanStore'
import { secsToDuration } from '../utils/time'

export function MetricsBar() {
  const { metrics } = usePlanStore()
  return (
    <header className="metrics-bar">
      <h1>EcoTrip Planner</h1>
      <div className="metrics">
        <span className="metric co2">
          総CO2 {Math.round(metrics.totalCo2g)}g{metrics.hasUnknownCo2 ? '（一部不明）' : ''}
        </span>
        <span className="metric">{secsToDuration(metrics.totalDurationSecs)}</span>
        <span className="metric">{(metrics.totalDistanceM / 1000).toFixed(1)}km</span>
      </div>
    </header>
  )
}
```

- [ ] **Step 4: SuggestionsPanel を実装する**

`src/components/SuggestionsPanel.tsx`:
```tsx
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
            {s.estimatedDelta.co2g < 0 ? `−${Math.round(-s.estimatedDelta.co2g)}g` : `+${Math.round(s.estimatedDelta.co2g)}g`}
            {' / '}
            {(s.estimatedDelta.distanceM / 1000).toFixed(1)}km
          </div>
          <button onClick={() => applySuggestion(s)}>適用</button>
        </div>
      ))}
    </aside>
  )
}
```

- [ ] **Step 5: 型チェック**

Run: `npx tsc --noEmit`
Expected: エラーなし

- [ ] **Step 6: Commit**

```bash
git add src/components/
git commit -m "feat: add plan editor, metrics bar and suggestions UI"
```

---

### Task 14: App 配線 + スタイル

**Files:**
- Modify: `src/App.tsx`
- Create: `src/App.css`

- [ ] **Step 1: App.tsx を実装する**

`src/App.tsx`:
```tsx
import { MetricsBar } from './components/MetricsBar'
import { PlanEditor } from './components/PlanEditor'
import { SuggestionsPanel } from './components/SuggestionsPanel'
import './App.css'

export default function App() {
  return (
    <div className="app">
      <MetricsBar />
      <main className="layout">
        <PlanEditor />
        <SuggestionsPanel />
      </main>
    </div>
  )
}
```

- [ ] **Step 2: 最小スタイルを追加する**

`src/App.css`:
```css
.app { font-family: system-ui, sans-serif; max-width: 960px; margin: 0 auto; padding: 16px; }
.metrics-bar { display: flex; justify-content: space-between; align-items: center;
  border-bottom: 1px solid #ddd; padding-bottom: 8px; }
.metrics { display: flex; gap: 12px; }
.metric { font-size: 14px; } .metric.co2 { font-weight: 600; color: #14a37f; }
.layout { display: grid; grid-template-columns: 2fr 1fr; gap: 16px; margin-top: 16px; }
@media (max-width: 640px) { .layout { grid-template-columns: 1fr; } }
.stop-row { padding: 6px 0; } .stop { display: flex; align-items: center; gap: 8px; }
.stop .name { font-weight: 600; } .stop .dwell { color: #888; font-size: 12px; }
.remove { margin-left: auto; }
.leg { margin: 4px 0 4px 20px; font-size: 13px; color: #555; display: flex; gap: 8px; flex-wrap: wrap; }
.reorder { margin-left: 20px; } .reorder button { margin-right: 4px; }
.place-search { margin-top: 12px; position: relative; }
.place-search input { width: 100%; padding: 8px; }
.suggestions { list-style: none; padding: 0; margin: 4px 0; border: 1px solid #eee; }
.suggestions button { width: 100%; text-align: left; padding: 6px 8px; background: none; border: none; cursor: pointer; }
.suggestions .kind { color: #aaa; font-size: 12px; }
.suggestion-card { border: 1px solid #e2e7f1; border-radius: 8px; padding: 12px; margin-bottom: 10px; }
.suggestion-card .title { font-weight: 600; } .suggestion-card .delta { color: #14a37f; margin: 4px 0; }
.empty { color: #999; }
```

- [ ] **Step 3: ビルド + テスト一括確認**

Run: `npm run build && npm test`
Expected: ビルド成功 + 全テスト PASS

- [ ] **Step 4: Commit**

```bash
git add src/App.tsx src/App.css
git commit -m "feat: wire up app layout and base styles"
```

---

### Task 15: 手動結合確認

- [ ] **Step 1: 開発サーバを起動**

Run: `npm run dev`
ブラウザで表示された URL を開く。

- [ ] **Step 2: 動作を確認**

1. 「東京」を検索 → 候補から駅を選び追加。
2. 「浅草」「渋谷」を追加（計 3 地点）。
3. 各 Stop 間に Leg（手段・時間・距離・CO2g）が表示される。
4. MetricsBar に合計 CO2 / 時間 / 距離が出る。
5. 「訪問順を最適化」提案が出たら「適用」→ 並び替わり、合計 CO2 が減る。

- [ ] **Step 3: 確認結果を記録**

確認できた点・崩れた点をメモ。問題があれば該当 Task に戻る。

---

## Self-Review メモ

- **Spec coverage:** §4 型→Task4 / §4 距離導出→Task6 / §5 Co2Model→Task7 / §5 戦略→Task10 / §6 構成→全Task / §7 画面→Task12-14 / §8 データフロー→Task11 / §9 エラー(API失敗→walk fallback, CO2不明表示)→Task8,9,13 / §11 Phase0-2→本計画。Phase3(substitute/地図/永続化)は別計画。
- **Type consistency:** `Co2Model.estimateLeg` は全 Task で `number | undefined`。`fetchJourneys`/`Fetcher` 署名一致。`JourneyResult`/`RawSegment`/`Segment` を Task4 で定義し以降参照。
- **Placeholder scan:** TBD/TODO なし。全コードステップに実コードを記載。
