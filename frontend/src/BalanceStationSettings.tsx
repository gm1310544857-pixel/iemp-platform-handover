import { useState } from 'react';
import { api, request } from './api';
import type { LayoutSearch, StationLayout, Workbench } from './balanceTypes';
import type { Project } from './types';
import { errorText, Notice, PanelTitle } from './ui';

export const defaultLayoutSearch: LayoutSearch = {
  mode: 'AUTO', objective: 'STATIONS', count: null, minimum: null, maximum: null,
  allow_merge: true, allow_reassign: true, allow_add: false, allow_machine_move: false,
};

export function StationSearch({ project, busy, editable, start }: {
  project: Project; busy: boolean; editable: boolean; start: (params: LayoutSearch) => void;
}) {
  const [params, setParams] = useState(defaultLayoutSearch);
  const count = project.stations.length;
  function patch(fields: Partial<LayoutSearch>) { setParams(previous => ({ ...previous, ...fields })); }
  const numeric = (value: string) => value ? Number(value) : null;
  return <form className="panel form-panel" onSubmit={event => { event.preventDefault(); start(params); }}>
    <h2>旧版工位试算</h2>
    <p className="small muted">此入口沿用历史站内计算规则。连续生产排程请在首页选择优化目标。</p>
    <fieldset className="stack" disabled={!editable || busy}>
      <div className="actions">
        <label>工作站模式<select value={params.mode} onChange={event => patch({ mode: event.target.value as LayoutSearch['mode'] })}>
          <option value="AUTO">自动推荐（比较 {count} 站{count > 1 ? '与 ' + (count - 1) + ' 站' : ''}）</option>
          <option value="KEEP">保持当前 {count} 站</option><option value="EXACT">指定工作站数量</option>
        </select></label>
        {params.mode === 'EXACT' && <label>目标工作站数量<input required type="number" min={1} max={200} step={1} value={params.count ?? ''}
          onChange={event => patch({ count: numeric(event.target.value) })}/></label>}
        <button className="button primary" disabled={!count || !project.assignments.length}>搜索工作站方案</button>
      </div>
      <details className="balance-detail"><summary>高级搜索条件</summary>
        <div className="form-grid">
          <label>优化目标<select value={params.objective} onChange={event => patch({ objective: event.target.value as LayoutSearch['objective'] })}>
            <option value="STATIONS">工作站数量优先</option><option value="BALANCE">平衡率优先（固定人员和工位）</option>
            <option value="COMBINED">工作站与人员综合优化</option>
          </select></label>
          {params.mode === 'AUTO' && <>
            <label>最少工作站<input type="number" min={1} max={200} placeholder={String(Math.max(1, count - 1))}
              value={params.minimum ?? ''} onChange={event => patch({ minimum: numeric(event.target.value) })}/></label>
            <label>最多工作站<input type="number" min={1} max={200} placeholder={String(count)}
              value={params.maximum ?? ''} onChange={event => patch({ maximum: numeric(event.target.value) })}/></label>
          </>}
          <label className="balance-check"><input type="checkbox" checked={params.allow_merge} onChange={event => patch({ allow_merge: event.target.checked })}/>允许合并工作站</label>
          <label className="balance-check"><input type="checkbox" checked={params.allow_add} onChange={event => patch({ allow_add: event.target.checked })}/>允许启用已配置的备用工作站</label>
          <label className="balance-check"><input type="checkbox" checked={params.allow_reassign} onChange={event => patch({ allow_reassign: event.target.checked })}/>允许重分配有资质的操作员</label>
        </div>
      </details>
    </fieldset>
  </form>;
}

const blank: StationLayout = { name: '', physical_location: '', active: false, order: 99999, operators: [], machines: [], capabilities: [] };
const split = (value: string) => [...new Set(value.split(/[,，、]/).map(part => part.trim()).filter(Boolean))];

export function StationLayoutEditor({ work, endpoint, project, editable, onSaved }: {
  work: Workbench; endpoint: string; project: Project; editable: boolean; onSaved: (project: Project) => void;
}) {
  const [code, setCode] = useState(project.stations[0] ?? '');
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const [operation, setOperation] = useState<number>();
  const [phaseText, setPhaseText] = useState('');
  const picked = operation ? project.assignments.find(row => row.id === operation) : undefined;

  async function persist(layout: Record<string, StationLayout>, phases?: Record<number, {resource: string; seconds: string}[]>) {
    setBusy(true); setFailure('');
    try {
      const saved = await api<Project>(endpoint + '/layout', request('PUT', { revision: project.revision, stations: layout, phases }));
      onSaved(saved);
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }

  function savePhases() {
    if (!picked) return;
    const rows = phaseText.trim() ? phaseText.trim().split(/\r?\n/).map(line => line.trim().split(/\s+/)) : [];
    if (rows.some(row => row.length !== 2)) { setFailure('每行填写一个资源编号和阶段秒数，以空格分隔。'); return; }
    void persist({}, { [picked.id]: rows.map(([resource, seconds]) => ({ resource, seconds })) });
  }

  return <div className="stack">
    {failure && <Notice tone="error">{failure}</Notice>}
    <section className="panel">
      <PanelTitle title="工位布局" subtitle="维护实际作业点和已核实的人员可达位置。"
        actions={<label>工作站<select value={code} onChange={event => setCode(event.target.value)}>
          <option value="">新增备用工作站</option>{Object.entries(work.layout).map(([key, item]) =>
            <option key={key} value={key}>{key} · {item.active ? '已启用' : '备用 / 停用'}</option>)}
        </select></label>}/>
      <LayoutFields key={code + '/' + project.revision} code={code} layout={work.layout[code] ?? blank}
        project={project} editable={editable && !busy} formSave={(key, data) => {
          if (!code && work.layout[key]) { setFailure('工作站编号已存在，请从列表选择。'); return; }
          void persist({ [key]: data });
        }}/>
    </section>
    <section className="panel form-panel">
      <h2>人工与设备组合工时</h2>
      <p className="muted">按实际发生顺序填写。每行一个资源和阶段秒数，阶段总和须等于原标准工时。自动优化会分别安排这些阶段的资源占用。</p>
      <label>组合工时工序<select value={operation ?? ''} onChange={event => {
        const id = Number(event.target.value) || undefined;
        setOperation(id);
        setPhaseText(project.assignments.find(row => row.id === id)?.phases?.map(phase => phase.resource + ' ' + phase.seconds).join('\n') ?? '');
      }}><option value="">选择工序</option>{project.assignments.map(row => <option key={row.id} value={row.id}>{row.sequence} · {row.code} · {row.station} · {row.seconds} 秒</option>)}</select></label>
      {picked && <><label>阶段顺序<textarea rows={4} disabled={!editable || busy} value={phaseText} onChange={event => setPhaseText(event.target.value)}/></label>
        <div><button className="button primary" disabled={!editable || busy} onClick={savePhases}>保存工时拆分</button></div></>}
    </section>
  </div>;
}

function LayoutFields({ code, layout, project, editable, formSave }: {
  code: string; layout: StationLayout; project: Project; editable: boolean; formSave: (code: string, data: StationLayout) => void;
}) {
  const [id, setId] = useState(code);
  const [values, setValues] = useState(layout);
  const [capabilities, setCapabilities] = useState(layout.capabilities.join('，'));
  const patch = (fields: Partial<StationLayout>) => setValues(previous => ({ ...previous, ...fields }));
  return <form className="balance-template-editor stack" onSubmit={event => {
    event.preventDefault();
    formSave(id.trim(), { ...values, capabilities: split(capabilities) });
  }}>
    <fieldset className="form-grid" disabled={!editable}>
      <label>工作站编号<input disabled={Boolean(code)} required value={id} onChange={event => setId(event.target.value)}/></label>
      <label>工作站名称<input required={!values.active} value={values.name} onChange={event => patch({ name: event.target.value })}/></label>
      <label>物理位置<input required={!values.active} value={values.physical_location} onChange={event => patch({ physical_location: event.target.value })}/></label>
      <label>备用站插入顺序<input type="number" min={0} max={99999} value={values.order} onChange={event => patch({ order: Number(event.target.value) })}/></label>
      <label>已核实可到岗人员<select multiple value={values.operators} onChange={event => patch({ operators: Array.from(event.target.selectedOptions, option => option.value) })}>
        {project.resources.filter(item => item.resource_type === 'OPERATOR').map(item => <option key={item.code}>{item.code}</option>)}
      </select></label>
      <label>位置可支持的设备能力<input value={capabilities} onChange={event => setCapabilities(event.target.value)} placeholder="能力标签以逗号分隔"/></label>
    </fieldset>
    {editable && <div><button className="button primary">保存工位布局</button></div>}
  </form>;
}
