import { useState } from 'react';
import { resourceNames, type Assignment, type Project } from './types';
import type { Candidate, Draft, Run } from './balanceTypes';
import { runStatuses } from './balanceTypes';
import { IssueList } from './BalanceConstraints';
import { AnalysisComparison } from './Results';
import { decimal, Empty, Notice, PanelTitle } from './ui';

export function RunFeedback({ run, compact }: {run: Run; compact?: boolean}) {
  const info = run.output?.solver_info;
  const pending = run.output?.candidates.some(item => item.validation_status === 'PENDING');
  return <div className="stack">
    <Notice tone={run.template_stale ? 'warning' : run.status === 'FAILED' || run.status === 'INFEASIBLE' ? 'error' : 'info'}>
      <strong>{run.template_stale ? '计算依据已更新，请重新求解' : pending && !run.output?.candidates.some(item => item.validation_status === 'PASSED')
        ? '候选需调整' : run.status === 'COMPLETED' ? '当前找到的最佳可行方案' : runStatuses[run.status]}</strong>
      {info && <div className="small">{run.mode === 'PERIODIC' ? '周期调度' : '已评估 ' + info.evaluations + ' 个分配'}
        {info.elapsed_ms != null ? ' · ' + info.elapsed_ms + ' 毫秒' : ''}
        {info.stop === 'LIMIT' ? ' · 已达搜索上限' : ''}</div>}
    </Notice>
    {!!run.output?.station_attempts?.length && <section className="panel">
      <PanelTitle title="工作站数量尝试结果"/>
      <div className="table-scroll"><table><thead><tr><th>目标数量</th><th>当前搜索诊断</th></tr></thead><tbody>
        {run.output.station_attempts.map(item => <tr key={item.count}><td>{item.count} 站</td>
          <td><ul className="balance-issues">{item.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul></td></tr>)}
      </tbody></table></div>
    </section>}
    {(!compact || run.mode === 'STATIONS') && run.output?.issues && <IssueList issues={run.output.issues}/>}
  </div>;
}

export function BalanceComparison({ run, candidate, project, editable, onSave, onApply, compact }: {
  run: Run; candidate?: Candidate; project: Project; editable: boolean;
  onSave: (candidate: Candidate) => void; onApply: (draft: Draft) => void; compact?: boolean;
}) {
  const baseline = run.output?.baseline;
  const stale = project.revision !== run.source_revision;
  if (!baseline || !candidate) return <RunFeedback run={run} compact={compact}/>;
  const verified = candidate.validation_status === 'PASSED';
  const targetAllowed = !candidate.periodic_validated || Number(candidate.result.ct) <= Number(project.target_ct);
  const drafts = run.drafts.filter(draft => draft.candidate_id === candidate.id);

  return <div className="stack">
    <RunFeedback run={run} compact={compact}/>
    {!verified && <Notice tone="warning">当前草稿未通过应用校验，请查看校验问题。
      <IssueList issues={candidate.warnings}/>
    </Notice>}
    {stale && <Notice tone="warning">源版本 V{run.source_revision} 已变化。应用前请从当前版本重新优化。</Notice>}
    {!targetAllowed && <Notice tone="warning">此试算候选 CT 为 {decimal(candidate.result.ct)} 秒，超过项目目标 {decimal(project.target_ct)} 秒。可保存草稿，正式应用前需要达到项目目标。</Notice>}
    {verified && candidate.periodic_validated && !run.template_stale && <Notice>
      <strong>已通过连续生产校验</strong>
      <div>{candidate.proof === 'OPTIMAL' ? '已证明当前模型和目标下最优' : '已找到可行方案，最优性尚待证明'}</div>
    </Notice>}
    <CandidateActions key={candidate.id} drafts={drafts}
      onSave={editable && !stale && !run.template_stale && (!compact || !drafts.length) ? () => onSave(candidate) : undefined}
      onApply={editable ? onApply : undefined} applyDisabled={stale || run.template_stale || !verified || !targetAllowed}/>
    <AnalysisComparison before={baseline} after={candidate.result}/>
    <AllocationTable key={candidate.id} run={run} candidate={candidate}/>
    {run.mode === 'BOARD' && candidate.station_codes && candidate.station_codes.some((code, i) => code !== run.snapshot.stations[i]) &&
      <section className="panel form-panel"><h2>整站顺序</h2>
        <div>原方案 {run.snapshot.stations.join(' → ')}</div><div>草稿 {candidate.station_codes.join(' → ')}</div>
      </section>}
    {!!candidate.reordered_stations?.length && <section className="panel form-panel">
      <h2>工位内执行顺序</h2>
      {candidate.reordered_stations.map(station => <div key={station}><strong>{station}</strong> · {
        candidate.assignments.filter(row => row.station === station).map(row => row.code).join(' → ') || '无工序'}
      </div>)}
    </section>}
    {(candidate.engineering?.length || Object.keys(candidate.resource_stations ?? {}).length) ? <section className="panel form-panel">
      <h2>资源与工程变更</h2>
      <ul className="balance-issues">{Object.entries(candidate.resource_stations ?? {}).map(([resource, station]) =>
        <li key={resource}>{resource} → {station}</li>)}</ul>
      {candidate.engineering?.map(item => <Notice key={item} tone="warning">{item}</Notice>)}
    </section> : null}
  </div>;
}

function CandidateActions({ drafts, onSave, onApply, applyDisabled }: {
  drafts: Draft[]; onSave?: () => void; onApply?: (draft: Draft) => void; applyDisabled: boolean;
}) {
  const [selected, setSelected] = useState<number>();
  const draft = drafts.find(item => item.id === selected) ?? drafts.filter(item => !item.applied_revision).at(-1) ?? drafts.at(-1);
  if (!draft && !onSave) return null;
  return <div className="actions candidate-actions" role="group" aria-label="方案操作">
    {onSave && <button type="button" className="button primary" onClick={onSave}>{draft ? '另存方案' : '保存为新版本'}</button>}
    {draft && <>
      {drafts.length > 1 ? <select aria-label="已保存方案" value={draft.id} onChange={event => setSelected(Number(event.target.value))}>
        {drafts.map(item => <option key={item.id} value={item.id}>{item.name}{item.applied_revision ? ` · V${item.applied_revision}` : ''}</option>)}
      </select> : <span className="small muted">{draft.name}</span>}
      {draft.applied_revision ? <span className="pill success">已应用为 V{draft.applied_revision}</span> : onApply &&
        <button type="button" className="button secondary" disabled={applyDisabled} onClick={() => onApply(draft)}>应用此方案</button>}
    </>}
  </div>;
}

function stationByPoint(groups?: Record<string, string[]>) {
  return new Map(Object.entries(groups ?? {}).flatMap(([station, points]) => points.map(point => [point, station] as const)));
}

function AllocationTable({ run, candidate }: { run: Run; candidate: Candidate }) {
  const [changedOnly, setChangedOnly] = useState(false);
  const original = new Map(run.snapshot.assignments.map(row => [row.id, row]));
  const beforeStations = stationByPoint(run.snapshot.periodic?.station_groups);
  const afterStations = stationByPoint(candidate.station_groups);
  const stationResults = new Map(candidate.result.stations.map(row => [row.code, row]));
  const resources = new Map(run.snapshot.resources.map(item => [item.code, item.resource_type]));
  const diffs = new Map(candidate.diffs.map(item => [item.operation_id, item.reason]));
  const labelResources = (row: Assignment) => {
    const codes = row.phases?.length ? [...new Set(row.phases.map(phase => phase.resource))] : [row.resource];
    return codes.map(code => {
      const kind = resources.get(code);
      return kind ? code + ' · ' + resourceNames[kind] : code;
    }).join('、');
  };
  const rows = [...candidate.assignments].sort((a, b) => a.sequence - b.sequence).map(after => {
    const before = original.get(after.id);
    const station = afterStations.get(after.station) ?? after.station;
    const oldStation = before && (beforeStations.get(before.station) ?? before.station);
    const resource = labelResources(after);
    const oldResource = before && labelResources(before);
    return {
      after, before, station, oldStation, resource, oldResource,
      changed: !before || station !== oldStation || after.station !== before.station || oldResource !== resource || diffs.has(after.id),
    };
  });
  const changedCount = rows.filter(item => item.changed).length;
  const groups = new Map<string, typeof rows>();
  if (!changedOnly && candidate.station_groups) {
    for (const station of Object.keys(candidate.station_groups)) groups.set(station, []);
  }
  for (const item of rows) {
    if (changedOnly && !item.changed) continue;
    const group = groups.get(item.station);
    if (group) group.push(item);
    else groups.set(item.station, [item]);
  }
  const verified = candidate.validation_status === 'PASSED';
  return <section className="panel">
    <PanelTitle title="优化后工序分配表" subtitle={rows.length + ' 道工序 · ' + changedCount + ' 道有调整'}
      actions={<label className="balance-check"><input type="checkbox" checked={changedOnly} onChange={event => setChangedOnly(event.target.checked)}/>仅看变动</label>}/>
    {groups.size ? <div className="table-scroll allocation-scroll" tabIndex={0} role="region" aria-label="工序分配">
      <table className="balance-table allocation-table" aria-label="优化后工序分配表">
        <thead><tr><th scope="col">序号</th><th scope="col">工作站</th><th scope="col">类别</th><th scope="col">工序编号</th>
          <th scope="col">原始工序名称</th><th scope="col" className="allocation-time">工时（秒）</th>
          <th scope="col">分配资源</th><th scope="col">校验状态</th></tr></thead>
        {[...groups].map(([station, items]) => {
          const points = candidate.station_groups?.[station];
          const stationCT = stationResults.get(station)?.ct;
          return <tbody key={station}>
            <tr className="allocation-station"><th scope="rowgroup" colSpan={8}>
              <strong>工作站 {station}</strong>
              {points && (points.length > 1 || points[0] !== station) && <span>作业点 {points.join('、')}</span>}
              {stationCT != null && <span>工作站 CT {decimal(stationCT)} 秒</span>}
            </th></tr>
            {!items.length && <tr><td colSpan={8} className="muted">此工作站无工序</td></tr>}
            {items.map(({ after, before, oldStation, resource, oldResource, changed }) =>
              <tr key={after.id} className={changed ? 'allocation-changed' : undefined}>
                <td>{after.sequence}</td>
                <td><strong>{station}</strong>
                  {station !== after.station && <small>作业点 {after.station}</small>}
                  {before && before.station !== after.station && <small>原作业点 {before.station}</small>}
                  {oldStation && oldStation !== station && <small>原工作站 {oldStation}</small>}</td>
                <td>{after.category}</td><td className="allocation-code">{after.code}</td><td>{after.name}</td>
                <td className="allocation-time"><strong>{decimal(after.seconds)}</strong>
                  {after.operation_version != null && <small>V{after.operation_version}</small>}</td>
                <td className="allocation-resource">{resource}
                  {oldResource && oldResource !== resource && <small>原资源 {oldResource}</small>}</td>
                <td><div className="allocation-status">
                  <span className={verified && !run.template_stale ? 'pill success' : 'pill warning'}>
                    {run.template_stale ? '需重算' : verified ? '通过' : '待复核'}
                  </span>
                  {changed && <span className="pill neutral" title={diffs.get(after.id)}>已调整</span>}
                </div></td>
              </tr>)}
          </tbody>;
        })}
      </table>
    </div> : <Empty>{changedOnly ? '此方案的工位和资源分配未变动。' : '此方案没有工序。'}</Empty>}
  </section>;
}
