import { describe, it, expect, beforeEach } from 'vitest'
import {
  CHAT_STORAGE_KEY,
  loadMessages,
  saveMessages,
  nextSeqFromMessages,
} from '../src/state/chatStorage'
import type { ChatMessage } from '../src/domain/chat'

const sample: ChatMessage[] = [
  { id: 'm-0', role: 'user', text: 'こんにちは' },
  { id: 'm-1', role: 'assistant', text: '提案です', proposals: [] },
]

describe('chatStorage', () => {
  beforeEach(() => localStorage.clear())

  it('saves and reloads messages round-trip', () => {
    saveMessages(sample)
    expect(loadMessages()).toEqual(sample)
  })

  it('returns [] when nothing is stored', () => {
    expect(loadMessages()).toEqual([])
  })

  it('returns [] on corrupted JSON', () => {
    localStorage.setItem(CHAT_STORAGE_KEY, '{not json')
    expect(loadMessages()).toEqual([])
  })

  it('drops entries that are not valid messages', () => {
    localStorage.setItem(
      CHAT_STORAGE_KEY,
      JSON.stringify([{ id: 'm-0', role: 'user', text: 'ok' }, { role: 'user' }, 42]),
    )
    expect(loadMessages()).toEqual([{ id: 'm-0', role: 'user', text: 'ok' }])
  })

  it('seeds next seq past the max numeric id', () => {
    expect(nextSeqFromMessages(sample)).toBe(2)
    expect(nextSeqFromMessages([])).toBe(0)
    expect(nextSeqFromMessages([{ id: 'x', role: 'user', text: 'a' }])).toBe(0)
  })
})
