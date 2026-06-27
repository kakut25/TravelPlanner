import { create } from 'zustand'
import type { Plan, Stop, Leg, Place } from '../domain/types'
import {
  createPlan,
  addStop,
  removeStop,
  reorderStops,
  deriveLegs,
  substituteStops,
} from '../domain/plan'
import { computeMetrics, type PlanMetrics } from '../domain/metrics'
import { createEmissionModel } from '../co2/emissionModel'
import { fetchJourneys } from '../api/transit'
import type { ChatMessage } from '../domain/chat'
import { chatRefine } from '../llm/chatRefine'
import { loadMessages, saveMessages, nextSeqFromMessages } from './chatStorage'

const co2 = createEmissionModel()
const initialMessages = loadMessages()
let msgSeq = nextSeqFromMessages(initialMessages)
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

/** メッセージを 1 件追加し、更新後の履歴を localStorage に永続化する。 */
function appendMessage(set: Setter, get: Getter, msg: ChatMessage, extra: Partial<PlanState>) {
  const messages = [...get().messages, msg]
  set({ messages, ...extra })
  saveMessages(messages)
}

async function runChat(set: Setter, get: Getter, userText: string) {
  const userMsg: ChatMessage = { id: msgId(), role: 'user', text: userText }
  appendMessage(set, get, userMsg, { chatLoading: true })
  const { plan, legs, metrics, messages } = get()
  try {
    // messages の末尾は今追加した userMsg なので履歴からは除く
    const result = await chatRefine(messages.slice(0, -1), plan, legs, metrics, userText)
    const aiMsg: ChatMessage = {
      id: msgId(),
      role: 'assistant',
      text: result.reply,
      proposals: result.proposals,
    }
    appendMessage(set, get, aiMsg, { chatLoading: false })
  } catch {
    const errMsg: ChatMessage = {
      id: msgId(),
      role: 'assistant',
      text: '提案を取得できませんでした。少し待って再試行してください。',
    }
    appendMessage(set, get, errMsg, { chatLoading: false })
  }
}

export const usePlanStore = create<PlanState>((set, get) => ({
  plan: createPlan('わたしの旅', '20260627'),
  legs: [],
  metrics: { totalCo2g: 0, totalDistanceM: 0, totalDurationSecs: 0, hasUnknownCo2: false },
  loading: false,
  messages: initialMessages,
  chatLoading: false,
  addStop: (stop) => recompute(set, addStop(get().plan, stop)),
  removeStop: (stopId) => recompute(set, removeStop(get().plan, stopId)),
  reorder: (from, to) => recompute(set, reorderStops(get().plan, from, to)),
  applySwaps: (swaps) => recompute(set, substituteStops(get().plan, swaps)),
  sendChat: (text) => runChat(set, get, text),
  requestSuggestion: () =>
    runChat(set, get, 'このプランの総CO2を減らせる代替観光地を提案してください。'),
}))
