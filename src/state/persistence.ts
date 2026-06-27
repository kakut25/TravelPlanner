import type { Plan, Stop, Place } from '../domain/types'
import type { ChatMessage } from '../domain/chat'

/** セッション（プラン＋チャット履歴）の localStorage キー。スキーマ変更時は版番号を上げる。 */
export const SESSION_STORAGE_KEY = 'ecotrip.session.v1'

/** localStorage に保存するセッションの形。legs/metrics はプランから再導出するため含めない。 */
export interface PersistedSession {
  plan: Plan
  messages: ChatMessage[]
}

function storage(): Storage | undefined {
  try {
    // SSR・テスト・プライベートモードなどで未定義/例外になり得るため防御的に取得。
    return typeof localStorage !== 'undefined' ? localStorage : undefined
  } catch {
    return undefined
  }
}

function isPlace(v: unknown): v is Place {
  if (typeof v !== 'object' || v === null) return false
  const p = v as Record<string, unknown>
  return (
    typeof p.id === 'string' &&
    typeof p.name === 'string' &&
    typeof p.kind === 'string' &&
    typeof p.lat === 'number' &&
    typeof p.lon === 'number'
  )
}

function isStop(v: unknown): v is Stop {
  if (typeof v !== 'object' || v === null) return false
  const s = v as Record<string, unknown>
  return typeof s.id === 'string' && typeof s.dwellMins === 'number' && isPlace(s.place)
}

function isPlan(v: unknown): v is Plan {
  if (typeof v !== 'object' || v === null) return false
  const p = v as Record<string, unknown>
  return (
    typeof p.id === 'string' &&
    typeof p.title === 'string' &&
    typeof p.date === 'string' &&
    Array.isArray(p.stops) &&
    p.stops.every(isStop)
  )
}

function isChatMessage(v: unknown): v is ChatMessage {
  if (typeof v !== 'object' || v === null) return false
  const m = v as Record<string, unknown>
  return (
    typeof m.id === 'string' &&
    (m.role === 'user' || m.role === 'assistant') &&
    typeof m.text === 'string'
  )
}

/** 保存済みセッションを読み込む。未保存・破損・スキーマ不一致なら undefined を返す。 */
export function loadSession(): PersistedSession | undefined {
  const ls = storage()
  if (!ls) return undefined
  const raw = ls.getItem(SESSION_STORAGE_KEY)
  if (!raw) return undefined
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return undefined
    const obj = parsed as Record<string, unknown>
    if (!isPlan(obj.plan)) return undefined
    const messages = Array.isArray(obj.messages) ? obj.messages.filter(isChatMessage) : []
    return { plan: obj.plan, messages }
  } catch {
    return undefined
  }
}

/** セッションを保存する。容量超過などの失敗は握りつぶす（UI を止めない）。 */
export function saveSession(session: PersistedSession): void {
  const ls = storage()
  if (!ls) return
  try {
    ls.setItem(SESSION_STORAGE_KEY, JSON.stringify(session))
  } catch {
    // quota 超過・書き込み不可は無視。
  }
}

/**
 * 復元したメッセージ ID（`m-<n>`）から次に使うべき連番を求める。
 * 新規 ID が既存と衝突しないよう、最大連番 + 1 を返す（履歴なしなら 0）。
 */
export function nextSeqFromMessages(messages: ChatMessage[]): number {
  let max = -1
  for (const m of messages) {
    const match = /^m-(\d+)$/.exec(m.id)
    if (match) max = Math.max(max, Number(match[1]))
  }
  return max + 1
}
