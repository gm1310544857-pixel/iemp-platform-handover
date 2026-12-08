import { useContext, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { useLanguage } from '../i18n/LanguageProvider'
import { PlanDialog, PlanNameForm } from './PlanDialog'
import { PlanSession } from './PlanSession'
import { encodePlan, planPath, planRequest, type OpenPlan, type PackagingModule, type PlanSnapshot, type PlanSummary } from './planApi'
import { WordExportButton } from '../exports/WordExportButton'
import type { WordReport } from '../exports/wordReportData'
import './plans.css'

export type PlanControls<S extends PlanSnapshot> = {
  snapshot: S
  createBlank: () => S
  onLoad: (snapshot: S) => void
}

export function PlanToolbar<S extends PlanSnapshot>({ module, snapshot, createBlank, onLoad, wordReport }: PlanControls<S> & {
  module: PackagingModule
  wordReport?: WordReport
}) {
  const { language } = useLanguage()
  const session = useContext(PlanSession)
  const opening = session?.initial
  const [active, setActive] = useState<OpenPlan | undefined>(() => opening && { plan: opening.plan, displayed: opening.displayed })
  const [writable, setWritable] = useState(false)
  const [view, setView] = useState<{ name: string; code: string; target?: PlanSummary; title: string }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [blank] = useState(() => encodePlan(createBlank()))
  const baseline = useRef(blank)
  const opened = useRef(false)

  useLayoutEffect(() => {
    if (!opening || opened.current) return
    opened.current = true
    onLoad(opening.snapshot as S)
    baseline.current = encodePlan(opening.snapshot)
  }, [opening, onLoad])

  useEffect(() => {
    const controller = new AbortController()
    void planRequest<{ role: string; modules?: string[] }>('/auth/me', 'GET', undefined, controller.signal)
      .then(user => setWritable(user.role === 'ADMIN' || (user.modules?.includes('packaging') ?? false))).catch(() => {})
    return () => controller.abort()
  }, [])

  function mayReplace() {
    return baseline.current === encodePlan(snapshot) || window.confirm(language === 'en'
      ? 'Discard unsaved changes to this plan?' : '当前方案有未保存的修改，确定放弃吗？')
  }

  useImperativeHandle(session?.editor ?? null, () => ({
    mayReplace,
    sync: record => setActive(current => current?.plan.id === record.id ? {
      ...current, plan: current.plan.revision === record.revision ? record : { ...current.plan, archived: record.archived },
    } : current),
    remove: record => {
      if (active?.plan.id === record.id) {
        setActive(undefined)
        baseline.current = blank
      }
    },
  }))

  function startNew() {
    if (!mayReplace()) return
    onLoad(createBlank())
    baseline.current = blank
    setActive(undefined)
    setStatus('')
    setError('')
  }

  const historical = active !== undefined && active.displayed.revision !== active.plan.revision
  function prepareSave(copy = false) {
    setError('')
    setView({ name: active?.displayed.name ?? '', code: copy ? '' : active?.displayed.code ?? '',
      target: copy ? undefined : active?.plan, title: copy ? '另存为' : historical ? '恢复为新版本' : '保存方案' })
  }

  async function save(name: string, code: string) {
    if (!view || busy) return
    if (!name) { setError('请输入方案名称。'); return }
    setBusy(true)
    setError('')
    try {
      const { target } = view
      const saved = await planRequest<PlanSummary>(target ? planPath(target) : '/packaging-plans/' + module, target ? 'PUT' : 'POST', {
        name, code, snapshot, version: target?.version,
      })
      setActive({ plan: saved, displayed: saved })
      baseline.current = encodePlan(snapshot)
      setView(undefined)
      setStatus('方案已保存。')
    } catch (failure) { setError(failure instanceof Error ? failure.message : '操作失败，请重试。') }
    finally { setBusy(false) }
  }

  function close() {
    if (busy) return
    setError('')
    setView(undefined)
  }

  return <section className="plan-toolbar" aria-label="方案操作">
    <div className="plan-overview">
      {active ? <><strong translate="no">{active.displayed.name}</strong>
        {active.displayed.code && <span translate="no">{active.displayed.code}</span>}
        <span>V{active.displayed.revision}</span>
        {historical && <span>历史版本</span>}
        {active.plan.archived && <span>已归档</span>}
      </> : <strong>未保存方案</strong>}
      {status && <span role="status">{status}</span>}
    </div>
    <div className="plan-buttons">
      {wordReport && <WordExportButton report={wordReport} getRecord={() => active && ({
        displayed: active.displayed,
        modified: baseline.current !== encodePlan(snapshot),
      })} />}
      <button type="button" onClick={startNew}>新建方案</button>
      {writable && <>
        {active && <button type="button" onClick={() => prepareSave(true)}>另存为</button>}
        {!active?.plan.archived && <button className="plan-primary" type="button" onClick={() => prepareSave()}>
          {historical ? '恢复为新版本' : '保存方案'}
        </button>}
      </>}
    </div>
    {view && <PlanDialog title={view.title} busy={busy} error={error} onClose={close}>
      <PlanNameForm initial={view} busy={busy} onSave={(name, code) => void save(name, code)} onClose={close} />
    </PlanDialog>}
  </section>
}
