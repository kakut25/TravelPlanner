# AI Chat Plan-Refinement Implementation Plan

> **For implementers:** Work through this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 右の提案パネルを AI チャットに置き換え、LLM が近場の代替観光地（単一/複数スポット同時）を提案し、適用で CO2 を下げられるようにする。

**Architecture:** 既存の `suggestions/`（reorder + registry + strategy + 旧 llm 戦略）と `SuggestionsPanel` を撤去。新たに `domain/chat.ts`（型 + 削減見込み）、`domain/plan.ts` の `substituteStops`、`llm/chatRefine.ts`（会話→提案）、`components/ChatPanel.tsx`、store のチャット状態を追加。純粋ロジックは TDD、LLM/UI は実 Azure で手動確認。

**Tech Stack:** React + TypeScript, Zustand, Vitest, Azure OpenAI（`src/llm/azure.ts` の `chatJson` 再利用）。

参照: [設計書](../superpowers/specs/2026-06-27-chat-refine-design.md)

---

## File Structure

```
src/
  domain/
    chat.ts        新規: ChatMessage/Swap/SwapProposal 型, totalHaversineM, estimateSwapDeltaCo2, matchStop
    plan.ts        変更: substituteStops を追加
  llm/
    azure.ts       維持
    chatRefine.ts  新規: assembleProposals(純粋) + chatRefine(async)
  state/usePlanStore.ts  変更: suggestions 撤去, messages/chatLoading/sendChat/requestSuggestion/applySwaps 追加
  components/
    ChatPanel.tsx  新規: メッセージ一覧 + 入力 + 改善提案ボタン + 提案カード
  App.tsx          変更: SuggestionsPanel -> ChatPanel
（削除）
  src/suggestions/*  components/SuggestionsPanel.tsx  tests/reorder.test.ts  tests/llm.test.ts
```

---

## Phase A — 撤去と純粋ロジック

### Task 1: 旧提案機構を撤去

**Files:**
- Delete: `src/suggestions/reorder.ts`, `src/suggestions/registry.ts`, `src/suggestions/strategy.ts`, `src/suggestions/llm.ts`, `src/components/SuggestionsPanel.tsx`, `tests/reorder.test.ts`, `tests/llm.test.ts`
- Modify: `src/state/usePlanStore.ts`, `src/App.tsx`

- [ ] **Step 1: 旧ファイルを削除**

```bash
git rm src/suggestions/reorder.ts src/suggestions/registry.ts src/suggestions/strategy.ts src/suggestions/llm.ts src/components/SuggestionsPanel.tsx tests/reorder.test.ts tests/llm.test.ts
```

- [ ] **Step 2: store から suggestions を除去**

`src/state/usePlanStore.ts` を以下に置き換える（チャット状態は Task 6 で追加）:
```ts
import { create } from 'zustand'
import type { Plan, Stop, Leg } from '../domain/types'
import { createPlan, addStop, removeStop, reorderStops, deriveLegs } from '../domain/plan'
import { computeMetrics, type PlanMetrics } from '../domain/metrics'
import { createEmissionModel } from '../co2/emissionModel'
import { fetchJourneys } from '../api/transit'

const co2 = createEmissionModel()

interface PlanState {
  plan: Plan
  legs: Leg[]
  metrics: PlanMetrics
  loading: boolean
  addStop: (stop: Stop) => void
  removeStop: (stopId: string) => void
  reorder: (from: number, to: number) => void
}

type Setter = (partial: Partial<PlanState>) => void

let runToken = 0

async function recompute(set: Setter, plan: Plan) {
  const myToken = ++runToken
  set({ plan, loading: true })
  const legs = await deriveLegs(plan.stops, fetchJourneys, co2)
  if (myToken !== runToken) return
  const metrics = computeMetrics(legs)
  set({ legs, metrics, loading: false })
}

export const usePlanStore = create<PlanState>((set, get) => ({
  plan: createPlan('わたしの旅', '20260627'),
  legs: [],
  metrics: { totalCo2g: 0, totalDistanceM: 0, totalDurationSecs: 0, hasUnknownCo2: false },
  loading: false,
  addStop: (stop) => recompute(set, addStop(get().plan, stop)),
  removeStop: (stopId) => recompute(set, removeStop(get().plan, stopId)),
  reorder: (from, to) => recompute(set, reorderStops(get().plan, from, to)),
}))
```

- [ ] **Step 3: App から SuggestionsPanel を外す（ChatPanel は Task 7 で追加）**

`src/App.tsx`:
```tsx
import { MetricsBar } from './components/MetricsBar'
import { PlanEditor } from './components/PlanEditor'
import './App.css'

export default function App() {
  return (
    <div className="app">
      <MetricsBar />
      <main className="layout">
        <PlanEditor />
      </main>
    </div>
  )
}
```

- [ ] **Step 4: ビルド + テストが緑であることを確認**

Run: `npx tsc -b && npx vitest run`
Expected: 型エラーなし。残存テスト（time/geo/transit/distance/emissionModel/plan/metrics）が全 PASS。

- [ ] **Step 5: Commit**

```bash
git add -A src/ tests/
git commit -m "refactor: remove deterministic suggestion mechanism for chat rework"
```

---

### Task 2: チャット型と削減見込み

**Files:**
- Create: `src/domain/chat.ts`
- Test: `tests/chat.test.ts`

- [ ] **Step 1: 失敗するテストを書く**

`tests/chat.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import { totalHaversineM, estimateSwapDeltaCo2, matchStop } from '../src/domain/chat'
import type { Stop } from '../src/domain/types'

function stop(id: string, name: string, lat: number, lon: number): Stop {
  return { id, dwellMins: 60, place: { id, name, lat, lon, kind: 'station' } }
}

const far = [stop('a', '東京', 35.68, 139.76), stop('b', '新大阪', 34.73, 135.5), stop('c', '新宿', 35.69, 139.7)]

describe('totalHaversineM', () => {
  it('sums adjacent distances', () => {
    expect(totalHaversineM(far)).toBeGreaterThan(800000) // 東京-新大阪-新宿 往復気味
  })
  it('is 0 for a single stop', () => {
    expect(totalHaversineM([far[0]])).toBe(0)
  })
})

describe('estimateSwapDeltaCo2', () => {
  it('is negative when the new plan is shorter', () => {
    const after = [far[0], stop('b', '横浜', 35.46, 139.62), far[2]] // 新大阪 -> 横浜（近い）
    expect(estimateSwapDeltaCo2(far, after)).toBeLessThan(0)
  })
})

describe('matchStop', () => {
  it('matches by exact then partial name', () => {
    expect(matchStop(far, '新大阪')?.id).toBe('b')
    expect(matchStop(far, '新宿駅')?.id).toBe('c') // partial: 新宿 を含む
    expect(matchStop(far, '札幌')).toBeUndefined()
  })
})
```

- [ ] **Step 2: テストが落ちることを確認**

Run: `npx vitest run chat`
Expected: FAIL（モジュール未定義）

- [ ] **Step 3: 実装する**

`src/domain/chat.ts`:
```ts
import type { Stop, Place } from './types'
import { haversineM } from '../utils/geo'

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  proposals?: SwapProposal[]
}

export interface Swap {
  stopId: string
  fromName: string
  toPlace: Place
}

export interface SwapProposal {
  id: string
  swaps: Swap[]
  reason: string
  estDeltaCo2g: number
}

const DETOUR = 1.2
const NOMINAL_FACTOR = 17 // g-CO2/km（概算。実値は適用後の Leg 再導出で確定）

export function totalHaversineM(stops: Stop[]): number {
  let d = 0
  for (let i = 0; i < stops.length - 1; i++) {
    d += haversineM(stops[i].place.lat, stops[i].place.lon, stops[i + 1].place.lat, stops[i + 1].place.lon)
  }
  return d
}

export function estimateSwapDeltaCo2(before: Stop[], after: Stop[]): number {
  const d = totalHaversineM(after) - totalHaversineM(before)
  return (d / 1000) * DETOUR * NOMINAL_FACTOR
}

export function matchStop(stops: Stop[], name: string): Stop | undefined {
  return (
    stops.find((s) => s.place.name === name) ??
    stops.find((s) => s.place.name.includes(name) || name.includes(s.place.name))
  )
}
```

- [ ] **Step 4: テストが通ることを確認**

Run: `npx vitest run chat`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/domain/chat.ts tests/chat.test.ts
git commit -m "feat: add chat types, total haversine and swap delta estimate"
```

---

### Task 3: substituteStops（純粋変換）

**Files:**
- Modify: `src/domain/plan.ts`
- Test: `tests/substitute.test.ts`

- [ ] **Step 1: 失敗するテストを書く**

`tests/substitute.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import { createPlan, addStop, substituteStops } from '../src/domain/plan'
import type { Place, Stop } from '../src/domain/types'

function stop(id: string, name: string): Stop {
  return { id, dwellMins: 60, place: { id, name, lat: 35, lon: 139, kind: 'station' } }
}

describe('substituteStops', () => {
  it('replaces places by stopId, keeping id and dwell, immutably', () => {
    let p = createPlan('t', '20260627')
    p = addStop(p, stop('a', '嵐山'))
    p = addStop(p, stop('b', '金閣寺'))
    const ginkaku: Place = { id: 'gk', name: '銀閣寺', lat: 35.02, lon: 135.79, kind: 'place' }
    const out = substituteStops(p, [{ stopId: 'b', place: ginkaku }])
    expect(out.stops[1].place.name).toBe('銀閣寺')
    expect(out.stops[1].id).toBe('b')
    expect(out.stops[1].dwellMins).toBe(60)
    expect(p.stops[1].place.name).toBe('金閣寺') // 元は不変
  })
})
```

- [ ] **Step 2: テストが落ちることを確認**

Run: `npx vitest run substitute`
Expected: FAIL

- [ ] **Step 3: 実装する**

`src/domain/plan.ts` の末尾に追記:
```ts
import type { Place } from './types'

export function substituteStops(
  plan: Plan,
  swaps: { stopId: string; place: Place }[],
): Plan {
  const byId = new Map(swaps.map((s) => [s.stopId, s.place]))
  const stops = plan.stops.map((s) => {
    const place = byId.get(s.id)
    return place ? { ...s, place } : s
  })
  return { ...plan, stops }
}
```
（注: `Place` が既存 import に無い場合のみ import を追加。重複 import を作らないこと。）

- [ ] **Step 4: テストが通ることを確認**

Run: `npx vitest run substitute`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/domain/plan.ts tests/substitute.test.ts
git commit -m "feat: add substituteStops pure transform"
```

---

## Phase B — LLM 提案とチャットUI

### Task 4: 提案組み立て（純粋）

**Files:**
- Create: `src/llm/chatRefine.ts`（assembleProposals まで）
- Test: `tests/chatRefine.test.ts`

- [ ] **Step 1: 失敗するテストを書く**

`tests/chatRefine.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import { assembleProposals } from '../src/llm/chatRefine'
import type { Plan, Stop, Place } from '../src/domain/types'

function stop(id: string, name: string, lat: number, lon: number): Stop {
  return { id, dwellMins: 60, place: { id, name, lat, lon, kind: 'station' } }
}
const plan: Plan = {
  id: 'p', title: 't', date: '20260627',
  stops: [stop('a', '京都駅', 34.98, 135.75), stop('b', '嵐山', 35.01, 135.67)],
}
const resolve = (name: string): Place | undefined =>
  name === '円山公園' ? { id: 'mp', name: '円山公園', lat: 35.0, lon: 135.78, kind: 'place' } : undefined

describe('assembleProposals', () => {
  it('builds a proposal resolving the replacement place and delta', () => {
    const out = assembleProposals(
      plan,
      [{ swaps: [{ replace: '嵐山', with: '円山公園' }], reason: '東山に集約' }],
      resolve,
    )
    expect(out).toHaveLength(1)
    expect(out[0].swaps[0].stopId).toBe('b')
    expect(out[0].swaps[0].toPlace.name).toBe('円山公園')
    expect(out[0].reason).toBe('東山に集約')
    expect(typeof out[0].estDeltaCo2g).toBe('number')
  })
  it('drops swaps that cannot be resolved and skips empty proposals', () => {
    const out = assembleProposals(
      plan,
      [{ swaps: [{ replace: '嵐山', with: '存在しない地名' }], reason: 'x' }],
      resolve,
    )
    expect(out).toHaveLength(0)
  })
})
```

- [ ] **Step 2: テストが落ちることを確認**

Run: `npx vitest run chatRefine`
Expected: FAIL

- [ ] **Step 3: assembleProposals を実装する**

`src/llm/chatRefine.ts`:
```ts
import type { Plan, Place, Leg } from '../domain/types'
import type { PlanMetrics } from '../domain/metrics'
import type { ChatMessage, SwapProposal, Swap } from '../domain/chat'
import { matchStop, estimateSwapDeltaCo2 } from '../domain/chat'
import { substituteStops } from '../domain/plan'
import { chatJson, type ChatMessage as LlmMsg } from './azure'
import { suggestPlaces } from '../api/transit'

export interface LlmProposal {
  swaps: { replace: string; with: string }[]
  reason: string
}
export interface LlmRefine {
  reply: string
  proposals: LlmProposal[]
}
export interface RefineResult {
  reply: string
  proposals: SwapProposal[]
}

/** LLM 提案を解決済み SwapProposal に変換する純粋関数。resolve は地点名→Place。 */
export function assembleProposals(
  plan: Plan,
  llmProposals: LlmProposal[],
  resolve: (placeName: string) => Place | undefined,
): SwapProposal[] {
  const out: SwapProposal[] = []
  llmProposals.forEach((lp, pi) => {
    const swaps: Swap[] = []
    for (const sw of lp.swaps ?? []) {
      const target = matchStop(plan.stops, sw.replace)
      const place = resolve(sw.with)
      if (target && place) swaps.push({ stopId: target.id, fromName: target.place.name, toPlace: place })
    }
    if (swaps.length === 0) return
    const after = substituteStops(plan, swaps.map((s) => ({ stopId: s.stopId, place: s.toPlace })))
    out.push({
      id: `prop-${pi}-${swaps.map((s) => s.stopId).join('|')}`,
      swaps,
      reason: lp.reason ?? '',
      estDeltaCo2g: estimateSwapDeltaCo2(plan.stops, after.stops),
    })
  })
  return out
}
```

- [ ] **Step 4: テストが通ることを確認**

Run: `npx vitest run chatRefine`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/llm/chatRefine.ts tests/chatRefine.test.ts
git commit -m "feat: assemble LLM proposals into resolved swap proposals"
```

---

### Task 5: chatRefine（async）

**Files:**
- Modify: `src/llm/chatRefine.ts`（async 本体を追記）

I/O を含むため手動確認（Task 9）でカバー。

- [ ] **Step 1: chatRefine 本体を追記**

`src/llm/chatRefine.ts` の末尾に追記:
```ts
function planStateText(plan: Plan, legs: Leg[], metrics: PlanMetrics): string {
  const stops = plan.stops
    .map((s, i) => `${i + 1}. ${s.place.name} (lat:${s.place.lat.toFixed(4)}, lon:${s.place.lon.toFixed(4)})`)
    .join('\n')
  const legText = legs
    .map((l, i) => `${plan.stops[i]?.place.name}→${plan.stops[i + 1]?.place.name}: ${(l.distanceM / 1000).toFixed(1)}km, ${l.co2g === undefined ? 'CO2不明' : Math.round(l.co2g) + 'g'}`)
    .join('\n')
  return `現在の訪問順:\n${stops}\n\n区間別CO2:\n${legText}\n\n総CO2: ${Math.round(metrics.totalCo2g)}g`
}

const SYSTEM = `あなたは日本の旅行プランのCO2を減らすアシスタント。移動はほぼ電車かバス。\
同じ体験価値（自然/寺社/食/景観など）を保ちつつ、より近く移動の少ない代替観光地を推薦する。\
手段は変えない。1つの提案で複数スポットを同時に差し替えてもよい（連動する変更）。\
各提案に日本語の理由を付ける。必ず次のJSONのみ返す:\
{"reply": 会話文(日本語), "proposals": [{"swaps": [{"replace": 既存訪問地名, "with": 代替地名}], "reason": 理由}]}。\
代替が不要なら proposals は空配列。`

export async function chatRefine(
  history: ChatMessage[],
  plan: Plan,
  legs: Leg[],
  metrics: PlanMetrics,
  userText: string,
): Promise<RefineResult> {
  const messages: LlmMsg[] = [{ role: 'system', content: SYSTEM }]
  for (const m of history) {
    messages.push({ role: m.role, content: m.text })
  }
  messages.push({ role: 'user', content: `${planStateText(plan, legs, metrics)}\n\n要望: ${userText}` })

  const llm = await chatJson<LlmRefine>(messages)

  // 代替地名を一意に集めて座標解決 → Map
  const names = new Set<string>()
  for (const p of llm.proposals ?? []) for (const s of p.swaps ?? []) names.add(s.with)
  const map = new Map<string, Place>()
  await Promise.all(
    [...names].map(async (name) => {
      const places = await suggestPlaces(name, 1)
      if (places.length > 0) map.set(name, places[0])
    }),
  )

  return {
    reply: llm.reply ?? '',
    proposals: assembleProposals(plan, llm.proposals ?? [], (n) => map.get(n)),
  }
}
```

- [ ] **Step 2: 型チェック**

Run: `npx tsc -b`
Expected: エラーなし

- [ ] **Step 3: Commit**

```bash
git add src/llm/chatRefine.ts
git commit -m "feat: add async chatRefine wiring Azure and place resolution"
```

---

### Task 6: store にチャット状態

**Files:**
- Modify: `src/state/usePlanStore.ts`

- [ ] **Step 1: チャット状態とアクションを追加**

`src/state/usePlanStore.ts` を以下に置き換える:
```ts
import { create } from 'zustand'
import type { Plan, Stop, Leg, Place } from '../domain/types'
import { createPlan, addStop, removeStop, reorderStops, deriveLegs, substituteStops } from '../domain/plan'
import { computeMetrics, type PlanMetrics } from '../domain/metrics'
import { createEmissionModel } from '../co2/emissionModel'
import { fetchJourneys } from '../api/transit'
import type { ChatMessage } from '../domain/chat'
import { chatRefine } from '../llm/chatRefine'

const co2 = createEmissionModel()
let msgSeq = 0
const msgId = () => `m-${msgSeq++}`

interface PlanState {
  plan: Plan
  legs: Leg[]
  metrics: PlanMetrics
  loading: boolean
  messages: ChatMessage[]
  chatLoading: boolean
  addStop: (stop: Stop) => void
  removeStop: (stopId: string) => void
  reorder: (from: number, to: number) => void
  applySwaps: (swaps: { stopId: string; place: Place }[]) => void
  sendChat: (text: string) => void
  requestSuggestion: () => void
}

type Setter = (partial: Partial<PlanState>) => void
type Getter = () => PlanState

let runToken = 0

async function recompute(set: Setter, plan: Plan) {
  const myToken = ++runToken
  set({ plan, loading: true })
  const legs = await deriveLegs(plan.stops, fetchJourneys, co2)
  if (myToken !== runToken) return
  const metrics = computeMetrics(legs)
  set({ legs, metrics, loading: false })
}

async function runChat(set: Setter, get: Getter, userText: string) {
  const userMsg: ChatMessage = { id: msgId(), role: 'user', text: userText }
  set({ messages: [...get().messages, userMsg], chatLoading: true })
  const { plan, legs, metrics, messages } = get()
  try {
    const result = await chatRefine(messages.slice(0, -1), plan, legs, metrics, userText)
    const aiMsg: ChatMessage = { id: msgId(), role: 'assistant', text: result.reply, proposals: result.proposals }
    set({ messages: [...get().messages, aiMsg], chatLoading: false })
  } catch {
    const errMsg: ChatMessage = {
      id: msgId(), role: 'assistant',
      text: '提案を取得できませんでした。少し待って再試行してください。',
    }
    set({ messages: [...get().messages, errMsg], chatLoading: false })
  }
}

export const usePlanStore = create<PlanState>((set, get) => ({
  plan: createPlan('わたしの旅', '20260627'),
  legs: [],
  metrics: { totalCo2g: 0, totalDistanceM: 0, totalDurationSecs: 0, hasUnknownCo2: false },
  loading: false,
  messages: [],
  chatLoading: false,
  addStop: (stop) => recompute(set, addStop(get().plan, stop)),
  removeStop: (stopId) => recompute(set, removeStop(get().plan, stopId)),
  reorder: (from, to) => recompute(set, reorderStops(get().plan, from, to)),
  applySwaps: (swaps) => recompute(set, substituteStops(get().plan, swaps)),
  sendChat: (text) => runChat(set, get, text),
  requestSuggestion: () => runChat(set, get, 'このプランの総CO2を減らせる代替観光地を提案してください。'),
}))
```

- [ ] **Step 2: 型チェック**

Run: `npx tsc -b`
Expected: エラーなし（ChatPanel 未作成だが App はまだ参照しないので OK）

- [ ] **Step 3: Commit**

```bash
git add src/state/usePlanStore.ts
git commit -m "feat: add chat state and swap-apply actions to plan store"
```

---

### Task 7: ChatPanel と配線

**Files:**
- Create: `src/components/ChatPanel.tsx`
- Modify: `src/App.tsx`, `src/App.css`

- [ ] **Step 1: ChatPanel を実装する**

`src/components/ChatPanel.tsx`:
```tsx
import { useState } from 'react'
import { usePlanStore } from '../state/usePlanStore'
import type { SwapProposal } from '../domain/chat'

function ProposalCard({ proposal }: { proposal: SwapProposal }) {
  const applySwaps = usePlanStore((s) => s.applySwaps)
  return (
    <div className="proposal-card">
      {proposal.swaps.map((sw, i) => (
        <div key={i} className="swap-line">
          {sw.fromName} → <strong>{sw.toPlace.name}</strong>
        </div>
      ))}
      <div className="reason">{proposal.reason}</div>
      <div className="delta">
        CO2 {proposal.estDeltaCo2g < 0 ? `−${Math.round(-proposal.estDeltaCo2g)}g` : `+${Math.round(proposal.estDeltaCo2g)}g`}
      </div>
      <button onClick={() => applySwaps(proposal.swaps.map((s) => ({ stopId: s.stopId, place: s.toPlace })))}>
        適用
      </button>
    </div>
  )
}

export function ChatPanel() {
  const { messages, chatLoading, sendChat, requestSuggestion } = usePlanStore()
  const [text, setText] = useState('')

  function submit() {
    const t = text.trim()
    if (!t || chatLoading) return
    sendChat(t)
    setText('')
  }

  return (
    <aside className="chat-panel">
      <h2>AIと磨き込む</h2>
      <div className="messages">
        {messages.length === 0 && <p className="empty">「改善を提案」か質問でプランを磨き込めます</p>}
        {messages.map((m) => (
          <div key={m.id} className={`msg ${m.role}`}>
            <div className="bubble">{m.text}</div>
            {m.proposals?.map((p) => <ProposalCard key={p.id} proposal={p} />)}
          </div>
        ))}
        {chatLoading && <div className="msg assistant"><div className="bubble">考え中…</div></div>}
      </div>
      <div className="chat-input">
        <input
          value={text}
          placeholder="例: もっと寺社系で"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
        />
        <button onClick={submit} disabled={chatLoading}>送信</button>
        <button onClick={requestSuggestion} disabled={chatLoading}>改善を提案</button>
      </div>
    </aside>
  )
}
```

- [ ] **Step 2: App に ChatPanel を戻す**

`src/App.tsx`:
```tsx
import { MetricsBar } from './components/MetricsBar'
import { PlanEditor } from './components/PlanEditor'
import { ChatPanel } from './components/ChatPanel'
import './App.css'

export default function App() {
  return (
    <div className="app">
      <MetricsBar />
      <main className="layout">
        <PlanEditor />
        <ChatPanel />
      </main>
    </div>
  )
}
```

- [ ] **Step 3: スタイルを追加する**

`src/App.css` の末尾に追記:
```css
.chat-panel { display: flex; flex-direction: column; max-height: 70vh; }
.messages { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; padding: 4px; }
.msg { display: flex; flex-direction: column; gap: 6px; }
.msg.user { align-items: flex-end; }
.msg .bubble { padding: 8px 10px; border-radius: 10px; font-size: 14px; max-width: 90%; }
.msg.user .bubble { background: #2f6bff; color: #fff; }
.msg.assistant .bubble { background: #f0f3fa; color: #16203a; }
.proposal-card { border: 1px solid #e2e7f1; border-radius: 8px; padding: 10px; font-size: 13px; }
.swap-line { margin-bottom: 2px; }
.proposal-card .reason { color: #555; margin: 4px 0; }
.proposal-card .delta { color: #14a37f; font-weight: 600; }
.proposal-card button { margin-top: 6px; }
.chat-input { display: flex; gap: 6px; margin-top: 8px; }
.chat-input input { flex: 1; padding: 8px; box-sizing: border-box; }
```

- [ ] **Step 4: ビルド + テスト**

Run: `npx tsc -b && npm run build && npx vitest run`
Expected: ビルド成功 + 全テスト PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/ChatPanel.tsx src/App.tsx src/App.css
git commit -m "feat: add AI chat panel with swap proposal cards"
```

---

## Phase C — 手動結合確認

### Task 8: 実 Azure で結合確認

- [ ] **Step 1: dev サーバ起動**

`.claude/launch.json` の `ecotrip-dev` を使い preview を起動（ポート 5173 が空いていること）。

- [ ] **Step 2: フロー確認**

1. 「京都」を検索して 京都駅 を追加、「嵐山」「東京」を追加（遠方を含める）。
2. 「改善を提案」ボタン → AI 返答 + 提案カード（嵐山/東京の代替）が出ることを確認。
3. カードに複数 swap が並ぶケースがあるか観察（連動差し替え）。
4. 「適用」→ 左プランの該当 Stop が差し替わり、総 CO2 が更新されることを確認。
5. 「もっと寺社系で」と追加入力 → 文脈を踏まえた別提案が出る（マルチターン）。
6. ネット遮断などで失敗時に「提案を取得できませんでした」が出る（無言で消えない）。

- [ ] **Step 3: 結果を記録し、問題があれば該当 Task に戻る**

---

## Self-Review メモ

- **Spec coverage:** §3 撤去/維持/追加→Task1,2,3,4,7 / §4 型→Task2 / §5 見込み→Task2 / §6 substituteStops→Task3 / §7 chatRefine→Task4,5 / §8 store→Task6 / §9 画面→Task7 / §11 エラー→Task6(runChat catch) / §12 テスト→Task2,3,4 / §13 Phase→A/B/C。
- **Type consistency:** `SwapProposal{id,swaps,reason,estDeltaCo2g}`、`Swap{stopId,fromName,toPlace}`、`substituteStops(plan, {stopId,place}[])`、`chatRefine(history,plan,legs,metrics,userText)`、`applySwaps({stopId,place}[])` を全 Task で統一。`chatJson` の引数型は azure.ts の `ChatMessage`（LlmMsg として別名 import）で衝突回避。
- **Placeholder scan:** TBD/TODO なし。各コードステップに実コードを記載。
