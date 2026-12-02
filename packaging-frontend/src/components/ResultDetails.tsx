import type { ReactNode } from 'react'
import { useLanguage } from '../i18n/LanguageProvider'

type Dimension = { label: string; value: string; note?: ReactNode; testId?: string }

export function DimensionCards({ inner, outer }: { inner: Dimension; outer: Dimension }) {
  return <div className="primary-dimension-cards">
    {[inner, outer].map(({ label, value, note, testId }) => <div key={label} className="dimension-card">
      <span>{label}</span><strong data-testid={testId}>{value}</strong>{note && <small>{note}</small>}
    </div>)}
  </div>
}

export function ResultDisclosure({ label, children }: { label: string; children: ReactNode }) {
  return <details className="dimension-details result-fold"><summary>{label}</summary>
    <div className="result-fold-content">{children}</div>
  </details>
}

export const checkLabels = { pass: '通过', fail: '未通过', pending: '待确认' } as const

export type ResultCheck<Detail = ReactNode> = { label: string; state: keyof typeof checkLabels; detail?: Detail }

export function ConstraintChecklist({ checks }: { checks: readonly ResultCheck[] }) {
  return <section className="result-checklist" aria-label="约束校验">
    <h3>约束校验</h3>
    <ul>{checks.map(({ label, state, detail }) => <li key={label} data-state={state}>
      <div><strong>{label}</strong>{detail && <small>{detail}</small>}</div>
      <span className="check-badge" data-state={state}>{checkLabels[state]}</span>
    </li>)}</ul>
  </section>
}

export function EngineeringReview({ items }: { items: readonly string[] }) {
  const { language } = useLanguage()
  const notes = [...new Set(items)]
  const count = language === 'en' ? `${notes.length} ${notes.length === 1 ? 'item' : 'items'}` : `${notes.length} 项`
  return <details className="engineering-review">
    <summary><span>待确认事项</span><strong>{count}</strong></summary>
    {notes.length
      ? <ul>{notes.map(note => <li key={note}>{note}</li>)}</ul>
      : <p>当前候选无待确认项</p>}
  </details>
}
