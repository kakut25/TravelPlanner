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
