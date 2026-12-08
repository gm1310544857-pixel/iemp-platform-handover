import { confirmAction, useLanguage } from './i18n/Language';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowDownToLine, ArrowUp, ClipboardPaste, Copy, FileClock, FolderOpen, Plus, RefreshCw, Save, Settings2, Trash2 } from 'lucide-react';
import { api, request } from './api';
import { resourceNames, type CatalogPage, type Category, type Operation, type Project, type Resource, type Result } from './types';
import { Metrics } from './Results';
import { ProjectFields, ProjectHistory, type Updates } from './ProjectActions';
import { decimal, Empty, errorText, Loading, Modal, Notice, PageHeading, PanelTitle } from './ui';
import { assignmentGaps, newAssignment, type AssignmentRow, type NewAssignment } from './assignmentDraft';
import { AssignmentEditor } from './AssignmentEditor';
import { AssignmentPickerDialog } from './AssignmentPickerDialog';
import { AssignmentPasteDialog } from './AssignmentPasteDialog';
import { ConfigurationPlanDialog } from './ConfigurationPlanDialog';

type Props = {
  project: Project; categories: Category[]; writable: boolean;
  onDirty: (dirty: boolean) => void; onSaved: (project: Project) => void; onBalance: () => void; onClone: (project: Project, updates?: Updates) => void;
};

function move<T>(list: T[], index: number, delta: number) {
  const copy = [...list];
  const target = index + delta;
  if (target >= 0 && target < copy.length) [copy[index], copy[target]] = [copy[target], copy[index]];
  return copy;
}

function nextCode(prefix: string, used: string[]) {
  const codes = new Set(used);
  let n = 1;
  while (codes.has(prefix + n)) n++;
  return prefix + n;
}

function projectState(project: Project) {
  return {
    metadata: { code: project.code, name: project.name, model: project.model, target_ct: project.target_ct, remark: project.remark },
    stations: project.stations, resources: project.resources,
    rows: project.assignments.map((row, index): AssignmentRow => ({ ...row, key: index + 1, predecessorKeys: row.predecessors ?? null })),
    revision: project.revision,
  };
}

function useCatalog() {
  const [catalog, setCatalog] = useState<Operation[]>();
  const [failure, setFailure] = useState('');
  useEffect(() => {
    let pending: AbortController | undefined;
    async function refresh() {
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      try {
        const all: Operation[] = [];
        for (let page = 1; ; page++) {
          const data = await api<CatalogPage>('/operations?status=all&size=200&page=' + page, { signal: controller.signal });
          all.push(...data.items);
          if (all.length >= data.total || !data.items.length) break;
        }
        if (!controller.signal.aborted) {
          setCatalog(all);
          setFailure('');
        }
      } catch (error) {
        if (!controller.signal.aborted) setFailure(errorText(error));
      }
    }
    const onFocus = () => void refresh();
    onFocus();
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      pending?.abort();
    };
  }, []);
  const choices = useMemo(() => catalog?.filter(operation => operation.active && operation.category_active), [catalog]);
  const operationNames = useMemo(() => new Map(catalog?.map(operation => [operation.id, operation.name])), [catalog]);
  return { choices, operationNames, failure };
}

export function Configuration({ project, categories, writable, onDirty, onSaved, onBalance, onClone }: Props) {
  const [state, setState] = useState(() => projectState(project));
  const nextKey = useRef(project.assignments.length + 1);
  const savedState = useRef(state);
  const undoStack = useRef<(typeof state)[]>([]);
  const { choices, operationNames, failure: catalogError } = useCatalog();
  const [manager, setManager] = useState<'station' | 'resource' | null>(null);
  const [picker, setPicker] = useState(false);
  const [paste, setPaste] = useState<string | null>(null);
  const [reveal, setReveal] = useState(0);
  const [history, setHistory] = useState(false);
  const [planDialog, setPlanDialog] = useState<'save' | 'import'>();
  const [savedPlan, setSavedPlan] = useState('');
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<Result | null>(project.result);
  const [previewError, setPreviewError] = useState('');
  const mounted = useRef(false);
  const editable = writable && !project.archived;
  const { metadata, stations, resources, rows, revision } = state;
  const positions = useMemo(() => new Map(rows.map((row, index) => [row.key, index + 1])), [rows]);
  const config = useMemo(() => ({
    stations, resources,
    assignments: rows.map(row => ({
      id: row.id, copy_from_id: row.copyFromId, station: row.station || null, resource: row.resource || null,
      operation_id: row.operation_id || null, operation_version: row.operation_version,
      predecessors: row.predecessorKeys?.map(key => positions.get(key)!).sort((a, b) => a - b) ?? null,
    })),
  }), [stations, resources, rows, positions]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      api<Result>('/projects/' + project.id + '/preview', {
        ...request('POST', { ...config, target_ct: metadata.target_ct || null, revision }), signal: controller.signal,
      }).then(value => { if (!controller.signal.aborted) { setResult(value); setPending(false); } })
        .catch(error => { if (!controller.signal.aborted) { setPreviewError(errorText(error)); setPending(false); } });
    }, 180);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [config, metadata.target_ct, project.id, revision]);

  function update(next: typeof state, affectsCalculation = true) {
    undoStack.current = [...undoStack.current.slice(-49), state];
    setState(next);
    setDirty(true);
    onDirty(true);
    setFailure('');
    if (affectsCalculation) {
      setPending(true);
      setPreviewError('');
    }
  }
  function undo() {
    const previous = undoStack.current.pop();
    if (!previous) return;
    const modified = previous !== savedState.current;
    setState(previous);
    setDirty(modified);
    onDirty(modified);
    setFailure('');
    if (previous.rows !== rows || previous.stations !== stations || previous.resources !== resources ||
      previous.metadata.target_ct !== metadata.target_ct) {
      setPending(true);
      setPreviewError('');
    }
  }
  function addAssignments(items?: NewAssignment[]) {
    const added = items ? items.map(item => newAssignment(nextKey.current++, item)) : [newAssignment(nextKey.current++)];
    if (!added.length) return;
    update({ ...state, rows: [...rows, ...added] });
    setReveal(added[0].key);
    setPicker(false);
    setPaste(null);
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !dirty || pending || hasErrors || hasIncomplete || previewError) return;
    setFailure('');
    setBusy(true);
    try {
      const saved = await api<Project>('/projects/' + project.id, request('PUT', { ...metadata, ...config, revision }));
      acceptSavedProject(saved);
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }
  function acceptSavedProject(saved: Project) {
    if (mounted.current) {
      const next = projectState(saved);
      savedState.current = next;
      undoStack.current = [];
      setState(next);
      nextKey.current = saved.assignments.length + 1;
      setReveal(0);
      setResult(saved.result);
      setPending(false);
      setPreviewError('');
      setDirty(false);
      onDirty(false);
    }
    onSaved(saved);
  }
  async function checkUpdates() {
    setBusy(true);
    setFailure('');
    try { onClone(project, await api<Updates>('/projects/' + project.id + '/updates')); }
    catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }
  const { language } = useLanguage();
  const hasErrors = Boolean(result && Object.keys(result.errors).length);
  const hasIncomplete = rows.some(row => assignmentGaps(row).length > 0);
  const displayed = pending || previewError ? null : result;

  return <div className="stack">
    <PageHeading title="工艺配置" actions={<>
      <button className="button secondary" onClick={onBalance}>线平衡优化</button>
      <a className="button secondary" href={`/api/projects/${project.id}/cycle-time/export?revision=${revision}${language === 'en' ? '&lang=en' : ''}`}>
        <ArrowDownToLine size={16}/> {dirty ? '导出已保存方案' : '导出 Excel'}
      </a>
      <button className="button secondary" onClick={() => setHistory(true)}><FileClock size={16}/> 保存记录</button>
      {editable && <>
        <button className="button secondary" disabled={busy || dirty || !project.assignments.length}
          title={dirty ? '请先保存当前修改' : undefined}
          onClick={() => { setSavedPlan(''); setPlanDialog('save'); }}><Save size={16}/> 保存为方案</button>
        <button className="button secondary" disabled={busy || dirty}
          title={dirty ? '请先保存当前修改' : undefined}
          onClick={() => { setSavedPlan(''); setPlanDialog('import'); }}><FolderOpen size={16}/> 导入方案</button>
      </>}
      {writable && <>
        <button className="button secondary" disabled={busy || dirty} title={dirty ? '请先保存当前修改' : undefined} onClick={() => onClone(project)}><Copy size={16}/> 复制项目</button>
        <button className="button secondary" disabled={busy || dirty} title={dirty ? '请先保存当前修改' : undefined} onClick={() => void checkUpdates()}><RefreshCw size={16}/> 检查基础工时更新</button>
      </>}
      {editable && <button className="button primary" form="project-config" disabled={!dirty || busy || pending || hasErrors || hasIncomplete || Boolean(previewError)}><Save size={16}/> 保存项目</button>}
    </>}/>
    {failure && <Notice tone="error">{failure}</Notice>}
    {savedPlan && <Notice>已保存工艺配置方案 <strong translate="no">{savedPlan}</strong></Notice>}
    {catalogError && <Notice tone="error">{catalogError}</Notice>}
    {project.archived && <Notice>此项目已归档。恢复后即可编辑。</Notice>}
    <form id="project-config" className="panel form-panel" onSubmit={save}>
      <div className="config-panel-title"><h2>项目参数</h2><span className={'pill ' + (dirty ? 'warning' : 'success')}>{dirty ? '未保存' : '已保存'}</span></div>
      <ProjectFields values={metadata} disabled={!editable || busy} change={(field, value) =>
        update({ ...state, metadata: { ...metadata, [field]: value } }, field === 'target_ct')}/>
    </form>
    <div className="config-summary">
      <Metrics result={displayed}/>
      {pending && <Loading>正在重算…</Loading>}
      {previewError && <Notice tone="error">{previewError}</Notice>}
      {displayed?.message && <Notice tone={hasErrors ? 'error' : 'warning'}>{displayed.message}</Notice>}
      {displayed?.target_met === false && <Notice tone="warning">
        整线 CT 超出目标 {decimal(displayed.target_delta)} 秒。
      </Notice>}
      {displayed?.shared_constraint && <Notice tone="warning">跨工位共享资源约束 {displayed.shared_resources?.join('、')}</Notice>}
      {displayed?.errors.configuration?.map(message => <Notice tone="error" key={message}>{message}</Notice>)}
    </div>
    <section className="panel">
      <PanelTitle title="工序配置明细"
        actions={<>
          <button className="button secondary" disabled={busy} onClick={() => setManager('station')}><Settings2 size={15}/> 工位管理</button>
          <button className="button secondary" disabled={busy} onClick={() => setManager('resource')}><Settings2 size={15}/> 资源管理</button>
          {editable && <>
            <button className="button secondary" disabled={busy} onClick={() => addAssignments()}>添加空白行</button>
            <button className="button secondary" disabled={busy || !choices} onClick={() => setPaste('')}><ClipboardPaste size={16}/> 粘贴导入</button>
            <button className="button primary" disabled={busy || !choices} onClick={() => setPicker(true)}><Plus size={16}/> 添加工序</button>
          </>}
        </>}/>
      <AssignmentEditor rows={rows} stations={stations} resources={resources} categories={categories} choices={choices}
        operationNames={operationNames} result={displayed} pending={pending} revision={revision} editable={editable} busy={busy} reveal={reveal}
        nextKey={() => nextKey.current++} onChange={next => update({ ...state, rows: next })}
        onPaste={text => { if (choices) setPaste(text); }} onUndo={undo} canUndo={undoStack.current.length > 0}/>
      <div className="panel-foot">工时列为项目引用快照。{editable && '工序编辑区支持 Ctrl+C 复制、Ctrl+V 粘贴、Delete 删除和 Ctrl+Z 撤销。'}</div>
    </section>
    {picker && choices && <AssignmentPickerDialog choices={choices} categories={categories} stations={stations}
      resources={resources} onAdd={addAssignments} onClose={() => setPicker(false)}/>}
    {paste !== null && choices && <AssignmentPasteDialog choices={choices} stations={stations}
      resources={resources} initialText={paste} onAdd={addAssignments} onClose={() => setPaste(null)}/>}
    {manager && <Manager mode={manager} stations={stations} resources={resources} editable={editable} rows={rows}
      onClose={() => setManager(null)} onChange={(nextStations, nextResources, nextRows) =>
        update({ ...state, stations: nextStations, resources: nextResources, rows: nextRows })}/>}
    {history && <ProjectHistory id={project.id} onClose={() => setHistory(false)}/>}
    {planDialog && <ConfigurationPlanDialog mode={planDialog} project={project} revision={revision}
      onClose={() => setPlanDialog(undefined)} onPlanSaved={name => {
        setSavedPlan(name);
        setPlanDialog(undefined);
      }} onImported={saved => {
        setPlanDialog(undefined);
        setFailure('');
        acceptSavedProject(saved);
      }}/>}
  </div>;
}

function Manager({ mode, stations, resources, editable, rows, onChange, onClose }: {
  mode: 'station' | 'resource'; stations: string[]; resources: Resource[]; editable: boolean; rows: AssignmentRow[];
  onChange: (stations: string[], resources: Resource[], rows: AssignmentRow[]) => void; onClose: () => void;
}) {
  const isStation = mode === 'station';
  const items = isStation ? stations.map(code => ({ code, resource_type: null })) : resources;
  const codes = items.map(item => item.code);
  const [kind, setKind] = useState<Resource['resource_type']>('OPERATOR');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [rename, setRename] = useState<{old: string; value: string} | null>(null);
  const proposal = nextCode(isStation ? 'ST' : kind === 'OPERATOR' ? 'OP' : 'M', codes);
  const title = isStation ? '工位管理' : '资源管理';
  function validResourceCode(value: string, type: Resource['resource_type']) {
    if (/^RB/i.test(value)) {
      setError('机器人统一使用机器编号，例如 M1。'); return false;
    }
    if ((/^OP\d+$/i.test(value) && type !== 'OPERATOR') || (/^M\d+$/i.test(value) && type !== 'MACHINE')) {
      setError('OP 编号用于人工，M 编号用于机器。'); return false;
    }
    return true;
  }

  function add(event: FormEvent) {
    event.preventDefault();
    const value = code.trim() || proposal;
    if (codes.includes(value)) { setError('编号已存在。'); return; }
    if (!isStation && !validResourceCode(value, kind)) return;
    onChange(isStation ? [...stations, value] : stations, isStation ? resources : [...resources, { code: value, resource_type: kind }], rows);
    setCode('');
    setError('');
  }
  function renameItem() {
    if (!rename) return;
    const value = rename.value.trim();
    if (value === rename.old) { setRename(null); return; }
    if (!value || codes.includes(value)) { setError('编号不能为空或重复。'); return; }
    const existingKind = resources.find(item => item.code === rename.old)?.resource_type;
    if (!isStation && existingKind && !validResourceCode(value, existingKind)) return;
    onChange(isStation ? stations.map(item => item === rename.old ? value : item) : stations,
      isStation ? resources : resources.map(item => item.code === rename.old ? { ...item, code: value } : item),
      rows.map(row => row[mode] === rename.old ? { ...row, [mode]: value } : row));
    setRename(null);
    setError('');
  }
  function remove(value: string) {
    if (rows.some(row => row[mode] === value)) {
      setError('该编号已被工序引用。请先调整对应工序分配。');
      return;
    }
    if (!confirmAction('确认移除 ' + value + '？')) return;
    onChange(isStation ? stations.filter(item => item !== value) : stations,
      isStation ? resources : resources.filter(item => item.code !== value), rows);
    setError('');
  }
  return <Modal title={title} onClose={onClose} footer={<button className="button primary" onClick={onClose}>完成</button>}>
    <div className="stack">
      {editable && <form className="actions manager-form" onSubmit={add}>
        {!isStation && <select aria-label="资源类型" value={kind} onChange={event => setKind(event.target.value as Resource['resource_type'])}>
          <option value="OPERATOR">人工（OP）</option><option value="MACHINE">机器（M）</option>
        </select>}
        <input aria-label={isStation ? '新工位编号' : '新资源编号'} placeholder={proposal} maxLength={80} value={code} onChange={event => setCode(event.target.value)}/>
        <button className="button secondary"><Plus size={16}/> {isStation ? '添加工位' : '添加资源'}</button>
      </form>}
      {error && <Notice tone="error">{error}</Notice>}
      <div className="table-scroll capped"><table><thead><tr><th>编号</th>{!isStation && <th>类型</th>}<th>工序数</th>{editable && <th>操作</th>}</tr></thead>
        <tbody>{items.map((item, index) => <tr key={item.code}>
          <td>{rename?.old === item.code ? <input aria-label="修改编号" maxLength={80} value={rename.value} onChange={event => setRename({ ...rename, value: event.target.value })}/> : item.code}</td>
          {!isStation && <td>{item.resource_type && resourceNames[item.resource_type]}</td>}
          <td>{rows.filter(row => row[mode] === item.code).length}</td>
          {editable && <td><div className="row-actions">
            {rename?.old === item.code ? <button className="text-button" onClick={renameItem}>确定</button> :
              <button className="text-button" onClick={() => { setError(''); setRename({ old: item.code, value: item.code }); }}>改编号</button>}
            <button className="icon-button" aria-label="上移" disabled={index === 0} onClick={() =>
              onChange(isStation ? move(stations, index, -1) : stations, isStation ? resources : move(resources, index, -1), rows)}><ArrowUp size={15}/></button>
            <button className="icon-button" aria-label="下移" disabled={index === items.length - 1} onClick={() =>
              onChange(isStation ? move(stations, index, 1) : stations, isStation ? resources : move(resources, index, 1), rows)}><ArrowDown size={15}/></button>
            <button className="icon-button danger" aria-label="移除" onClick={() => remove(item.code)}><Trash2 size={15}/></button>
          </div></td>}
        </tr>)}</tbody></table>{!items.length && <Empty>暂无{isStation ? '工位' : '资源'}。</Empty>}</div>
      {editable && <p className="muted small">工位和资源的修改会随项目一起保存。</p>}
    </div>
  </Modal>;
}

