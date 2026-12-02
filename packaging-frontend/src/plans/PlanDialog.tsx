import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

export function PlanDialog({ title, busy, error, onClose, children }: {
  title: string; busy: boolean; error: string; onClose: () => void; children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const modal = dialog.current
    modal?.showModal()
    return () => modal?.close()
  }, [])
  return <dialog className="plan-dialog" ref={dialog} aria-labelledby={titleId} onCancel={event => {
    event.preventDefault()
    if (!busy) onClose()
  }}>
    <header><h2 id={titleId}>{title}</h2><button type="button" aria-label="关闭" disabled={busy} onClick={onClose}>×</button></header>
    {error && <p className="plan-error" role="alert">{error}</p>}
    {children}
  </dialog>
}

export function PlanNameForm({ initial, busy, onSave, onClose }: {
  initial: { name: string; code: string }; busy: boolean; onSave: (name: string, code: string) => void; onClose: () => void
}) {
  const [name, setName] = useState(initial.name)
  const [code, setCode] = useState(initial.code)
  return <form className="plan-form" onSubmit={event => { event.preventDefault(); onSave(name.trim(), code.trim()) }}>
    <label>方案名称<input autoFocus maxLength={160} required disabled={busy} value={name}
      onChange={event => setName(event.target.value)} /></label>
    <label>方案编号（选填）<input maxLength={80} disabled={busy} value={code}
      onChange={event => setCode(event.target.value)} /></label>
    <footer className="plan-buttons">
      <button type="button" disabled={busy} onClick={onClose}>取消</button>
      <button type="submit" className="plan-primary" disabled={busy}>保存</button>
    </footer>
  </form>
}
