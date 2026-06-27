import type { ChatMessage } from '../domain/chat'

/** チャット履歴の localStorage キー。スキーマ変更時は接尾の版番号を上げる。 */
export const CHAT_STORAGE_KEY = 'ecotrip.chat.v1'

function storage(): Storage | undefined {
  try {
    // SSR・テスト・プライベートモードなどで未定義/例外になり得るため防御的に取得。
    return typeof localStorage !== 'undefined' ? localStorage : undefined
  } catch {
    return undefined
  }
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

/** 保存済みチャット履歴を読み込む。未保存・破損時は空配列を返す。 */
export function loadMessages(): ChatMessage[] {
  const ls = storage()
  if (!ls) return []
  const raw = ls.getItem(CHAT_STORAGE_KEY)
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isChatMessage)
  } catch {
    return []
  }
}

/** チャット履歴を保存する。容量超過などの失敗は握りつぶす（UI を止めない）。 */
export function saveMessages(messages: ChatMessage[]): void {
  const ls = storage()
  if (!ls) return
  try {
    ls.setItem(CHAT_STORAGE_KEY, JSON.stringify(messages))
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
