# AIチャットでプランを磨き込む — 設計書

- 日付: 2026-06-27
- 種別: 設計書（機能追加・UX転換）
- 状態: ドラフト（ユーザー承認済み、実装計画へ）

## 1. 目的

既存の「決定的reorder提案 + 提案パネル」を、**AIチャットによる対話的なプラン磨き込み**に置き換える。
LLM は「**同じ体験価値を保ちつつ、より近く移動の少ない代替観光地**」をスポット単位で推薦し、
ユーザーはマルチターンの会話で「もっと寺社系で」「別の候補は?」と磨き込む。

## 2. スコープ

- 右パネル（改善提案）を **AIチャット** に置換。左の区間エディタは維持。
- AI は **スポット差し替え**を提案（reorder は廃止）。
- 1 提案で **複数スポットの同時差し替え**を提案可能（連動する変更を1原子操作として扱う）。
- AI 発言契機: ユーザーがチャットで聞いたとき + **「改善を提案」ボタン**。
- 会話は **マルチターン**（履歴を毎回 LLM に渡す）。
- 移動手段は電車/バス前提（手段は変えない）。

### スコープ外

- リアルタイム遅延・運行情報
- 会話履歴の永続化（リロードで消える、MVP では可）
- embedding による意味検索（将来）

## 3. 廃止・維持・追加

**廃止**（提案機構の置換）:
- `src/suggestions/`（`reorder.ts` / `registry.ts` / `strategy.ts` / `llm.ts`）
- `src/components/SuggestionsPanel.tsx`
- 関連テスト（`tests/reorder.test.ts` / `tests/llm.test.ts`）
- store の `suggestions` / `runStrategies`

**維持**:
- 区間エディタ、Leg 導出（`domain/plan.ts` の `deriveLegs`）、CO2 モデル、`domain/metrics.ts`
- `src/llm/azure.ts`（Azure クライアント。`chatJson` を再利用）

**追加**:
- `src/domain/chat.ts` — チャット/提案の型 + 削減見込み算出（純粋）
- `src/domain/plan.ts` に `substituteStops`（純粋変換）
- `src/llm/chatRefine.ts` — 会話 + プラン状態を LLM に渡し提案を取得
- `src/components/ChatPanel.tsx`（+ メッセージ/カード描画）
- store にチャット状態とアクション

## 4. データモデル

```ts
// src/domain/chat.ts
export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  proposals?: SwapProposal[] // assistant のみ
}

export interface Swap {
  stopId: string   // 差し替え対象 Stop
  fromName: string // 元の地点名（表示用）
  toPlace: Place   // Transit API で座標解決済み
}

export interface SwapProposal {
  id: string
  swaps: Swap[]        // 1 個以上。まとめて適用（原子的）
  reason: string
  estDeltaCo2g: number // 提案全体の削減見込み（負値=削減）
}
```

## 5. 削減見込み（純粋関数・テスト対象）

個別合算ではなく、**提案適用後のプラン全体 vs 現プランの総 haversine 差**で算出する。
これにより隣接スポットの同時変更による区間共有・相互作用を正しく反映し、1 件でも N 件でも同一ロジックになる。

```ts
// src/domain/chat.ts
const DETOUR = 1.2
const NOMINAL_FACTOR = 17 // g-CO2/km（概算。実値は適用後の Leg 再導出で確定）

export function estimateSwapDeltaCo2(
  before: Stop[],
  after: Stop[],
): number {
  const d = totalHaversineM(after) - totalHaversineM(before)
  return (d / 1000) * DETOUR * NOMINAL_FACTOR
}
```
`totalHaversineM(stops)` は隣接 Stop 間 haversine の総和。カードの値は**見込み**で、適用後に正確な CO2 が再計算される。

## 6. 純粋変換（`src/domain/plan.ts` に追加）

```ts
export function substituteStops(
  plan: Plan,
  swaps: { stopId: string; place: Place }[],
): Plan {
  const byId = new Map(swaps.map((s) => [s.stopId, s.place]))
  const stops = plan.stops.map((s) => {
    const place = byId.get(s.id)
    return place ? { ...s, place } : s // id・滞在は維持、場所のみ差し替え
  })
  return { ...plan, stops }
}
```

## 7. LLM 層 `src/llm/chatRefine.ts`

```ts
export interface RefineResult {
  reply: string
  proposals: SwapProposal[]
}

export async function chatRefine(
  history: ChatMessage[],
  plan: Plan,
  legs: Leg[],
  metrics: PlanMetrics,
  userText: string,
): Promise<RefineResult>
```

処理:
1. messages を構築:
   - system: 「同じ体験価値を保ちつつ、より近く移動の少ない代替観光地を推薦する。移動は電車/バス。
     各提案に理由を付ける。場合により複数スポットを同時に差し替えてよい。必ず指定 JSON のみ返す」
   - 過去の history を `role`/`text` で積む（マルチターン）
   - 最新の現プラン状態（訪問順・座標・区間別 CO2・総 CO2）+ userText を user メッセージに
2. `chatJson<LlmRefine>()` で JSON 取得:
   ```ts
   interface LlmRefine {
     reply: string
     proposals: { swaps: { replace: string; with: string }[]; reason: string }[]
   }
   ```
3. 各 proposal の各 swap: `replace`(地点名)→現 Stop に解決、`with`(地点名)→`suggestPlaces` で座標解決。
   解決できない swap は破棄。swap が 0 になった proposal は破棄。
4. `estimateSwapDeltaCo2` で各 proposal の見込みを算出し `SwapProposal[]` を返す。

## 8. 状態（store 変更）

追加するフィールド/アクション:
```ts
messages: ChatMessage[]
chatLoading: boolean
sendChat(text: string): void        // ユーザー発言 → chatRefine → assistant 返答を追記
requestSuggestion(): void           // 「改善を提案」ボタン → 既定文言で chatRefine
applySwaps(swaps: { stopId; place }[]): void // substituteStops → recompute（Leg/CO2 更新）
```

- `sendChat`/`requestSuggestion`: user メッセージを追記 → `chatLoading=true` → `chatRefine` →
  assistant メッセージ（text + proposals）を追記 → `chatLoading=false`。失敗時はエラー文言の assistant メッセージを追記（無言で握りつぶさない）。
- `applySwaps`: `substituteStops` でプラン更新 → 既存 `recompute`（Leg 再導出・metrics）。
- 既存 `recompute` から `suggestions`/`runStrategies` を除去。

## 9. 画面（`ChatPanel.tsx`）

```
┌─────────────────────────────┐
│ AI: 嵐山は中心部から離れています │
│  ┌───────────────────────┐  │
│  │ 嵐山 → 円山公園          │  │  ← SwapProposal カード
│  │ 金閣寺 → 哲学の道        │  │     （複数 swap を列挙）
│  │ 理由: 東山に集約し移動減   │  │
│  │ CO2 −1.4kg   [適用]     │  │
│  └───────────────────────┘  │
│ あなた: もっと寺社系で         │
│ ───────────────────────────│
│ [入力__________] [送信][改善提案]│
└─────────────────────────────┘
```
- メッセージリスト（user/assistant）+ 各 assistant メッセージ下に提案カード群
- カードの **適用** → `applySwaps(proposal.swaps.map(s=>({stopId:s.stopId, place:s.toPlace})))`
- フッター: テキスト入力 + 送信 + 「改善を提案」ボタン
- `chatLoading` 中は送信無効化 + 「考え中…」表示

## 10. データフロー

1. ユーザー送信 or 「改善を提案」→ `sendChat`/`requestSuggestion`
2. `chatRefine`（履歴 + 現プラン + 区間CO2 → Azure）→ `RefineResult`
3. assistant メッセージ（text + proposals）を messages に追記
4. ユーザーがカードの「適用」→ `applySwaps` → `substituteStops` → `recompute` → 左プラン/総CO2 更新
5. さらに会話継続（履歴は保持）

## 11. エラーハンドリング

- LLM 失敗（ネットワーク/JSON/設定不足）: assistant メッセージに「提案を取得できませんでした。再試行してください」を表示（無言にしない）。
- `with` 地点が解決不能: その swap を除外。全 swap 不能なら該当 proposal を出さない。
- 未設定（`.env` なし）: 入力は可能だが送信時に上記エラー文言。

## 12. テスト方針

- 純粋ロジックを Vitest:
  - `substituteStops`（場所差し替え・id/滞在維持・不変性）
  - `estimateSwapDeltaCo2` / `totalHaversineM`（単一・複数 swap、両端 Stop）
  - `chatRefine` の応答パース→SwapProposal 変換（`chatJson`/`suggestPlaces` をモック）
- LLM/UI は実 Azure 経由で手動結合確認。

## 13. 段階実装

| Phase | 内容 |
|---|---|
| A | チャット骨格: 型 / store チャット状態 / `chatRefine`（text のみ表示）/ `ChatPanel`（送信・履歴）。SuggestionsPanel 撤去 |
| B | 提案カード: `SwapProposal` 解決・`substituteStops`・`estimateSwapDeltaCo2`・カードUI・適用 |
| C | 「改善を提案」ボタン + 削減見込み表示 + エラー文言 |

## 14. 未決事項

- 公称係数(17)・detour(1.2) は既存と共有。距離精度は別途 Phase で検証（既存課題）。
- 会話履歴の永続化は将来。
