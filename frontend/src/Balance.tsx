import { useEffect, useState } from 'react';
import { ArrowDownToLine, History, Trash2 } from 'lucide-react';
import { api, request } from './api';
import { useLanguage } from './i18n/Language';
import type { Project } from './types';
import type { Candidate, Draft, PeriodicRunTargets, PeriodicMode, PeriodicView, Run, RunSummary, SavedVersion, Workbench } from './balanceTypes';
import { periodicModeNames, runStatuses, strategies } from './balanceTypes';

import { BalanceBoard, type BoardMetricsPreview } from './BalanceBoard';


import { BalanceComparison } from './BalanceComparison';
import { PeriodicSolve } from './PeriodicBalance';
import { Metrics } from './Results';
import { dateText, decimal, Empty, errorText, Loading, Modal, Notice, PageHeading, PanelTitle, percent } from './ui';


export type BalanceMode = 'quick' | 'board';
type Tab = BalanceMode | 'history' | 'compare';
type Action = { kind: 'save'; candidate: Candidate } | { kind: 'apply'; draft: Draft } | { kind: 'restore'; version: SavedVersion };

export function Balance({ project, writable, onProjectSaved, notify, onConfig, mode, onModeChange }: {
  project: Project; writable: boolean; onProjectSaved: (project: Project) => void;
  notify: (message: string) => void; onConfig: () => void;
  mode: BalanceMode; onModeChange: (mode: BalanceMode) => void;
}) {
  const { language } = useLanguage();
  const path = '/projects/' + project.id;
  const endpoint = path + '/balance';
  const editable = writable && !project.archived;
  const [tab, setTab] = useState<Tab>(mode);
  const [workbench, setWorkbench] = useState<Workbench>();
  const [periodicView, setPeriodicView] = useState<PeriodicView>();
  const [periodicMode, setPeriodicMode] = useState<PeriodicMode>('MIN_STATIONS');
  const [periodicTarget, setPeriodicTarget] = useState('');



  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [versions, setVersions] = useState<SavedVersion[]>([]);
  const [runId, setRunId] = useState<string>();
  const [run, setRun] = useState<Run>();
  const [candidateSelection, setCandidateSelection] = useState<{runId: string; candidateId: number}>();
  const [boardPreview, setBoardPreview] = useState<BoardMetricsPreview>();
  const [reloadRun, setReloadRun] = useState(0);
  const [reload, setReload] = useState(0);
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState<Action>();
  const [deletingRun, setDeletingRun] = useState<RunSummary>();
  const [deleteError, setDeleteError] = useState('');


  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    Promise.all([
      api<RunSummary[]>(endpoint + '/runs', options),
      api<SavedVersion[]>(path + '/versions', options),
      api<Workbench>(endpoint + '/workbench?periodic=true', options), api<PeriodicView>(endpoint + '/periodic', options),
    ]).then(async ([history, saved, work, periodic]) => {
      if (controller.signal.aborted) return;
      if ([work.revision, periodic.revision].some(revision => revision !== project.revision)) {
        const latest = await api<Project>(path, options);
        if (!controller.signal.aborted) onProjectSaved(latest);
        return;
      }

      setWorkbench(work);
      setPeriodicView(periodic);

      setRuns(history);
      setVersions(saved);
      const running = history.find(item => item.status === 'RUNNING');
      const latestPeriodic = history.find(item => item.mode === 'PERIODIC' && item.source_revision === project.revision);
      if (running || latestPeriodic) setRunId(id => id ?? running?.id ?? latestPeriodic?.id);
    }).catch(error => { if (!controller.signal.aborted) setFailure(errorText(error)); });
    return () => controller.abort();
  }, [endpoint, path, project.revision, reload, onProjectSaved]);

  useEffect(() => {
    if (!runId) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const next = await api<Run>(endpoint + '/runs/' + runId, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setRun(next);
        setRuns(previous => previous.map(item => item.id === next.id
          ? { ...item, status: next.status, completed_at: next.completed_at, requires_review: next.requires_review } : item));
        if (next.status === 'RUNNING') timer = setTimeout(() => void poll(), 350);
      } catch (error) { if (!controller.signal.aborted) setFailure(errorText(error)); }
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [endpoint, runId, reloadRun]);

  const backgroundRunning = runs.some(item => item.status === 'RUNNING' && item.id !== runId);
  useEffect(() => {
    if (!backgroundRunning) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function pollHistory() {
      try {
        const history = await api<RunSummary[]>(endpoint + '/runs', { signal: controller.signal });
        if (!controller.signal.aborted) setRuns(history);
      } catch (error) {
        if (!controller.signal.aborted) setFailure(errorText(error));
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(() => void pollHistory(), 700);
      }
    }
    void pollHistory();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [endpoint, backgroundRunning]);

  const selectedRun = run?.id === runId ? run : undefined;
  const running = runs.find(item => item.status === 'RUNNING');

  const periodic = periodicView?.revision === project.revision ? periodicView : undefined;
  const baseline = periodic?.baseline ?? project.result;
  const stationCount = Object.keys(periodic?.station_groups ?? project.periodic?.station_groups ?? {}).length || project.stations.length;

  const periodicRun = selectedRun?.mode === 'PERIODIC' && selectedRun.source_revision === project.revision
    && !selectedRun.template_stale ? selectedRun : undefined;
  const comparisonRun = tab === 'quick' ? periodicRun : tab === 'compare' ? selectedRun : undefined;
  const candidates = comparisonRun?.output?.candidates ?? [];
  const candidate = candidates.find(item => candidateSelection?.runId === comparisonRun?.id &&
    candidateSelection?.candidateId === item.id) ?? candidates[0];
  const comparisonBaseline = candidate ? comparisonRun?.output?.baseline : undefined;
  const comparisonStations = comparisonBaseline && comparisonRun ? comparisonBaseline.station_count ??
    (Object.keys(comparisonRun.snapshot.periodic?.station_groups ?? {}).length || comparisonRun.snapshot.stations.length) : stationCount;
  const work = workbench?.revision === project.revision ? workbench : undefined;
  const beforeResult = tab === 'board' ? baseline : comparisonBaseline;
  const activeBoardPreview = boardPreview?.revision === project.revision ? boardPreview : undefined;
  const afterResult = tab === 'board' ? (activeBoardPreview ? activeBoardPreview.result : baseline) : candidate?.result;
  const afterStations = tab === 'board' ? activeBoardPreview?.stationCount ?? stationCount : candidate?.station_codes?.length ??
    afterResult?.station_count ?? afterResult?.stations.length ?? stationCount;

  function openResult(next: RunSummary) {
    setRuns(previous => [next, ...previous]);
    setRunId(next.id);
  }

  async function startPeriodic(targets: PeriodicRunTargets) {
    setBusy(true);
    setFailure('');
    try {
      const next = await api<RunSummary>(endpoint + '/periodic/runs', request('POST', {
        revision: project.revision, mode: periodicMode, target_ct: periodicTarget || undefined, ...targets,
      }));
      openResult(next);
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }

  async function cancel() {
    if (!running) return;
    setBusy(true);
    try {
      const next = await api<RunSummary>(endpoint + '/runs/' + running.id + '/cancel', request('POST'));
      setRuns(previous => previous.map(item => item.id === next.id ? next : item));
      setRunId(next.id);
      setReloadRun(previous => previous + 1);
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }

  async function act(name: string) {
    if (!action) return;
    const confirm = { revision: project.revision, confirmed: true };
    if (action.kind === 'save' && selectedRun) {
      await api(endpoint + '/runs/' + selectedRun.id + '/candidates/' + action.candidate.id + '/drafts', request('POST', { name }));
      notify('候选草稿已保存');
    } else if (action.kind === 'apply') {
      const saved = await api<Project>(endpoint + '/drafts/' + action.draft.id + '/apply', request('POST', confirm));
      onProjectSaved(saved);
      notify('候选已应用为 V' + saved.revision);
    } else if (action.kind === 'restore') {
      const saved = await api<Project>(endpoint + '/restore', request('POST', { ...confirm, source_revision: action.version.revision }));
      onProjectSaved(saved);
      notify('已从 V' + action.version.revision + ' 恢复为 V' + saved.revision);
    }
    setReloadRun(previous => previous + 1);
    setAction(undefined);
  }

  async function deleteHistory() {
    if (!deletingRun || busy) return;
    setBusy(true); setDeleteError('');
    try {
      await api(endpoint + '/runs/' + deletingRun.id, request('DELETE', {confirmed:true}));
      setRuns(previous => previous.filter(item => item.id !== deletingRun.id));
      if (runId === deletingRun.id) {
        setRunId(undefined); setRun(undefined); setCandidateSelection(undefined);
      }
      setDeletingRun(undefined);
      setReload(previous => previous + 1);
      notify('优化记录已删除');
    } catch (error) { setDeleteError(errorText(error)); }
    finally { setBusy(false); }
  }

  function openRun(id: string) {
    setFailure('');
    setRunId(id);
    setReloadRun(previous => previous + 1);
    setTab('compare');
  }

  function simpleMode() {
    const latest = runs.find(item => item.mode === 'PERIODIC' && item.source_revision === project.revision);
    setRunId(latest?.id);
    onModeChange('quick');
    setTab('quick');
  }

  return <div className="stack balance-workspace">
    <PageHeading title="线平衡优化" actions={<>
      {comparisonRun && candidate && candidates.length > 1 && <label className="balance-inline-label">对比候选方案
        <select value={candidate.id} onChange={event => setCandidateSelection({runId: comparisonRun.id, candidateId: Number(event.target.value)})}>
          {candidates.map(item => <option key={item.id} value={item.id}>
            {item.label ?? (item.strategies.map(strategy => strategies[strategy]).join(' / ') || `方案 ${item.id}`)}
          </option>)}
        </select>
      </label>}
      {comparisonRun?.status === 'COMPLETED' && candidate && <a className="button secondary"
        href={`/api${endpoint}/runs/${comparisonRun.id}/candidates/${candidate.id}/export${language === 'en' ? '?lang=en' : ''}`}>
        <ArrowDownToLine size={16}/> 导出 Excel
      </a>}
      <button className="button secondary" onClick={onConfig}>工艺配置</button>
      <button className="button secondary" onClick={() => setTab('history')}><History size={16}/> 优化历史</button>
      {tab !== 'quick' && <button className="button secondary" onClick={simpleMode}>返回优化</button>}
    </>}/>
    <section className="balance-metric-rows" aria-label="线平衡指标">
      {beforeResult ? <>
        <div className="balance-metric-row" role="group" aria-label="优化前">
          <h2>优化前</h2>
          <Metrics result={beforeResult} stationCount={comparisonStations}/>
        </div>
        <div className="balance-metric-row optimized" role="group" aria-label="优化后">
          <h2>优化后</h2>
          <Metrics result={afterResult} stationCount={afterStations}/>
        </div>
      </> : <Metrics result={baseline} stationCount={stationCount}/>}
    </section>
    {periodic && baseline.periodic_validated === false && <Notice tone="warning">
      当前保存方案尚未通过连续生产排程校验，上方为现有计算结果。请核对工艺优先级和资源设置后运行优化。
    </Notice>}
    {baseline.message && <Notice tone="warning">{baseline.message}</Notice>}
    {project.archived && <Notice>此项目已归档。恢复后可编辑约束、运行及应用候选。</Notice>}
    {failure && <Notice tone="error">{failure} <button className="text-button" onClick={() => {
      setFailure(''); setReload(previous => previous + 1); setReloadRun(previous => previous + 1);
    }}>刷新</button></Notice>}
    {(tab === 'quick' || tab === 'board') && <div className="panel tabs balance-tabs" aria-label="优化模式">
      <button type="button" className={tab === 'quick' ? 'active' : ''} onClick={simpleMode}>自动优化</button>
      <button type="button" className={tab === 'board' ? 'active' : ''} onClick={() => {
        onModeChange('board');
        setTab('board');
      }}>人工拖拽调整</button>
    </div>}
    {tab === 'quick' && periodic && <>
      <PeriodicSolve key={periodic.revision} view={periodic} project={project} mode={periodicMode} target={periodicTarget}
        busy={busy} running={Boolean(running)} editable={editable} showIssues={!periodicRun?.output}
        onMode={setPeriodicMode} onTarget={setPeriodicTarget} onStart={targets => void startPeriodic(targets)}
        onCancel={() => void cancel()}/>
      {periodicRun && periodicRun.status !== 'RUNNING' && <BalanceComparison key={periodicRun.id} run={periodicRun}
        candidate={candidate} project={project} editable={editable} onSave={candidate => setAction({ kind: 'save', candidate })}
        onApply={draft => setAction({ kind: 'apply', draft })}/>}
    </>}
    {work && <div hidden={tab !== 'board'}><BalanceBoard key={project.revision} project={project} baseline={baseline} endpoint={endpoint}
      work={work} editable={editable} onPreviewChange={setBoardPreview}
      onSaved={next => { openResult(next); setTab('compare'); notify('人工草稿已保存'); }}
      onMerge={() => {
        setPeriodicMode('MIN_STATIONS');
        simpleMode();
      }}/></div>}
    {!periodic && !failure && <Loading/>}
    {tab === 'compare' && (selectedRun ? <><RunSnapshot run={selectedRun}/><BalanceComparison key={selectedRun.id} run={selectedRun} project={project}
      candidate={candidate}
      editable={editable && (selectedRun.mode === 'PERIODIC' || Boolean(selectedRun.output?.candidates.every(item => item.periodic_validated)))}
      onSave={candidate => setAction({ kind: 'save', candidate })} onApply={draft => setAction({ kind: 'apply', draft })}/></>
      : <section className="panel">{runId && !failure ? <Loading/> : <Empty>请先运行求解，或从优化历史打开一条记录。</Empty>}</section>)}
    {tab === 'history' && <div className="stack">
      <section className="panel">
        <PanelTitle title="优化运行记录"/>
        {runs.length ? <div className="table-scroll"><table><thead><tr><th>运行时间</th><th>源方案</th><th>搜索重点</th><th>状态</th><th>操作者</th><th>操作</th></tr></thead>
          <tbody>{runs.map(item => <tr key={item.id}><td>{dateText(item.started_at)}</td>
            <td>V{item.source_revision}{item.source_revision !== project.revision && <div className="small muted">源版本已变化</div>}</td>
            <td>{item.mode === 'QUICK' ? '一键优化' : item.mode === 'BOTTLENECK' ? '瓶颈优化' :
              item.mode === 'STATIONS' ? '旧版工位试算' : item.mode === 'BOARD' ? '人工调整' :
                item.mode === 'PERIODIC' ? periodicModeNames[item.settings.periodic_mode ?? 'MIN_STATIONS'] : strategies[item.settings.strategy]}</td><td>{item.requires_review ? '候选需调整' : runStatuses[item.status]}</td><td>{item.modifier}</td>
            <td><div className="row-actions"><button className="text-button" onClick={() => openRun(item.id)}>查看记录</button>
              {writable && <button className="text-button history-delete" aria-label="删除优化记录" disabled={busy || item.status === 'RUNNING'}
                title={item.status === 'RUNNING' ? '请先取消或等待求解完成' : '删除优化记录'}
                onClick={() => { setDeleteError(''); setDeletingRun(item); }}><Trash2 size={14}/> 删除</button>}
            </div></td></tr>)}</tbody></table></div>
          : <Empty>暂无优化运行记录。</Empty>}
      </section>
      {selectedRun && <RunSnapshot run={selectedRun}/>}
      <section className="panel">
        <PanelTitle title="项目保存版本"/>
        <div className="table-scroll"><table><thead><tr><th>版本</th><th>保存时间</th><th>整线 CT（秒）</th><th>操作者</th><th>操作</th></tr></thead>
          <tbody>{versions.map(version => <tr key={version.revision}><td>V{version.revision} {version.revision === project.revision && <span className="pill success">当前</span>}</td>
            <td>{dateText(version.timestamp)}</td><td>{decimal(version.result.ct)}</td><td>{version.modifier}</td>
            <td>{editable && version.revision < project.revision && <button className="text-button"
              onClick={() => setAction({ kind: 'restore', version })}>回退到 V{version.revision}</button>}</td></tr>)}</tbody></table></div>
      </section>
    </div>}
    {deletingRun && <Modal title="删除优化记录" busy={busy} onClose={() => setDeletingRun(undefined)} footer={<>
      <button type="button" className="button secondary" disabled={busy} onClick={() => setDeletingRun(undefined)}>取消</button>
      <button type="button" className="button primary" disabled={busy} onClick={() => void deleteHistory()}>确认删除</button>
    </>}><div className="stack">
      <p>确认删除这次优化记录？</p>
      <p>V{deletingRun.source_revision} · {dateText(deletingRun.started_at)}</p>
      <p>这次优化的候选方案和草稿会一并删除，已应用的项目版本会保留。</p>
      <p>删除后无法恢复此记录。</p>
      {deleteError && <Notice tone="error">{deleteError}</Notice>}
    </div></Modal>}
    {action && <ActionDialog action={action} project={project} sourceRevision={selectedRun?.source_revision}
      candidate={action.kind === 'apply' ? selectedRun?.output?.candidates.find(item => item.id === action.draft.candidate_id) : undefined}
      target={action.kind === 'restore' ? action.version.result.target_ct : selectedRun?.mode === 'PERIODIC' ? undefined : selectedRun?.settings.target_ct}
      close={() => setAction(undefined)} submit={act}/>}
  </div>;
}

function RunSnapshot({ run }: {run: Run}) {
  const settings = run.settings;
  const templateContext = run.snapshot.quick ?? run.snapshot.template_context;
  const standardParents = new Map<number, number[]>();
  for (const [parent, child] of run.snapshot.standard_route_edges ?? []) {
    standardParents.set(child, [...(standardParents.get(child) ?? []), parent]);
  }
  return <details className="panel balance-detail"><summary>所选记录 V{run.source_revision} 的输入快照</summary>
    {run.mode === 'PERIODIC' ? <p>{periodicModeNames[settings.periodic_mode ?? 'MIN_STATIONS']} · 目标 CT {decimal(settings.target_ct ?? run.snapshot.target_ct)} 秒
      {settings.target_stations != null && ` · 目标 ${settings.target_stations} 站`}
      {settings.target_staff != null && ` · 目标 ${settings.target_staff} 人`}
      {settings.max_labor_balance_pct != null && ` · 人工线平衡率上限 ${settings.max_labor_balance_pct}%`}</p> : <>
      <p>目标 CT {decimal(settings.target_ct ?? run.snapshot.target_ct)} 秒 · 迁移上限 {settings.max_moves ?? '不限'} · 随机种子 {settings.seed}</p>
      <p>跨工位 {settings.allow_cross_station ? '允许' : '限制'} · 人工重分配 {settings.allow_reassign ? '允许' : '限制'} · 联动迁移 {settings.allow_groups ? '允许' : '限制'}</p>
    </>}
    {templateContext && <p>模板版本 {Object.entries(templateContext.templates).map(([code, version]) => code + ' V' + version).join('、') || '无已保存模板'}</p>}
    <div className="table-scroll capped"><table><thead><tr><th>工序</th><th>工位 / 资源</th><th>时间类型</th><th>直接前置实例</th><th>允许工位 / 能力 / 联动</th></tr></thead>
      <tbody>{run.snapshot.assignments.map(row => {
        const rule = run.snapshot.balance?.operations[row.id];
        const parents = new Set([...(rule?.predecessors ?? []), ...(standardParents.get(row.id) ?? [])]);
        const kind = rule?.time_kind ?? run.snapshot.resources.find(resource => resource.code === row.resource)?.resource_type;
        return <tr key={row.id}><td>{row.sequence} · {row.code}</td><td>{row.station} / {row.resource}</td>
          <td>{kind === 'MACHINE' ? '机器' : kind === 'OPERATOR' ? '人工' : '—'}</td>
          <td>{[...parents].join('、') || '—'}</td>
          <td>{[rule?.stations.join('、'), rule?.capabilities.join('、'), rule?.group].filter(Boolean).join(' / ') || '—'}</td></tr>;
      })}</tbody></table></div>
  </details>;
}

function ActionDialog({ action, project, sourceRevision, target, candidate, close, submit }: {
  action: Action; project: Project; sourceRevision?: number; target?: string | number | null; candidate?: Candidate;
  close: () => void; submit: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState(action.kind === 'save' ? 'V' + sourceRevision + ' · ' + (action.candidate.label ?? strategies[action.candidate.strategies[0]]) : '');
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const title = action.kind === 'save' ? '保存候选草稿' : action.kind === 'apply' ? '确认应用候选' : '确认回退项目';
  async function save() {
    setBusy(true);
    setFailure('');
    try { await submit(name); }
    catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }
  return <Modal title={title} onClose={close} busy={busy} onSubmit={event => { event.preventDefault(); void save(); }}
    footer={<><button type="button" className="button secondary" onClick={close} disabled={busy}>取消</button>
      <button className="button primary" disabled={busy}>{action.kind === 'save' ? '保存草稿' : action.kind === 'apply' ? '确认应用' : '确认回退'}</button></>}>
    <div className="stack">
      {action.kind === 'save' ? <label>草稿名称<input required maxLength={160} value={name} onChange={event => setName(event.target.value)}/></label>
        : <Notice>{action.kind === 'apply'
          ? '应用「' + action.draft.name + '」并保存为 V' + (project.revision + 1) + '？现有版本仍可在历史中恢复。'
          : '将 V' + action.version.revision + ' 的工艺配置恢复为新版本 V' + (project.revision + 1) + '？'}</Notice>}
      {action.kind === 'apply' && candidate && <div className="balance-apply-summary">
        <p>工作站 <strong>{project.result.station_count ?? project.stations.length} → {candidate.station_codes?.length ?? project.stations.length} 站</strong></p>
        {candidate.station_codes && candidate.station_codes.some((code, index) => code !== project.stations[index]) &&
          <p>工位顺序 <strong>{candidate.station_codes.join(' → ')}</strong></p>}
        <p>工序分配调整 <strong>{candidate.diffs.length} 道</strong>，其中跨工位 {candidate.diffs.filter(item => item.from_station !== item.to_station).length} 道</p>
        <p>整线 CT <strong>{decimal(project.result.ct)} → {decimal(candidate.result.ct)} 秒</strong></p>
        <p>人工线平衡率 <strong>{percent(project.result.line_balance)} → {percent(candidate.result.line_balance)}</strong></p>
        <p>工位线平衡率 <strong>{percent(project.result.station_balance ?? null)} → {percent(candidate.result.station_balance ?? null)}</strong></p>
        <p>参与人员 <strong>{project.result.operator_count} → {candidate.result.operator_count} 人</strong></p>
      </div>}
      {action.kind !== 'save' && target != null && Number(target) !== Number(project.target_ct) &&
        <Notice tone="warning">项目目标 CT 将从 {decimal(project.target_ct)} 秒改为 {decimal(target)} 秒。</Notice>}
      {failure && <Notice tone="error">{failure}</Notice>}
    </div>
  </Modal>;
}
