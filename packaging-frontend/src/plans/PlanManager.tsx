import { useRef, useState } from 'react'
import { packagingLabels, packagingModules } from '../components/PackagingHeader'
import { PlanDialog, PlanNameForm } from './PlanDialog'
import { PlanDate, PlanRecord } from './PlanRecord'
import { downloadPlan, fetchPlan, planOrder, planPath, planRequest, type LoadedPlan, type PackagingModule,
  type PlanSummary, type Revision, type SavedPlan } from './planApi'
import { usePlanList } from './usePlanList'

type View = { kind: 'history'; record: PlanSummary; revisions: Revision[] }
  | { kind: 'copy'; data: LoadedPlan }
  | { kind: 'delete'; record: PlanSummary }

export function PlanManager({ onOpen, onArchive, onDelete }: {
  onOpen: (data: LoadedPlan) => void; onArchive: (record: PlanSummary) => void; onDelete: (record: PlanSummary) => void
}) {
  const [archived, setArchived] = useState(false)
  const [module, setModule] = useState<PackagingModule | ''>('')
  const [query, setQuery] = useState('')
  const [view, setView] = useState<View>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const pending = useRef(false)
  const list = usePlanList(archived)
  const keyword = query.trim().toLocaleLowerCase()

  async function operate(action: () => Promise<void>) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    setStatus('')
    try { await action() }
    catch (failure) { setError(failure instanceof Error ? failure.message : '操作失败，请重试。') }
    finally {
      pending.current = false
      setBusy(false)
    }
  }

  function showArchive(next: boolean) {
    setArchived(next)
    setError('')
    setStatus('')
  }

  function close() { setError(''); setView(undefined) }

  function open(record: PlanSummary, revision?: number) {
    void operate(async () => onOpen(await fetchPlan(record, revision)))
  }

  function archive(record: PlanSummary) {
    void operate(async () => {
      const updated = await planRequest<PlanSummary>(`${planPath(record)}/archive`, 'PUT', {
        archived: !record.archived, version: record.version,
      })
      list.update(items => items.filter(item => item.id !== record.id))
      onArchive(updated)
      setStatus(updated.archived ? '方案已归档。' : '方案已恢复。')
    })
  }

  function remove(record: PlanSummary) {
    void operate(async () => {
      await planRequest(planPath(record), 'DELETE', { version: record.version, confirmed: true })
      list.update(items => items.filter(item => item.id !== record.id))
      onDelete(record)
      setView(undefined)
      setStatus('方案已删除。')
    })
  }

  function copy(data: LoadedPlan, name: string, code: string) {
    if (!name) { setError('请输入方案名称。'); return }
    void operate(async () => {
      const saved = await planRequest<PlanSummary>(`/packaging-plans/${data.plan.module}`, 'POST', { name, code, snapshot: data.snapshot })
      if (!archived) list.update(items => [saved, ...items].sort(planOrder))
      setView(undefined)
      setStatus('方案已保存。')
    })
  }

  const records = list.records?.filter(item => (!module || item.module === module)
    && (!keyword || [item.name, item.code].some(value => value.toLocaleLowerCase().includes(keyword))))
  const loading = !list.records && !list.error
  return <section className="packaging-landing plan-manager plan-controls" aria-labelledby="plan-manager-title">
    <div className="packaging-page-heading"><h2 id="plan-manager-title">方案管理</h2></div>
    <div className="packaging-page-panel">
      <div className="plan-list-toolbar">
        <div className="plan-buttons">
          <button type="button" aria-pressed={!archived} disabled={busy} onClick={() => showArchive(false)}>进行中</button>
          <button type="button" aria-pressed={archived} disabled={busy} onClick={() => showArchive(true)}>已归档</button>
        </div>
        <div className="plan-list-filters">
          <select aria-label="筛选包装类型" value={module} onChange={event => setModule(event.target.value as PackagingModule | '')}>
            <option value="">全部类型</option>
            {packagingModules.map(id => <option key={id} value={id}>{packagingLabels[id]}</option>)}
          </select>
          <input type="search" aria-label="搜索方案" placeholder="搜索方案名称或编号" value={query}
            onChange={event => setQuery(event.target.value)} />
        </div>
      </div>
      {loading && <p role="status">正在加载方案…</p>}
      {list.error && <div className="plan-list-toolbar"><p className="plan-error" role="alert">{list.error}</p>
        <button type="button" onClick={list.retry}>重试</button></div>}
      {error && !view && <p className="plan-error" role="alert">{error}</p>}
      {status && <p className="plan-feedback" role="status">{status}</p>}
      {records && (records.length > 0 ? <ul className="plan-list">{records.map(record => <li key={record.id}>
        <PlanRecord record={record} />
        <div className="plan-buttons">
          <button type="button" disabled={busy} onClick={() => open(record)}>打开</button>
          {list.writable && <button type="button" disabled={busy} onClick={() => void operate(async () =>
            setView({ kind: 'copy', data: await fetchPlan(record) }))}>复制</button>}
          <button type="button" disabled={busy} onClick={() => void operate(async () => {
            const revisions = await planRequest<Revision[]>(`${planPath(record)}/versions`)
            setView({ kind: 'history', record, revisions })
          })}>历史记录</button>
          <button type="button" disabled={busy} onClick={() => void operate(async () =>
            downloadPlan(await planRequest<SavedPlan>(planPath(record))))}>导出 JSON</button>
          {list.writable && <>
            <button type="button" disabled={busy} onClick={() => archive(record)}>{archived ? '恢复' : '归档'}</button>
            <button type="button" className="plan-danger" disabled={busy} onClick={() => {
              setError(''); setView({ kind: 'delete', record })
            }}>删除</button>
          </>}
        </div>
      </li>)}</ul> : <p className="plan-empty">{keyword || module ? '没有匹配的方案。' : archived ? '暂无已归档方案。' : '暂无保存的方案。'}</p>)}
    </div>
    {view && <PlanDialog title={view.kind === 'copy' ? '复制方案' : view.kind === 'history' ? '历史记录' : '删除方案'}
      busy={busy} error={error} onClose={close}>
      {view.kind === 'copy' && <PlanNameForm initial={{ name: view.data.displayed.name, code: '' }} busy={busy}
        onSave={(name, code) => copy(view.data, name, code)} onClose={close} />}
      {view.kind === 'history' && <>
        <p translate="no">{view.record.name}</p>
        <ul className="plan-list">{view.revisions.map(revision => <li key={revision.revision}>
          <div className="plan-row-info"><strong>V{revision.revision} · <span translate="no">{revision.name}</span></strong>
            <div><span translate="no">{revision.modifier}</span><PlanDate value={revision.created_at} /></div>
          </div>
          <button type="button" disabled={busy} onClick={() => open(view.record, revision.revision)}>打开版本</button>
        </li>)}</ul>
      </>}
      {view.kind === 'delete' && <>
        <p><strong translate="no">{view.record.name}</strong></p>
        <p>删除后，方案及其历史版本将永久清除。</p>
        <footer className="plan-buttons">
          <button type="button" disabled={busy} onClick={close}>取消</button>
          <button type="button" className="plan-danger" disabled={busy} onClick={() => remove(view.record)}>确认删除</button>
        </footer>
      </>}
    </PlanDialog>}
  </section>
}
