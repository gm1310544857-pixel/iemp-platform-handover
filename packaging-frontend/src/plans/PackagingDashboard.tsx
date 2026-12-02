import { useRef, useState } from 'react'
import { PackagingIcon, packagingLabels, packagingModules } from '../components/PackagingHeader'
import { PlanRecord } from './PlanRecord'
import { fetchPlan, type LoadedPlan, type PackagingModule, type PlanSummary } from './planApi'
import { usePlanList } from './usePlanList'

export function PackagingDashboard({ onDesign, onManage, onOpen }: {
  onDesign: (module: PackagingModule) => void; onManage: () => void; onOpen: (plan: LoadedPlan) => void
}) {
  const list = usePlanList()
  const [opening, setOpening] = useState(false)
  const pending = useRef(false)
  const [error, setError] = useState('')

  async function open(record: PlanSummary) {
    if (pending.current) return
    pending.current = true
    setOpening(true)
    setError('')
    try { onOpen(await fetchPlan(record)) }
    catch (failure) { setError(failure instanceof Error ? failure.message : '操作失败，请重试。') }
    finally { pending.current = false; setOpening(false) }
  }

  return <section className="packaging-landing plan-controls" aria-labelledby="packaging-dashboard-title">
    <div className="packaging-page-heading">
      <h2 id="packaging-dashboard-title">包装工作台</h2>
      <button type="button" onClick={onManage}>查看全部方案</button>
    </div>
    <div className="packaging-type-grid">
      {packagingModules.map(module => <article className="packaging-page-panel packaging-type-card" key={module}>
        <div className="packaging-type-icon"><PackagingIcon page={module} /></div>
        <h3>{packagingLabels[module]}</h3>
        <dl><div><dt>进行中方案</dt><dd>{list.records?.filter(record => record.module === module).length ?? '—'}</dd></div></dl>
        <button type="button" onClick={() => onDesign(module)}>进入设计</button>
      </article>)}
    </div>
    <section className="packaging-page-panel packaging-recent" aria-labelledby="packaging-recent-title">
      <h3 id="packaging-recent-title">最近修改方案</h3>
      {list.error && <div className="plan-list-toolbar"><p className="plan-error" role="alert">{list.error}</p>
        <button type="button" onClick={list.retry}>重试</button></div>}
      {error && <p className="plan-error" role="alert">{error}</p>}
      {!list.records && !list.error && <p role="status">正在加载方案…</p>}
      {list.records && (list.records.length ? <ul className="plan-list">{list.records.slice(0, 6).map(record => <li key={record.id}>
        <PlanRecord record={record} />
        <button type="button" disabled={opening} onClick={() => void open(record)}>打开</button>
      </li>)}</ul> : <p className="plan-empty">暂无保存的方案。</p>)}
    </section>
  </section>
}
