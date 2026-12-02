import { confirmAction } from './i18n/Language';
import { useState } from 'react';
import { Lock, Pencil } from 'lucide-react';
import type { Assignment, Project } from './types';
import { resourceNames } from './types';
import type { BalanceView, Binding, Constraint, Issue, Policy, QuickView, StationMode } from './balanceTypes';
import { stationModes } from './balanceTypes';
import { decimal, Empty, errorText, Modal, Notice, PanelTitle } from './ui';
import { BalanceFlow } from './BalanceFlow';

export function IssueList({ issues }: {issues: Issue[]}) {
  const errors = issues.filter(item => item.severity === 'ERROR');
  const warnings = issues.filter(item => item.severity === 'WARNING');
  const list = (items: Issue[]) => <ul className="balance-issues">{items.map((item, index) =>
    <li key={item.code + '-' + (item.operation_id ?? '') + '-' + index}>{item.message}</li>)}</ul>;
  return <div className="stack">
    {errors.length > 0 && <Notice tone="error">{list(errors)}</Notice>}
    {warnings.length > 0 && <details className="balance-detail"><summary>查看 {warnings.length} 项校验提示</summary>{list(warnings)}</details>}
  </div>;
}

export function BalanceConstraints({ project, view, editable, save, initialOperation, quick }: {
  project: Project; view: BalanceView; editable: boolean; save: (policy: Policy) => Promise<void>; initialOperation?: number; quick?: QuickView;
}) {
  const [search, setSearch] = useState('');
  const [station, setStation] = useState('');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<number[]>([]);
  const [mode, setMode] = useState<'table' | 'flow'>('table');
  const [dialog, setDialog] = useState<Assignment | 'batch' | 'bindings' | undefined>(() => project.assignments.find(row => row.id === initialOperation));
  const inherited = quick?.inherited ?? {};
  const operations = { ...view.policy.operations };
  for (const id of Object.keys(inherited).map(Number)) operations[id] = quick!.operations[id];
  const shownView = { ...view, policy: { ...view.policy, operations }, eligibility: quick?.eligibility ?? view.eligibility,
    issues: quick?.issues ?? view.issues };
  const categories = Array.from(new Set(project.assignments.map(row => row.category)));
  const term = search.trim().toLocaleLowerCase();
  const filtered = project.assignments.filter(row =>
    (!station || row.station === station) && (!category || row.category === category)
    && (!term || (row.code + ' ' + row.name).toLocaleLowerCase().includes(term)));
  const size = 15;
  const pages = Math.max(1, Math.ceil(filtered.length / size));
  const current = Math.min(page, pages - 1);
  const visible = filtered.slice(current * size, (current + 1) * size);

  async function persist(policy: Policy) {
    await save(policy);
    setDialog(undefined);
  }

  return <div className="stack">
    <section className="panel">
      <PanelTitle title="工序与资源约束" subtitle="可设置固定工位、前置关系、人员资质和设备能力。"
        actions={<>
          <button className="button secondary" onClick={() => setDialog('bindings')}>工位资源与资质</button>
          {editable && <button className="button secondary" disabled={!selected.length} onClick={() => setDialog('batch')}>批量设置（{selected.length}）</button>}
        </>}/>
      <div className="tabs"><button className={mode === 'table' ? 'active' : ''} onClick={() => setMode('table')}>工序表</button>
        <button className={mode === 'flow' ? 'active' : ''} onClick={() => setMode('flow')}>流程关系图</button></div>
      <div className="balance-toolbar">
        <input aria-label="搜索约束工序" placeholder="搜索工序编号或名称" value={search} onChange={event => { setSearch(event.target.value); setPage(0); }}/>
        <select aria-label="约束工位筛选" value={station} onChange={event => { setStation(event.target.value); setPage(0); }}>
          <option value="">所有工位</option>{project.stations.map(code => <option key={code}>{code}</option>)}
        </select>
        <select aria-label="约束分类筛选" value={category} onChange={event => { setCategory(event.target.value); setPage(0); }}>
          <option value="">所有分类</option>{categories.map(code => <option key={code}>{code}</option>)}
        </select>
      </div>
      {mode === 'flow' ? <BalanceFlow rows={filtered} view={shownView} open={setDialog}/> : <>
        {visible.length ? <div className="table-scroll"><table className="balance-table"><thead><tr>
          {editable && <th><input type="checkbox" aria-label="全选本页工序" checked={visible.every(row => selected.includes(row.id))}
            onChange={event => setSelected(previous => event.target.checked
              ? [...new Set([...previous, ...visible.map(row => row.id)])]
              : previous.filter(id => !visible.some(row => row.id === id)))}/></th>}
          <th>序号</th><th>工位</th><th>工序</th><th>工时（秒）</th><th>实际资源</th><th>直接前置</th>
          <th>工位适用 / 设备能力</th><th>约束状态</th><th>操作</th>
        </tr></thead><tbody>{visible.map(row => {
          const rule = operations[row.id];
          const eligibility = shownView.eligibility[row.id];
          const error = shownView.issues.some(item => item.operation_id === row.id && item.severity === 'ERROR');
          const kind = project.resources.find(resource => resource.code === row.resource)?.resource_type;
          return <tr key={row.id}>
            {editable && <td><input type="checkbox" aria-label={'选择工序 ' + row.sequence} checked={selected.includes(row.id)}
              onChange={event => setSelected(previous => event.target.checked ? [...previous, row.id] : previous.filter(id => id !== row.id))}/></td>}
            <td>{row.sequence}</td><td>{row.station}</td>
            <td translate="no"><strong>{row.code}</strong><div className="muted small">{row.category} · {row.name}</div></td>
            <td>{decimal(row.seconds)}</td><td>{row.resource}<div className="muted small">{kind && resourceNames[kind]}</div></td>
            <td>{eligibility.predecessors.length}</td><td>{stationModes[rule.mode]}
              <div className="muted small">{eligibility.stations.join('、') || '无有效工位'}{rule.capabilities.length ? ' · ' + rule.capabilities.join('、') : ''}</div></td>
            <td><span className={'pill ' + (error ? 'warning' : 'success')}>
              {error ? '约束异常' : inherited[row.id] ? '继承模板' : eligibility.movable ? '可调整' : '原分配'}</span>
              {rule.locked && <span className="balance-lock"><Lock size={13}/> 已锁定</span>}</td>
            <td><button className="text-button" onClick={() => setDialog(row)}><Pencil size={13}/> {editable ? '编辑' : '查看'}</button></td>
          </tr>;
        })}</tbody></table></div> : <Empty>没有匹配的已保存工序。</Empty>}
        <div className="panel-foot balance-page">
          <span>共 {filtered.length} 条工序</span>
          <div className="row-actions"><button className="button secondary" disabled={current === 0} onClick={() => setPage(current - 1)}>上一页</button>
            <span>{current + 1} / {pages}</span>
            <button className="button secondary" disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}>下一页</button></div>
        </div>
      </>}
    </section>
    {dialog === 'bindings' && <BindingsDialog project={project} view={view}
      requiredCategories={Object.values(operations).flatMap(rule => rule.required_qualifications ?? [])} editable={editable} close={() => setDialog(undefined)} save={persist}/>}
    {dialog === 'batch' && <BatchDialog project={project} policy={view.policy} operations={operations} inherited={inherited} selected={selected}
      close={() => setDialog(undefined)} save={persist}/>}
    {dialog && typeof dialog === 'object' && <OperationDialog project={project} view={shownView} basePolicy={view.policy} row={dialog} editable={editable}
      inherited={inherited[dialog.id]}
      close={() => setDialog(undefined)} save={persist}/>}
  </div>;
}

const names = (text: string) => Array.from(new Set(text.split(/[,，\n、]/).map(part => part.trim()).filter(Boolean)));
const selectedValues = (select: HTMLSelectElement) => Array.from(select.selectedOptions, option => option.value);

function OperationDialog({ project, view, basePolicy, row, editable, close, save, inherited }: {
  project: Project; view: BalanceView; basePolicy: Policy; row: Assignment; editable: boolean; close: () => void;
  save: (policy: Policy) => Promise<void>; inherited?: {category: string; revision: number};
}) {
  const [rule, setRule] = useState(view.policy.operations[row.id]);
  const [tags, setTags] = useState(rule.capabilities.join('，'));
  const [qualifications, setQualifications] = useState((rule.required_qualifications ?? []).join('，'));
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const eligibility = view.eligibility[row.id];
  const change = (fields: Partial<Constraint>) => setRule(previous => ({ ...previous, ...fields }));
  async function submit() {
    setBusy(true);
    setFailure('');
    try {
      await save({ ...basePolicy, operations: { ...basePolicy.operations,
        [row.id]: { ...rule, template_override: Boolean(inherited) || rule.template_override,
          capabilities: names(tags), required_qualifications: names(qualifications) } } });
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }
  return <Modal title={(editable ? '编辑约束 · ' : '工序约束 · ') + row.sequence + ' ' + row.code} onClose={close}
    drawer busy={busy} onSubmit={event => { event.preventDefault(); if (editable) void submit(); }}
    footer={<><button type="button" className="button secondary" disabled={busy} onClick={close}>{editable ? '取消' : '关闭'}</button>
      {editable && <button className="button primary" disabled={busy}>保存约束</button>}</>}>
    <div className="stack">
      <p className="muted"><span translate="no">{row.name}</span> · {row.station} / {row.resource} · {decimal(row.seconds)} 秒</p>
      {inherited && <Notice>当前继承 {inherited.category} 模板 V{inherited.revision}。在此保存将成为本项目覆盖。</Notice>}
      <IssueList issues={view.issues.filter(issue => issue.operation_id === row.id)}/>
      <fieldset className="form-grid" disabled={!editable || busy}>
        <label className="span-two">直接前置工序<select multiple size={7} value={rule.predecessors.map(String)}
          onChange={event => change({ predecessors: selectedValues(event.currentTarget).map(Number) })}>
          {project.assignments.filter(item => item.id !== row.id).map(item => <option value={item.id} key={item.id}>
            {item.sequence} · {item.code} · {item.station}</option>)}</select>
          <small className="muted">按住 Ctrl 或 Command 多选。间接前置工序由系统推导。</small>
        </label>
        <label>工位适用模式<select value={rule.mode} onChange={event => change({ mode: event.target.value as StationMode, stations: [row.station] })}>
          {Object.entries(stationModes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label>时间类型<select value={rule.time_kind ?? ''} onChange={event => change({ time_kind: (event.target.value || null) as Constraint['time_kind'] })}>
          <option value="">沿用工时记录或实际资源</option><option value="OPERATOR">人工占用</option><option value="MACHINE">设备自动运行</option>
        </select></label>
        {rule.mode === 'FIXED' && <label className="span-two">固定工位<select required value={rule.stations[0] || ''} onChange={event => change({ stations: [event.target.value] })}>
          {project.stations.map(code => <option key={code}>{code}</option>)}</select></label>}
        {rule.mode === 'SELECTED' && <label className="span-two">允许工位<select multiple required value={rule.stations}
          onChange={event => change({ stations: selectedValues(event.currentTarget) })}>{project.stations.map(code => <option key={code}>{code}</option>)}</select></label>}
        <label>所需设备能力<input value={tags} placeholder="多个标签用逗号分隔" onChange={event => setTags(event.target.value)}/></label>
        <label>联动作业组<input value={rule.group ?? ''} maxLength={80} onChange={event => change({ group: event.target.value || null })}/></label>
        <label className="balance-check"><input type="checkbox" checked={rule.locked} onChange={event => change({ locked: event.target.checked })}/>锁定当前工位及资源</label>
        <label>额外人员资质类别<input value={qualifications} onChange={event => setQualifications(event.target.value)}/></label>
        <label className="balance-check"><input type="checkbox" checked={Boolean(inherited || rule.template_override)} disabled={Boolean(inherited)}
          onChange={event => change({ template_override: event.target.checked })}/>本项目覆盖类别模板</label>
        <label className="span-two">备注及确认依据<textarea rows={3} maxLength={3000} value={rule.notes} onChange={event => change({ notes: event.target.value })}/></label>
      </fieldset>
      <div className="balance-detail"><strong>已保存约束下的有效工位</strong> {eligibility.stations.join('、') || '无'}
        {eligibility.ancestors.length > eligibility.predecessors.length && <p className="muted">另有 {eligibility.ancestors.length - eligibility.predecessors.length} 条间接前置关系</p>}
        <ul className="balance-issues">{Object.entries(eligibility.excluded).map(([code, reason]) => <li key={code}>{code} · {reason}</li>)}</ul>
      </div>
      {failure && <Notice tone="error">{failure}</Notice>}
    </div>
  </Modal>;
}

function BatchDialog({ project, policy, operations: effective, inherited, selected, close, save }: {
  project: Project; policy: Policy; operations: Policy['operations']; inherited: QuickView['inherited'];
  selected: number[]; close: () => void; save: (policy: Policy) => Promise<void>;
}) {
  const [mode, setMode] = useState<StationMode | ''>('');
  const [stations, setStations] = useState<string[]>([]);
  const [lock, setLock] = useState('');
  const [setCapabilities, setSetCapabilities] = useState(false);
  const [tags, setTags] = useState('');
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit() {
    if (!confirmAction('确认更新已选的 ' + selected.length + ' 条工序约束？')) return;
    setBusy(true);
    setFailure('');
    const operations = { ...policy.operations };
    for (const key of selected) {
      const rule = effective[key];
      if (!rule) continue;
      operations[key] = { ...rule, template_override: Boolean(inherited[key]) || rule.template_override,
        mode: mode || rule.mode,
        stations: mode === 'FIXED' ? [project.assignments.find(row => row.id === key)!.station]
          : mode === 'SELECTED' ? stations : rule.stations,
        locked: lock ? lock === 'yes' : rule.locked,
        capabilities: setCapabilities ? names(tags) : rule.capabilities,
      };
    }
    try { await save({ ...policy, operations }); }
    catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }
  return <Modal title={'批量设置 · ' + selected.length + ' 条工序'} onClose={close} busy={busy}
    onSubmit={event => { event.preventDefault(); void submit(); }}
    footer={<><button type="button" className="button secondary" onClick={close} disabled={busy}>取消</button>
      <button className="button primary" disabled={busy || (!mode && !lock && !setCapabilities)}>确认批量设置</button></>}>
    <fieldset className="form-grid" disabled={busy}>
      <label>工位适用模式<select value={mode} onChange={event => setMode(event.target.value as StationMode | '')}>
        <option value="">保持现值</option>{Object.entries(stationModes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label>移动锁定<select value={lock} onChange={event => setLock(event.target.value)}>
        <option value="">保持现值</option><option value="yes">锁定</option><option value="no">解锁</option></select></label>
      {mode === 'SELECTED' && <label className="span-two">允许工位<select multiple required value={stations} onChange={event => setStations(selectedValues(event.currentTarget))}>
        {project.stations.map(code => <option key={code}>{code}</option>)}</select></label>}
      <label className="balance-check span-two"><input type="checkbox" checked={setCapabilities} onChange={event => setSetCapabilities(event.target.checked)}/>统一设置设备能力</label>
      {setCapabilities && <label className="span-two">设备能力标签<input value={tags} onChange={event => setTags(event.target.value)}/></label>}
    </fieldset>
    {failure && <Notice tone="error">{failure}</Notice>}
  </Modal>;
}

function BindingsDialog({ project, view, requiredCategories, editable, close, save }: {
  project: Project; view: BalanceView; requiredCategories: string[]; editable: boolean; close: () => void;
  save: (policy: Policy) => Promise<void>;
}) {
  const [resources, setResources] = useState<Record<string, Binding>>(view.policy.resources);
  const [tagText, setTagText] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const categories = Array.from(new Set([...project.assignments.map(row => row.category), ...requiredCategories,
    ...Object.values(view.policy.resources).flatMap(binding => binding.qualified_categories)]));
  function change(code: string, station: string) {
    setResources(previous => {
      const next = { ...previous };
      if (station) next[code] = { ...(next[code] ?? { capabilities: [], qualified_categories: [] }), station };
      else delete next[code];
      return next;
    });
  }
  async function submit() {
    setBusy(true);
    setFailure('');
    try {
      const bindings = Object.fromEntries(Object.entries(resources).map(([code, binding]) =>
        [code, tagText[code] === undefined ? binding : { ...binding, capabilities: names(tagText[code]) }]));
      await save({ ...view.policy, resources: bindings });
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }
  return <Modal title="工位资源与资质" onClose={close} wide busy={busy}
    onSubmit={event => { event.preventDefault(); if (editable) void submit(); }}
    footer={<><button type="button" className="button secondary" disabled={busy} onClick={close}>{editable ? '取消' : '关闭'}</button>
      {editable && <button className="button primary" disabled={busy}>保存资源约束</button>}</>}>
    <div className="stack">
      <Notice>设备按安装点排程。人员可按资质跨站，资源占用和工序先后共同决定能否并行。</Notice>
      <fieldset disabled={!editable || busy}>
        <div className="table-scroll"><table><thead><tr><th>执行资源</th><th>所在工位</th><th>设备能力 / 人员资质</th></tr></thead>
          <tbody>{project.resources.map(({ code, resource_type }) => {
            const binding = resources[code];
            const home = view.homes[code];
            const stations = resource_type === 'MACHINE' && home ? [home] : project.stations;
            return <tr key={code}><td>{code} · {resourceNames[resource_type]}</td>
              <td><select aria-label={code + ' 所在工位'} value={binding?.station ?? ''} onChange={event => change(code, event.target.value)}>
                <option value="">{home ? '沿用 ' + home : '未分配工位'}</option>
                {stations.map(station => <option key={station}>{station}</option>)}</select></td>
              <td>{resource_type === 'MACHINE' ? <input aria-label={code + ' 设备能力'} disabled={!binding} placeholder="能力标签以逗号分隔"
                value={tagText[code] ?? binding?.capabilities.join('，') ?? ''} onChange={event => setTagText(previous => ({ ...previous, [code]: event.target.value }))}/>
                : <select multiple size={Math.min(4, Math.max(2, categories.length))} aria-label={code + ' 人员资质'}
                  disabled={!binding} value={binding?.qualified_categories ?? []} onChange={event => {
                    const categories = selectedValues(event.currentTarget);
                    setResources(previous => ({ ...previous, [code]: { ...previous[code], qualified_categories: categories } }));
                  }}>{categories.map(category => <option key={category}>{category}</option>)}</select>}</td>
            </tr>;
          })}</tbody></table></div>
      </fieldset>
      {failure && <Notice tone="error">{failure}</Notice>}
    </div>
  </Modal>;
}
