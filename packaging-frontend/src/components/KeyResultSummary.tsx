import type { ReactNode } from 'react'
import { formatPlanName } from './formatPlanName'

export type KeyResultFact = { label: string; value: string; note?: string; kind?: 'status' }

type Props = {
  title: string
  subtitle: ReactNode
  facts: KeyResultFact[]
  testId?: string
  plan?: { id: string; index: number }
  action?: ReactNode
}

export function KeyResultSummary({ title, subtitle, facts, testId, plan, action }: Props) {
  return <section className="key-result-summary" aria-label="关键输出信息">
    <header className="key-result-heading">
      <p className="eyebrow">{subtitle}</p><h2>{title}</h2>
      {plan && <p className="key-result-reference">
        <strong data-testid={testId} data-candidate-id={plan.id}>{formatPlanName(plan.index)}</strong>
        {action}
      </p>}
    </header>
    <div className="key-result-facts">{facts.map((fact) => <div key={fact.label} className={fact.kind === 'status' ? 'key-result-status' : undefined}>
      <span>{fact.label}</span><strong>{fact.value}</strong>{fact.note && <small>{fact.note}</small>}
    </div>)}</div>
  </section>
}
