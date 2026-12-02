import { createContext, useContext, type FormEventHandler, type ReactNode } from 'react'

export const ParameterFormSlotContext = createContext<ReactNode>(null)

const groupLabels = {
  basic: '基础信息',
  clearances: '间隙参数',
  structure: '包装结构',
  constraints: '高级约束',
} as const

export function ParameterGroup({ kind, description, children }: {
  kind: keyof typeof groupLabels
  description?: string
  children: ReactNode
}) {
  return <details className="parameter-group" open={kind === 'basic' || undefined}>
    <summary>{groupLabels[kind]}{description && <span>{description}</span>}</summary>
    {children}
  </details>
}

type Props = {
  className?: string
  noValidate?: boolean
  onSubmit: FormEventHandler<HTMLFormElement>
  submitLabel: string
  children: ReactNode
}

export function ParameterForm({ className, noValidate, onSubmit, submitLabel, children }: Props) {
  const extraGroup = useContext(ParameterFormSlotContext)
  return <form className={`packing-form ${className ?? ''}`} noValidate={noValidate} onSubmit={onSubmit}>
    <div className="parameter-scroll">
      {children}
      {extraGroup}
    </div>
    <div className="parameter-actions">
      <button className="primary-button" type="submit" aria-label={submitLabel}>生成方案</button>
    </div>
  </form>
}
