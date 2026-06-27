# EcoTrip Planner — MVP 設計書

- 日付: 2026-06-27
- 種別: 設計書 (skeleton / 骨格)
- 状態: ドラフト（ユーザーレビュー待ち）

## 1. 目的

ユーザーが既に立てた旅行プランを **ブラッシュアップ** する Web アプリ。
ゼロからのプランニングではなく、入力済みプランに対して

1. プラン全体の **CO2 排出量を推定** し、
2. **より排出量の少ない計画を提案** する（主に「総移動量の少ない訪問地・訪問順」を提案）。

本書は骨格（データモデル・モジュール境界・画面・段階実装）を定義する。
CO2 推定ロジックと提案戦略の中身は後付けとし、インターフェースのみ先に固める。

## 2. スコープ

- 対象: 都市間移動 + 現地移動の **混在プラン**。
- 交通手段: ほぼ電車・バス（徒歩含む）。手段の置換ではなく **訪問地の選び方・並べ方** で排出量を下げる。
  Transit API はバスを広くカバーする（774 フィード中 480 がバス、バス事業者 446 社）。
- アーキテクチャ: **フロントエンドのみの SPA**（React + Vite + TypeScript）。
  Transit API は認証不要・CORS 開放のためバックエンド不要。
- データ取得: Transit API (`https://api.transit.ls8h.com`) — 経路探索・地点サジェスト・逆ジオコーディング。

### スコープ外（MVP では作らない）

- ユーザー認証・サーバ永続化（Phase 3 以降）
- 地図ビュー（Phase 3）
- リアルタイム遅延・運行情報（API が時刻表ベースで非対応）
- 海外路線（API は日本のみ）

## 3. 外部 API の前提（実測済み）

| 用途 | エンドポイント | 備考 |
|---|---|---|
| 地点オートコンプリート | `GET /api/v1/places/suggest` | 駅・施設・住所。lat/lon 付き |
| 経路探索 | `GET /api/v1/plan` | `from`/`to` に `geo:<lat>,<lon>` または駅 id。`date/time/type/via/maxTransfers/numItineraries` 等 |
| 逆ジオコーディング | `GET /api/v1/places/reverse` | 座標→近隣地点（`distanceMeters` 付き） |

### 重要な制約

- **plan の leg は距離を返さない。** leg は `mode`（`rail/subway/tram/bus/ferry/air/walk/transfer`）と
  `departureSecs/arrivalSecs/durationSecs` を返すが距離フィールドは無い。
  → 距離は **自前で導出**する（§5 `domain/distance.ts`）。
- **時刻は「サービス日 0:00 からの秒数」。** 86400 超や負値あり。表示はクライアント側で変換（`utils/time.ts`）。
- 1 つの経路（Stop 間）が乗換で **複数 leg（複数 mode）** を含む。

## 4. データモデル

プランを **訪問地（Stop）の順序付きリスト** として表現し、隣接 Stop 間の移動を **Leg** として自動導出する。

```ts
type Plan = {
  id: string
  title: string
  date: string          // YYYYMMDD（API の service date 形式）
  stops: Stop[]         // 順序付き。legs は stops から導出
}

type Stop = {
  id: string
  place: Place
  purposeTag?: string   // 任意の目的タグ（観光/食事 等）。substitute 戦略の手掛かり
  dwellMins: number     // 滞在時間
}

type Place = {
  id: string            // API の feedId:stopId、または geo:<lat>,<lon>
  name: string
  lat: number
  lon: number
  kind: string          // station / facility / address 等（API 由来）
}

type Mode = 'rail' | 'subway' | 'tram' | 'bus' | 'ferry' | 'air' | 'walk' | 'transfer'

type Segment = {
  mode: Mode
  routeName?: string
  durationSecs: number
  distanceM: number     // 導出値（API 非提供）
}

type Leg = {
  fromStopId: string
  toStopId: string
  segments: Segment[]   // Transit API の journey legs に対応
  durationSecs: number  // segments 合計
  transferCount: number
  distanceM: number     // segments 合計（導出）
  co2g?: number         // Co2Model が後から充填
}
```

### 距離の導出方針（`domain/distance.ts`）

API が距離を返さないため、以下で推定する（CO2 ロジック確定時に精緻化する差し替え点）:

1. 各 segment: `durationSecs × 手段別公称速度[mode]`（1 次案）。
2. Stop の座標が両端で既知なら、Leg 合計を haversine 直線距離で下限補正。

公称速度はモジュール内の定数表として持ち、CO2 係数と同様に後で調整可能にする。

## 5. モジュール境界（骨格の核）

CO2 と提案ロジックを **インターフェース越しに隔離** し、中身を後から差し込めるようにする。

```ts
// co2/ — 距離 × 手段別係数で算出。係数表は定数として差し替え可能。
interface Co2Model {
  id: string
  estimateLeg(leg: Leg): number   // grams CO2。Σ (seg.distanceM / 1000) × FACTOR[seg.mode]
}

// suggestions/ — 戦略プラグイン。registry に登録して横展開。
interface SuggestionStrategy {
  id: string
  generate(plan: Plan, ctx: PlanContext): Suggestion[]
}

interface Suggestion {
  id: string
  strategyId: string
  title: string                    // 例: 「訪問順を最適化」
  rationale: string                // 提案理由（ユーザー表示）
  apply(plan: Plan): Plan          // 純粋変換。元 plan は不変
  estimatedDelta: {
    co2g: number
    durationSecs: number
    distanceM: number
  }
}

type PlanContext = {
  co2: Co2Model
  // 将来: ユーザー設定・制約（必須訪問地 等）
}
```

### CO2 排出係数（`co2/factors.ts`）

`Co2Model` は距離 × 手段別係数で算出する。係数は定数表として持ち、調整可能にする。

| mode | 係数 (g-CO2/km) | 根拠 |
|---|---|---|
| `rail` | 17 | 指定値 |
| `subway` | 17 | 鉄道扱い（電化軌道系） |
| `tram` | 17 | 鉄道扱い（電化軌道系） |
| `bus` | 57 | 指定値 |
| `walk` | 0 | 排出なし |
| `transfer` | 0 | 移動を伴わない接続 |
| `ferry` | TBD | MVP スコープ外。該当区間は CO2 不明として表示 |
| `air` | TBD | MVP スコープ外。該当区間は CO2 不明として表示 |

`CO2 = Σ (seg.distanceM / 1000) × FACTOR[seg.mode]`。
**精度は距離導出（§4）に支配される**ため、距離推定の妥当性確認を Phase 2 の検証項目とする。
係数未定の mode（ferry/air）を含む Leg は `co2g: undefined` とし、プラン合計に「一部不明」と注記する。

### 提案戦略

| 戦略 | 段階 | 内容 | API 利用 |
|---|---|---|---|
| `reorderStrategy` | MVP (Phase 2) | 訪問順を並べ替えて総移動距離/時間を削減（最近傍 + 2-opt）。「より移動が少ない計画」の主役 | `plan` を再探索して Leg 再計算 |
| `substitutePlaceStrategy` | Phase 3 | 遠い外れ値の Stop を、同カテゴリの近場代替地に差し替え提案。「より移動が少ない訪問地」に対応 | `places/suggest` + `reverse` |

どちらも同じ `SuggestionStrategy` インターフェースに従うため、Phase 3 の追加は骨格を変更せず `registry` への登録だけで済む。

提案は `apply()` で確定 → プラン更新、という一方向フロー。複数提案は delta の大きい順に提示。

## 6. ディレクトリ構成

```
src/
  api/transit.ts          Transit API クライアント（suggest / plan / reverse）+ 型
  utils/time.ts           秒 → HH:MM 変換（サービス日秒・86400 超・負値に対応）
  domain/
    types.ts              Plan / Stop / Place / Leg / Segment / Mode
    plan.ts               プランの純粋変換（追加/削除/並替/Leg 導出）
    distance.ts           距離導出（mode 速度表 + haversine）
    metrics.ts            プラン集計（総 CO2/時間/距離）
  co2/
    model.ts              Co2Model インターフェース
    factors.ts            手段別 CO2 係数表（rail 17 / bus 57 / walk 0 …）
    emissionModel.ts      Co2Model 実装（距離 × 係数）
  suggestions/
    strategy.ts           SuggestionStrategy / Suggestion インターフェース
    reorder.ts            訪問順最適化
    substitute.ts         近場代替地（Phase 3）
    registry.ts           戦略の登録・実行
  state/
    usePlanStore.ts       プラン状態（Zustand）。addStop/removeStop/reorder/applySuggestion/派生 metrics
  components/
    PlanEditor.tsx        区間エディタ（Stop リスト・並替・追加）
    StopRow.tsx           1 Stop 行 + 直後の Leg 表示
    PlaceSearch.tsx       地点オートコンプリート入力
    MetricsBar.tsx        総 CO2/時間/距離
    SuggestionsPanel.tsx  改善提案カード（delta 表示・適用ボタン）
  App.tsx
```

各ファイルは単一責務。`domain/` は純粋関数中心で UI/API に依存しない（単体テスト容易）。

## 7. 画面骨格

```
┌─────────────────────────────────────────────┐
│ EcoTrip Planner       [総CO2 ◯g ⬇] [時間][距離] │ ← MetricsBar
├──────────────────────────┬──────────────────┤
│ プラン (区間エディタ)        │ 改善提案          │
│  ○ 渋谷  滞在90分  [×]     │ ┌──────────────┐ │
│  │ 🚆 12分 8km ◯g         │ │訪問順を最適化   │ │
│  ○ 浅草  滞在120分 [×]     │ │ −◯g / −15分   │ │
│  │ 🚌 25分 6km ◯g         │ │   [適用]      │ │
│  ○ ...                    │ └──────────────┘ │
│  [＋ 訪問地を追加 🔍]       │ ┌──────────────┐ │
│                          │ │浅草→近場代替地  │ │
│                          │ └──────────────┘ │
└──────────────────────────┴──────────────────┘
```

入力は区間エディタ中心。地図ビューは Phase 3。

## 8. データフロー

1. ユーザーが `PlaceSearch`（`places/suggest`）で Stop を追加 → `usePlanStore` に反映。
2. Stop 配列が変わるたび `plan.ts` が隣接ペアごとに `plan` API を呼び Leg を導出。
3. `distance.ts` が各 Leg/Segment の距離を導出。
4. `Co2Model.estimateLeg` が各 Leg の CO2 を充填。
5. `metrics.ts` がプラン合計を算出 → `MetricsBar` 表示。
6. `suggestions/registry` が登録戦略を実行 → `SuggestionsPanel` に delta 付きで表示。
7. ユーザーが提案を適用 → `Suggestion.apply` がプランを変換 → 2 に戻る。

## 9. エラーハンドリング

- API 失敗時: 該当 Leg を `co2g: undefined`・距離は推定フォールバックにし、UI に「区間情報を取得できません」を表示。プラン全体は壊さない。
- 未収載路線: API の `loadedDataScope` 通知をそのまま注意表示。
- 秒数表記: 表示前に必ず `utils/time.ts` で変換（生値を画面に出さない）。

## 10. テスト方針

- `domain/`（plan 変換・distance・metrics）と `suggestions/`（reorder の純粋ロジック）を単体テスト（Vitest）。
- `api/transit.ts` は実レスポンスを固定したフィクスチャでパーサをテスト。
- UI は MVP では最小限の手動確認。

## 11. 段階実装

| Phase | 内容 | CO2 |
|---|---|---|
| 0 | scaffold + `api/transit.ts` + `PlaceSearch`（地点オートコンプリート） | — |
| 1 | 区間エディタ（追加/削除/並替）+ Leg 自動導出（plan API）+ `distance.ts` | — |
| 2 | `MetricsBar` + 提案エンジン（`reorderStrategy`）+ `emissionModel`（rail 17 / bus 57） | **実装** |
| 3 | `substitutePlaceStrategy` + 地図 + 永続化 + ferry/air 係数 | 係数追加 |

CO2 係数は確定済み（鉄道/バス）。残る不確実性は距離導出の精度（§4）であり、Phase 2 で検証する。

## 12. 未決事項 / 後で精緻化

- 手段別公称速度の具体値（距離導出に使用）。鉄道は在来線/新幹線で大きく異なるため Phase 2 で調整。
- 距離導出の精度（時間 × 速度 + haversine 補正 vs 実距離）— Phase 2 で妥当性を確認。CO2 精度を直接左右する。
- ferry/air の CO2 係数（Phase 3）。
- substitute 戦略の「同カテゴリ」判定基準（`purposeTag` か API の `kind` か）。
