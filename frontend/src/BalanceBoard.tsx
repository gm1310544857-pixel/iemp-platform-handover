import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { GripVertical, Plus, RotateCcw, Undo2, Redo2, Save, Trash2 } from 'lucide-react';
import { api, request } from './api';
import { resourceNames, type Project, type Result } from './types';
import type { BoardAssignment, Candidate, Issue, RunSummary, Workbench } from './balanceTypes';
import { decimal, Empty, errorText, Notice, PanelTitle, percent } from './ui';

interface Preview { candidate: Candidate | null; issues: Issue[] }
interface BoardStep { rows: BoardAssignment[]; label: string; closedStations: string[]; addedStations: string[] }
export interface BoardMetricsPreview { revision: number; stationCount: number; result?: Result }

export function BottleneckLoads({ work }: {work: Workbench}) {
  const report = work.bottlenecks;
  return <section className="panel">
    <PanelTitle title="工位负荷" subtitle={report.target_delta == null ? undefined :
      '瓶颈工位 ' + (report.critical_stations.join('、') || '—') + ' · 实际 CT − 目标 CT ' + decimal(report.target_delta) + ' 秒'}/>
    <div className="table-scroll"><table><thead><tr><th>工位</th><th>工位 CT</th><th>合计工作量</th><th>人工 / 设备</th><th>资源占用</th><th>节拍限制</th></tr></thead>
      <tbody>{report.stations.map(row => <tr key={row.code}><td><strong>{row.code}</strong></td><td>{decimal(row.ct)} 秒</td>
        <td>{decimal(Number(row.human) + Number(row.machine))} 秒</td><td>{decimal(row.human)} / {decimal(row.machine)} 秒</td>
        <td>{Object.entries(row.resources).map(([code, load]) => code + ' ' + decimal(load) + ' 秒').join('、') || '—'}</td>
        <td>{[report.critical_stations.includes(row.code) && '工位瓶颈',
          ...row.critical_resources.map(code => (work.kinds?.[code] === 'MACHINE' ? '设备 ' : '人员 ') + code),
          row.flow_wait && (row.precedence_count ? '前序等待 / 串行排程' : '串行排程')].filter(Boolean).join(' · ') || '—'}</td>
      </tr>)}</tbody></table></div>
  </section>;
}

export function BalanceBoard({ project, baseline, endpoint, work, editable, onPreviewChange, onSaved, onMerge }: {
  project: Project; baseline: Result; endpoint: string; work: Workbench; editable: boolean;
  onPreviewChange: (preview: BoardMetricsPreview | undefined) => void;
  onSaved: (run: RunSummary) => void; onMerge: (station: string) => void;
}) {
  const [history, setHistory] = useState<BoardStep[]>(() => [{ rows: project.assignments.map(({ id, station, resource }) =>
    ({ id, station, resource })), label: '保存方案 V' + project.revision, closedStations: [], addedStations: [] }]);
  const [cursor, setCursor] = useState(0);
  const [selected, setSelected] = useState<number>();
  const [target, setTarget] = useState('');
  const [resource, setResource] = useState('');
  const [hover, setHover] = useState<{station: string; before?: number}>();
  const [validation, setValidation] = useState<{step: BoardStep; data: Preview}>();
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const activeDrag = useRef<number | undefined>(undefined);
  const step = history[cursor];
  const preview = validation?.step === step ? validation.data : undefined;
  const result = cursor ? preview?.candidate?.result : baseline;
  const operations = new Map(project.assignments.map(row => [row.id, row]));
  const beginning = (station: string) => step.rows.find(item => item.station === station)?.id;
  const stationGroups = work.station_groups ?? Object.fromEntries(project.stations.map(point => [point, [point]]));
  const fresh = step.addedStations.filter(point => !project.stations.includes(point));
  const points = [...project.stations, ...fresh];
  const openGroups: {group?: string; added?: string; points: string[]}[] = [];
  for (const [group, members] of Object.entries(stationGroups)) {
    if (step.closedStations.includes(group)) continue;
    for (const point of members) {
      if (step.addedStations.includes(point)) openGroups.push({added: point, points: [point]});
      else if (openGroups.at(-1)?.group === group) openGroups.at(-1)!.points.push(point);
      else openGroups.push({group, points: [point]});
    }
  }
  for (const point of fresh) openGroups.push({added: point, points: [point]});
  const occupied = new Set([...step.rows.map(row => row.station), ...(work.machine_points ?? [])]);
  const lanes = openGroups.flatMap(({group, added, points}, index) => {
    const active = points.filter(point => occupied.has(point));
    return (active.length ? active : points.slice(0, 1)).map(station => ({station, group, added, number: index + 1, empty: !active.length}));
  });
  const stationCount = openGroups.length;

  useLayoutEffect(() => {
    onPreviewChange(cursor ? {revision: project.revision, stationCount, result: preview?.candidate?.result} : undefined);
  }, [cursor, project.revision, preview, stationCount, onPreviewChange]);

  function resourceOptions(id: number, station: string) {
    const options = work.options[id] ?? [];
    return options.filter(option => fresh.includes(station) ? work.kinds[option.resource] === 'OPERATOR' : option.station === station)
      .map(option => option.resource);
  }

  function proposal(id: number, station: string, before?: number, prefer?: string): {rows: BoardAssignment[]; label: string} {
    const from = step.rows.find(row => row.id === id)!;
    if (station !== from.station && work.kinds[operations.get(id)!.resource] === 'MACHINE')
      throw new Error('设备绑定工序只能在原作业点调整顺序。');
    const options = resourceOptions(id, station);
    const chosen = prefer ?? options.find(code => code === from.resource) ?? options[0];
    const moving = { ...from, station, resource: chosen ?? from.resource };
    if (before === id) {
      return { rows: step.rows.map(row => row.id === id ? moving : row),
        label: (operations.get(id)?.code ?? id) + ' · 调整执行资源' };
    }
    const rows = step.rows.filter(row => row.id !== id);
    const index = before == null ? rows.length : rows.findIndex(row => row.id === before);
    rows.splice(index < 0 ? rows.length : index, 0, moving);
    return { rows, label: (operations.get(id)?.code ?? id) +
      (station === from.station ? ' · 调整同站顺序' : ' · ' + from.station + ' → ' + station) };
  }

  useEffect(() => {
    if (!cursor) return;
    const controller = new AbortController();
    api<Preview>(endpoint + '/board/preview', { ...request('POST', {
      revision: project.revision, assignments: step.rows, station_order: project.stations, periodic: true,
      closed_stations: step.closedStations,
      added_stations: step.addedStations,
    }), signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setValidation({step, data});
    }).catch(error => {
      if (!controller.signal.aborted) setValidation({step, data: {candidate: null,
        issues: [{ code: 'BOARD_REQUEST', message: errorText(error), severity: 'ERROR', operation_id: null }]}});
    });
    return () => controller.abort();
  }, [cursor, endpoint, project.revision, project.stations, step]);

  function record(next: BoardStep) {
    setHistory(previous => [...previous.slice(0, cursor + 1), next]);
    setCursor(cursor + 1);
    setSelected(undefined);
  }

  function addStation() {
    setFailure('');
    if (step.closedStations.length) {
      record({ ...step, label: '恢复空工作站', closedStations: step.closedStations.slice(0, -1) });
      return;
    }
    const reopen = work.reopenable_points?.find(point => !step.addedStations.includes(point));
    const taken = new Set([...points, ...Object.keys(work.layout)]);
    let number = 1;
    while (taken.has('ST' + number)) number++;
    const added = reopen ?? 'ST' + number;
    record({ ...step, label: '新增工作站 ' + added, addedStations: [...step.addedStations, added] });
  }

  function move(id: number, station: string, before?: number, prefer?: string) {
    setHover(undefined);
    activeDrag.current = undefined;
    if (busy || !editable || work.locked.includes(id)) return;
    setFailure('');
    try {
      const draft = proposal(id, station, before, prefer);
      const order = new Map(points.map((point, index) => [point, index]));
      draft.rows.sort((a, b) => order.get(a.station)! - order.get(b.station)!);
      if (draft.rows.every((row, index) => row.id === step.rows[index].id &&
          row.station === step.rows[index].station && row.resource === step.rows[index].resource)) return;
      record({ ...step, ...draft });
    } catch (error) { setFailure(errorText(error)); }
  }

  async function save() {
    setBusy(true);
    setFailure('');
    try {
      onSaved(await api<RunSummary>(endpoint + '/board/draft', request('POST', {
        revision: project.revision, assignments: step.rows, station_order: project.stations, periodic: true,
        closed_stations: step.closedStations,
        added_stations: step.addedStations,
      })));
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }

  function over(station: string, before?: number) {
    if (!activeDrag.current || (hover?.station === station && hover.before === before)) return;
    setHover({ station, before });
  }
  const focus = selected ? step.rows.find(row => row.id === selected) : undefined;
  const resourceChoices = project.resources.map(item =>
    <option key={item.code} value={item.code}>{item.code} · {resourceNames[item.resource_type]}</option>);

  return <div className="stack">
    <section className="panel">
      <PanelTitle title="工位负荷看板"
        actions={<>{editable && <button className="button secondary" disabled={busy || !step.rows.length} onClick={addStation}><Plus size={15}/> 新增工作站</button>}
          <button className="button secondary" disabled={busy || !cursor} onClick={() => { setCursor(cursor - 1); setFailure(''); }}><Undo2 size={15}/> 撤销</button>
          <button className="button secondary" disabled={busy || cursor + 1 >= history.length} onClick={() => { setCursor(cursor + 1); setFailure(''); }}><Redo2 size={15}/> 恢复</button>
          <button className="button secondary" disabled={busy || history.length < 2} onClick={() => { setHistory(history.slice(0, 1)); setCursor(0); setFailure(''); }}><RotateCcw size={15}/> 放弃调整</button>
          {editable && <button className="button primary" disabled={busy || !cursor} onClick={() => void save()}><Save size={15}/> 保存人工草稿</button>}</>}/>
      {failure && <Notice tone="error">{failure}</Notice>}
      <div className="panel-foot balance-board-drop-status" role="status">
        {hover ? <>放置到 {hover.station}</> : cursor && !preview ? '正在校验当前试排…'
          : '拖动卡片调整试排，也可点击卡片选择工位或资源。'}
      </div>
      {!!preview?.issues.length && <Notice tone="warning">
        <strong>{preview.candidate ? '试排待调整，可继续拖动或保存草稿。' : '当前试排无法校验。'}</strong>
        <ul>{preview.issues.map((item, index) => <li key={index}>{item.message}</li>)}</ul>
      </Notice>}
      {!project.stations.length && <Empty>请先在工艺配置保存工位与工序。</Empty>}
      <div className="balance-board">
        {lanes.map(({ station, group, added, number, empty }) => {
          const rows = step.rows.filter(row => row.station === station);
          const load = rows.reduce((sum, row) => sum + Number(operations.get(row.id)?.seconds ?? 0), 0);
          return <section key={station} className={'balance-lane' + (hover?.station === station ? ' drop-target' : '')}
            aria-label={'工位 ' + station}
            onDragOver={event => {
              if (activeDrag.current) { event.preventDefault(); over(station); }
            }}
            onDrop={event => {
              event.preventDefault();
              if (activeDrag.current) move(activeDrag.current, station);
            }}>
            <header>
              <div className="balance-lane-title">
                <strong>工作站 ST{number}</strong>
                {editable && empty && stationCount > 1 && (added || group && !stationGroups[group].some(point => step.addedStations.includes(point))) &&
                  <button className="text-button" type="button" disabled={busy}
                  aria-label={'删除空工作站 ST' + number} title="删除空工作站" onClick={() => {
                    setFailure('');
                    record({ ...step, label: '删除空工作站 ST' + number,
                      closedStations: added ? step.closedStations : [...step.closedStations, group!],
                      addedStations: added ? step.addedStations.filter(point => point !== added) : step.addedStations });
                  }}><Trash2 size={15}/></button>}
              </div>
              <span>{station}{work.layout[station]?.name ? ' · ' + work.layout[station].name : ''}{!rows.length && ' · 空工位'}</span>
              <span>{rows.length} 道 · CT {decimal(stationCT(result, station))} 秒 · 工作量 {decimal(load)} 秒</span>
              <div className="balance-lane-load" aria-hidden="true"><i style={{ width: Math.min(100, 100 * Number(stationCT(result, station) ?? 0) / Number(project.target_ct)) + '%' }}/></div></header>
            {rows.map(row => {
              const op = operations.get(row.id)!;
              const locked = work.locked.includes(row.id);
              const pending = work.pending.includes(row.id);
              const group = Object.entries(work.groups).find(([, ids]) => ids.includes(row.id))?.[0];
              const kind = work.kinds[row.resource];
              const showResourcePicker = editable && !locked;
              return <div key={row.id} className="balance-op-card"><button type="button" className={'balance-op' + (hover?.before === row.id ? ' drop-before' : '')}
                draggable={editable && !locked && !busy} aria-label={op.sequence + ' ' + op.code}
                onClick={() => { setSelected(row.id); setTarget(row.station); setResource(row.resource); }}
                onDragStart={event => { if (locked) { event.preventDefault(); return; }
                  event.dataTransfer.setData('text/plain', String(row.id)); event.dataTransfer.effectAllowed = 'move';
                  activeDrag.current = row.id; }}
                onDragEnd={() => { activeDrag.current = undefined; setHover(undefined); }}
                onDragOver={event => { if (activeDrag.current) { event.preventDefault(); event.stopPropagation(); over(station, row.id); } }}
                onDrop={event => { event.preventDefault(); event.stopPropagation(); if (activeDrag.current) void move(activeDrag.current, station, row.id); }}>
                <strong>{editable && !locked && <GripVertical size={14}/>} {op.code} <small>{decimal(op.seconds)} 秒</small></strong>
                <span translate="no">{op.name}</span>{!showResourcePicker && <span>{row.resource} · {op.phases?.length ? '人工＋设备' : kind === 'MACHINE' ? '机器' : '人工'}
                  {' · '}{locked ? (op.phases?.length ? '组合工时绑定' : '已锁定')
                    : kind === 'MACHINE' ? '可同站调整' : '可跨站试排'}
                  {pending && ' · 配置异常'}</span>}
                {group && <span>联动组 {group}</span>}
              </button>{showResourcePicker && <select className="balance-op-resource" aria-label={op.sequence + ' ' + op.code + ' 执行资源'}
                value={row.resource} disabled={busy} onChange={event => move(row.id, station, row.id, event.target.value)}>
                {resourceChoices}
              </select>}</div>;
            })}
            <div className="balance-drop-tail">放置到末尾</div>
          </section>;
        })}
      </div>
      {focus && selected != null && <div className="balance-template-editor stack">
        <strong>{operations.get(selected)?.code} · 当前 {focus.station} / {focus.resource}</strong>
        {work.locked.includes(selected) ? <Notice tone="warning">此工序已锁定或绑定组合工时，保留原分配。</Notice> :
          <div className="actions">
            <label>目标工位<select value={target} onChange={event => {
              setTarget(event.target.value);
              const options = resourceOptions(selected, event.target.value);
              setResource(options.find(code => code === focus.resource) ?? options[0] ?? focus.resource);
            }}>{(work.kinds[operations.get(selected)!.resource] === 'MACHINE' ? [focus.station] : lanes.map(lane => lane.station))
              .map(code => <option key={code}>{code}</option>)}</select></label>
            <label>目标资源<select value={resource} onChange={event => setResource(event.target.value)}>
              {resourceChoices}
            </select></label>
            <button className="button secondary" disabled={!editable || busy || !resource}
              onClick={() => void move(selected, target, beginning(target), resource)}>移至工位首位</button>
            <button className="button primary" disabled={!editable || busy || !resource}
              onClick={() => void move(selected, target, undefined, resource)}>调整到末尾</button>
          </div>}
        <button className="text-button" onClick={() => setSelected(undefined)}>收起</button>
      </div>}
    </section>
    <section className="stack" aria-label="人工草稿指标">
      {preview?.candidate?.validation_status === 'PASSED' && <Notice>试排已通过周期校验，目标 CT 已满足。</Notice>}
      <section className="panel"><PanelTitle title="人员与设备占用"/>
        <div className="table-scroll"><table><thead><tr><th>资源</th><th>类型</th><th>工作量</th><th>利用率</th></tr></thead><tbody>
          {[...(result?.operators ?? []).map(row => ({ ...row, kind: '人工' })), ...(result?.machines ?? []).map(row => ({ ...row, kind: '设备' }))].map(row =>
            <tr key={row.code}><td>{row.code}</td><td>{row.kind}</td><td>{decimal(row.workload)} 秒</td><td>{percent(row.utilization ?? null)}</td></tr>)}
        </tbody></table></div>
      </section>
      {editable && <section className="panel form-panel"><h2>工作站合并</h2>
        <div className="actions"><button className="button secondary" disabled={project.stations.length < 2 || busy}
            onClick={() => onMerge('')}>设置相邻工作站合并</button></div>
        {cursor > 0 && <p className="small muted">合并搜索基于当前保存版本。可先保存此人工草稿以保留调整。</p>}
      </section>}
      {history.length > 1 && <section className="panel form-panel"><h2>调整历史</h2>
        <ol>{history.map((item, index) => <li key={index}><button className="text-button" aria-current={cursor === index ? 'step' : undefined}
          disabled={busy} onClick={() => setCursor(index)}>{item.label}{cursor === index ? ' · 当前' : ''}</button></li>)}</ol></section>}
    </section>
  </div>;
}

function stationCT(result: Result | undefined, station: string) {
  return result?.stations.find(row => row.points ? row.points.includes(station) : row.code === station)?.ct ?? null;
}
