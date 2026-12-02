import type { ReactNode } from 'react'
import { ParameterGroup } from './ParameterForm'
import { BoxClearanceGuide } from './BoxClearanceGuide'
import { RackClearanceGuide } from './RackClearanceGuide'

export function ClearanceSection({ guide, description, children }: {
  guide: 'shell' | 'assembly' | 'board-box' | 'rack'
  description?: string
  children: ReactNode
}) {
  const sixDirections = guide !== 'board-box'
  return <ParameterGroup kind="clearances" description={sixDirections ? '六方向预留' : '安装余量与净空'}>
    <section className="form-section">
      <div className="section-heading"><span>3</span><h2>{sixDirections ? '六方向预留距离' : '安装余量与净空'}</h2></div>
      {description && <p className="section-description">{description}</p>}
      {guide === 'rack' ? <RackClearanceGuide /> : <BoxClearanceGuide variant={guide} />}
      {children}
    </section>
  </ParameterGroup>
}

export function ClearanceFields<Key extends string>({ labels, valueFor, onChange }: {
  labels: Record<Key, string>
  valueFor: (key: Key) => number | undefined
  onChange: (key: NoInfer<Key>, value: number | undefined) => void
}) {
  return <div className="form-grid compact-grid">
    {(Object.keys(labels) as Key[]).map(key => {
      const value = valueFor(key)
      const label = labels[key]
      return <label key={key}>{label}
        <span className="input-with-unit">
          <input aria-label={label} type="number" min="0" step="any" value={Number.isFinite(value) ? value : ''}
            onChange={event => onChange(key, event.currentTarget.value === '' ? undefined : event.currentTarget.valueAsNumber)} />
          <small>mm</small>
        </span>
      </label>
    })}
  </div>
}
