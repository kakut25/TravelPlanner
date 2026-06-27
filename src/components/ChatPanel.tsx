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
        CO2{' '}
        {proposal.estDeltaCo2g < 0
          ? `−${Math.round(-proposal.estDeltaCo2g)}g`
          : `+${Math.round(proposal.estDeltaCo2g)}g`}
      </div>
      <button
        onClick={() =>
          applySwaps(proposal.swaps.map((s) => ({ stopId: s.stopId, place: s.toPlace })))
        }
      >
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
        {messages.length === 0 && (
          <p className="empty">「改善を提案」か質問でプランを磨き込めます</p>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`msg ${m.role}`}>
            <div className="bubble">{m.text}</div>
            {m.proposals?.map((p) => <ProposalCard key={p.id} proposal={p} />)}
          </div>
        ))}
        {chatLoading && (
          <div className="msg assistant">
            <div className="bubble">考え中…</div>
          </div>
        )}
      </div>
      <div className="chat-input">
        <input
          value={text}
          placeholder="例: もっと寺社系で"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
        />
        <button onClick={submit} disabled={chatLoading}>
          送信
        </button>
        <button onClick={requestSuggestion} disabled={chatLoading}>
          改善を提案
        </button>
      </div>
    </aside>
  )
}
