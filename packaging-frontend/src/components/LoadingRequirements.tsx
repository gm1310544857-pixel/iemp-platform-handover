import type { ReactNode } from 'react'

type LoadingMode = 'automatic' | 'specified'
type Props = { children?: ReactNode } & (
  | { mode: LoadingMode; onModeChange: (mode: LoadingMode) => void }
  | { mode: 'fixed'; onModeChange?: never }
)

export function LoadingRequirements({ mode, onModeChange, children }: Props) {
  return <section className="form-section loading-requirements">
    <div className="section-heading"><span>2</span><h2>装载要求</h2></div>
    <label className="loading-mode-field">
      装载模式
      <select value={mode} disabled={mode === 'fixed'} onChange={event => {
        const selected = event.currentTarget.value
        if (selected === 'automatic' || selected === 'specified') onModeChange?.(selected)
      }}>
        {mode === 'fixed' ? <option value="fixed">每箱固定 1 件</option> : <>
          <option value="automatic">自动推荐数量</option>
          <option value="specified">指定装载数量</option>
        </>}
      </select>
    </label>
    {children}
  </section>
}
