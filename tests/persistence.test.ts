import { describe, it, expect, beforeEach } from 'vitest'
import {
  SESSION_STORAGE_KEY,
  loadSession,
  saveSession,
  nextSeqFromMessages,
  type PersistedSession,
} from '../src/state/persistence'
import type { Plan } from '../src/domain/types'
import type { ChatMessage } from '../src/domain/chat'

const plan: Plan = {
  id: 'p-1',
  title: 'わたしの旅',
  date: '20260627',
  stops: [
    { id: 's-1', dwellMins: 60, place: { id: 'pl-1', name: '東京', lat: 35.68, lon: 139.76, kind: 'station' } },
  ],
}

const messages: ChatMessage[] = [
  { id: 'm-0', role: 'user', text: 'こんにちは' },
  { id: 'm-1', role: 'assistant', text: '提案です', proposals: [] },
]

const session: PersistedSession = { plan, messages }

describe('persistence', () => {
  beforeEach(() => localStorage.clear())

  it('saves and reloads a full session round-trip', () => {
    saveSession(session)
    expect(loadSession()).toEqual(session)
  })

  it('returns undefined when nothing is stored', () => {
    expect(loadSession()).toBeUndefined()
  })

  it('returns undefined on corrupted JSON', () => {
    localStorage.setItem(SESSION_STORAGE_KEY, '{not json')
    expect(loadSession()).toBeUndefined()
  })

  it('returns undefined when the plan shape is invalid', () => {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ plan: { id: 1 }, messages: [] }))
    expect(loadSession()).toBeUndefined()
  })

  it('drops invalid messages but keeps a valid plan', () => {
    localStorage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({ plan, messages: [messages[0], { role: 'user' }, 42] }),
    )
    expect(loadSession()).toEqual({ plan, messages: [messages[0]] })
  })

  it('treats a missing messages array as empty', () => {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ plan }))
    expect(loadSession()).toEqual({ plan, messages: [] })
  })

  it('seeds next seq past the max numeric id', () => {
    expect(nextSeqFromMessages(messages)).toBe(2)
    expect(nextSeqFromMessages([])).toBe(0)
    expect(nextSeqFromMessages([{ id: 'x', role: 'user', text: 'a' }])).toBe(0)
  })
})
