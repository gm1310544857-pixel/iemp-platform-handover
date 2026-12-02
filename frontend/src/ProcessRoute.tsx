import { confirmAction } from './i18n/Language';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { GitBranch, Plus, Save, Trash2 } from 'lucide-react';
import { api, request } from './api';
import type { CatalogPage, Operation, Project, Result, ResourceType } from './types';
import { Metrics } from './Results';
import type { Constraint } from './balanceTypes';
import { dateText, decimal, Empty, errorText, Loading, Modal, Notice, PageHeading, PanelTitle } from './ui';

type Edge = [string, string];
type FlowItem = {key: string; title: string};
type Side = 'before' | 'after' | 'peer';
type Added = { operation_id: number; station: string | null; resource: string | null };
type Group = { id: string; name: string; options: string[] };
type Profile = { id: string; name: string; model: string; bom?: string; conditions?: string[]; choices: Record<string, string> };
type Condition = { models: string[]; boms: string[]; requires: string[] };
type Free = { required: boolean; allow_cross_station: boolean; stations: string[]; capabilities: string[];
  qualifications: string[]; time_kind: ResourceType | null; movable: boolean; confirmed: boolean };
type Definition = {
  additions: Record<string, Added>; excluded: string[]; edges: Edge[]; groups: Group[]; profiles: Profile[]; selected_profile: string | null;
  free: Record<string, Free>; conditional: Record<string, Condition>; optional?: Record<string, boolean>;
  configuration_only?: boolean; confirmed: boolean;
};
type Node = Added & {key: string; active: boolean; code: string; category: string; name: string; seconds: string | number; resource_type?: ResourceType; constraint?: Constraint | null};
export type RouteDraft = {id: string; source_revision: number; created_at: string; applied_revision: number | null; modifier: string;
  definition: Definition; preview: {result: Result | null; assignments: {route_key: string; code: string; station: string | null; resource: string | null; seconds: string | number}[];
    inactive: string[]; edges: Edge[]; pending_assignments?: string[]; placement_issues?: string[]}};
type View = {revision: number; nodes: Node[]; definition: Definition; has_published_route: boolean;
  builtin_preset: {definition: Definition; categories: string[]} | null; drafts: RouteDraft[]};
const blank: Definition = {additions: {}, excluded: [], edges: [], groups: [], profiles: [], selected_profile: null, free: {}, conditional: {}, confirmed: false};
const freeDefault: Free = { required: true, allow_cross_station: true, stations: [], capabilities: [], qualifications: [],
  time_kind: null, movable: true, confirmed: false };
const split = (input: string) => [...new Set(input.split(/[,，、\n]/).map(part => part.trim()).filter(Boolean))];
const uid = (prefix: string) => prefix + ':' + crypto.randomUUID().slice(0, 10);

async function routeLibrary(signal: AbortSignal) {
  const available: Operation[] = [];
  for (let page = 1; ; page++) {
    const response = await api<CatalogPage>('/operations?status=active&size=200&page=' + page, {signal});
    available.push(...response.items);
    if (available.length >= response.total || !response.items.length) return available;
  }
}

export function ProcessRoute({ project, writable, draftId, onSaved, onDirty, onBalance, onConfig }: {
  project: Project; writable: boolean; onSaved: (next: Project) => void; onDirty: (dirty: boolean) => void; onBalance: () => void;
  draftId?: string; onConfig: () => void;
}) {
  const url = '/projects/' + project.id + '/route';
  const [view, setView] = useState<View>();
  const [catalog, setCatalog] = useState<Operation[]>([]);
  const [version, setVersion] = useState(0);
  const [failure, setFailure] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([api<View>(url, {signal: controller.signal}),
      routeLibrary(controller.signal)]).then(([data, options]) => {
      if (!controller.signal.aborted) { setView(data); setCatalog(options); setFailure(''); }
    }).catch(error => { if (!controller.signal.aborted) setFailure(errorText(error)); });
    return () => controller.abort();
  }, [url, project.revision, version]);
  if (!failure && view?.revision === project.revision) return <RouteEditor
    key={project.id + '/' + project.revision + '/' + (draftId ?? '')} view={view} project={project}
    catalog={catalog} onCatalog={setCatalog} url={url} editable={writable && !project.archived} draftId={draftId}
    onConfig={onConfig} onBalance={onBalance} onSaved={onSaved} onDirty={onDirty}/>;
  return <div className="stack">
    <RouteHeading onBalance={onBalance}/>
    {failure ? <Notice tone="error">{failure} <button className="text-button" onClick={() => setVersion(value => value + 1)}>重试</button></Notice>
      : <Loading/>}
  </div>;
}

function RouteHeading({ onBalance, actions }: {onBalance: () => void; actions?: ReactNode}) {
  return <PageHeading title="工艺路线配置" actions={<>
    <button className="button secondary" onClick={onBalance}>线平衡优化</button>
    {actions}
  </>}/>;
}

function RouteEditor({ view, project, catalog, onCatalog, url, editable, draftId, onConfig, onBalance, onSaved, onDirty }: {
  view: View; project: Project; catalog: Operation[]; url: string; editable: boolean;
  onCatalog: (operations: Operation[]) => void;
  draftId?: string; onConfig: () => void; onBalance: () => void;
  onSaved: (next: Project) => void; onDirty: (dirty: boolean) => void;
}) {
  const preset = view.builtin_preset;
  const defaultRoute = !view.has_published_route && !!preset?.categories.length;
  const linkedDraft = view.drafts.find(draft => draft.id === draftId);
  const currentDraft = linkedDraft && !linkedDraft.applied_revision && linkedDraft.source_revision === project.revision ? linkedDraft : undefined;
  const initial = {...blank, ...(currentDraft?.definition ?? (defaultRoute ? preset!.definition : view.definition))};
  const baseline = useRef(initial);
  const [definition, setDefinition] = useState<Definition>(initial);
  const [settings, setSettings] = useState<'groups' | 'free'>();
  const [groupId, setGroupId] = useState<string>();
  const [drafts, setDrafts] = useState(view.drafts);
  const [selected, setSelected] = useState(linkedDraft);
  const [draftOpen, setDraftOpen] = useState(!!linkedDraft);
  const [detail, setDetail] = useState<string>();
  const [modal, setModal] = useState(false);
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<Definition[]>([]);
  const [padDetail, setPadDetail] = useState<Operation>();
  const [adding, setAdding] = useState<'route' | 'free'>();
  const [removing, setRemoving] = useState<string | Operation>();
  const nodes = new Map(view.nodes.filter(item => !view.definition.additions[item.key] || definition.additions[item.key])
    .map(item => [item.key, item]));
  for (const [key, item] of Object.entries(definition.additions)) {
    const op = catalog.find(row => row.id === item.operation_id);
    const existing = nodes.get(key);
    if (existing) {
      const previous = view.definition.additions[key];
      if (!previous || previous.station !== item.station || previous.resource !== item.resource)
        nodes.set(key, {...existing, ...item, resource_type: project.resources.find(row => row.code === item.resource)?.resource_type});
    } else if (op) nodes.set(key, {...item, key, code: op.code, category: op.category, name: op.name, seconds: op.seconds, active: false,
      resource_type: project.resources.find(row => row.code === item.resource)?.resource_type});
  }
  const excluded = new Set(definition.excluded);
  const optional = definition.optional ?? {};
  const groupOf = new Map(definition.groups.flatMap(group => group.options.map(key => [key, group] as const)));
  const linked = new Set(definition.edges.flat());
  const all = [...nodes.values()].filter(node => !excluded.has(node.key) && (node.active || node.key in definition.additions
    || groupOf.has(node.key) || linked.has(node.key) || node.key in definition.free || node.key in definition.conditional
    || view.definition.excluded?.includes(node.key)));
  const freeNodes = all.filter(node => node.key in definition.free || (node.category === 'PAD' && node.active));
  const routeOperationIds = new Set(all.map(node => node.operation_id));
  const excludedOperationIds = new Set(definition.excluded.flatMap(key => nodes.get(key)?.operation_id ?? []));
  const availablePad = catalog.filter(op => op.category === 'PAD' && !routeOperationIds.has(op.id) && !excludedOperationIds.has(op.id));
  const unlinked = all.filter(node => (node.key in definition.additions || view.definition.excluded?.includes(node.key)) && !groupOf.has(node.key)
    && !linked.has(node.key) && !definition.free[node.key] && !definition.conditional[node.key]);
  const categoryOrder = new Map(preset?.categories.map((category, index) => [category, index]));
  const flowOrder = (key: string, category?: string) =>
    linked.has(key) && category ? categoryOrder.get(category) ?? categoryOrder.size : categoryOrder.size;
  const endpoints = [
    ...all.filter(node => !groupOf.has(node.key) || linked.has(node.key) || node.key in definition.free)
      .sort((a, b) => Number(b.active) - Number(a.active))
      .map(node => ({key:node.key, title:node.code, order:flowOrder(node.key, node.category)})),
    ...definition.groups.map(group => ({key:group.id, title:group.name,
      order:flowOrder(group.id, nodes.get(group.options[0])?.category)})),
  ].sort((a, b) => a.order - b.order);
  const label = (key: string) => nodes.get(key)?.code ?? definition.groups.find(group => group.id === key)?.name ?? key;
  const configuredOperations = new Set(view.nodes.filter(node => node.active).map(node => node.operation_id));
  const configuredKeys = new Set(all.filter(node => configuredOperations.has(node.operation_id)).map(node => node.key));
  function change(values: Partial<Definition>) {
    setHistory(previous => [...previous.slice(-29), definition]);
    setDefinition(previous => ({ ...previous, confirmed: false, ...values }));
    setFailure('');
    onDirty(true);
  }
  function loadStandard(source: Definition) {
    const next = {...blank, ...source};
    if (JSON.stringify(definition) === JSON.stringify(next)) return;
    if (JSON.stringify(definition) !== JSON.stringify(baseline.current) && !confirmAction('载入方案并替换尚未保存的修改？')) return;
    change(next);
    onDirty(JSON.stringify(next) !== JSON.stringify(baseline.current));
  }
  function addedOperationFields(op: Operation, key: string, toPool: boolean): Pick<Definition, 'additions' | 'free'> {
    return {additions: {...definition.additions, [key]: {operation_id: op.id, station: null, resource: null}},
      free: toPool || op.category === 'PAD' ? {...definition.free, [key]: freeDefault} : definition.free};
  }
  function addOperation(op: Operation, toPool = false) {
    change(addedOperationFields(op, uid('new'), toPool));
  }
  function moveToPool(key: string) {
    if (!nodes.has(key) || excluded.has(key) || (key in definition.free && !linked.has(key))) return;
    change({edges: detachNode(definition.edges, key), free: {...definition.free, [key]: definition.free[key] ?? freeDefault}});
  }
  function removeOperation(item: string | Operation) {
    if (typeof item !== 'string') {
      const key = uid('new');
      change({additions: {...definition.additions, [key]: {operation_id: item.id, station: null, resource: null}},
        excluded: [...definition.excluded, key]});
      setRemoving(undefined);
      return;
    }
    const key = item;
    const group = groupOf.get(key);
    const options = group?.options.filter(option => option !== key);
    const emptyGroup = group && !options?.length ? group.id : undefined;
    let edges = detachNode(definition.edges, key);
    if (emptyGroup) edges = detachNode(edges, emptyGroup);
    change({edges, excluded: [...new Set([...definition.excluded, key])],
      free: omit(definition.free, key), conditional: omit(definition.conditional, key), optional: omit(optional, key),
      groups: definition.groups.filter(item => item.id !== emptyGroup)
        .map(item => item.id === group?.id ? {...item, options: options!} : item),
      profiles: definition.profiles.map(item => group && (emptyGroup || item.choices[group.id] === key)
        ? {...item, choices: omit(item.choices, group.id)} : item)});
    setDetail(undefined);
    setRemoving(undefined);
  }
  function openGroup(id?: string) {
    setGroupId(id);
    setSettings('groups');
  }
  function openDetail(key: string) {
    setSettings(undefined);
    setDetail(key);
  }
  function addGroup() {
    const group = {id:uid('g'), name:'分支 ' + (definition.groups.length + 1), options:[]};
    change({groups: [...definition.groups, group]});
    setGroupId(group.id);
  }
  function changeGroup(group: Group) {
    const before = definition.groups.find(item => item.id === group.id)?.options ?? [];
    const newOptions = new Set(group.options.filter(key => !before.includes(key)));
    change({groups: definition.groups.map(item => item.id === group.id ? group : item),
      edges: definition.edges.filter(edge => !edge.some(key => newOptions.has(key)))});
  }
  function removeGroup(id: string) {
    change({groups: definition.groups.filter(item => item.id !== id), edges: definition.edges.filter(edge => !edge.includes(id)),
      profiles: definition.profiles.map(item => ({...item, choices: Object.fromEntries(Object.entries(item.choices).filter(([key]) => key !== id))}))});
  }
  function commitEdges(edges: Edge[]) {
    const previous = new Set(definition.edges.map(edge => JSON.stringify(edge)));
    if (edges.length === previous.size && edges.every(edge => previous.has(JSON.stringify(edge)))) return false;
    change({edges});
    return true;
  }
  function undo() {
    const previous = history.at(-1);
    if (!previous) return;
    setHistory(history.slice(0, -1));
    setDefinition(previous);
    setFailure('');
    onDirty(true);
  }
  function updateEdges(edges: Edge[], additions: Edge[], operationFields?: Pick<Definition, 'additions' | 'free'>) {
    const proposed = [...edges];
    for (const edge of additions) if (!proposed.some(([from, to]) => from === edge[0] && to === edge[1])) proposed.push(edge);
    const graph = edgeGraph(proposed);
    if (additions.some(([from, to]) => reaches(graph, to, from))) { setFailure('连线会形成循环，请调整前置关系。'); return false; }
    if (operationFields) { change({...operationFields, edges: proposed}); return true; }
    return commitEdges(proposed);
  }
  function movePriority(moving: string[] | Operation, targetKeys: string[], side: Side) {
    const operation = Array.isArray(moving) ? undefined : moving;
    if (operation && routeOperationIds.has(operation.id)) return false;
    const movingKeys = Array.isArray(moving) ? moving : [uid('new')];
    const targets = new Set(targetKeys);
    if (!movingKeys.length || movingKeys.some(key => targets.has(key))) return false;
    const target = targetKeys[0];
    const first = movingKeys[0];
    const operationFields = operation && addedOperationFields(operation, first, true);
    const remaining = movingKeys.reduce(detachNode, definition.edges);
    if (movingKeys.length === 1 && targetKeys.length === 1 && groupOf.get(first)?.id === target && side !== 'peer') {
      if (!(first in definition.free)) return commitEdges(remaining);
      change({edges: remaining, free: omit(definition.free, first)});
      return true;
    }
    if (side === 'peer') {
      const parallel = remaining.flatMap(([from, to]): Edge[] => to === target ? movingKeys.map(key => [from, key])
        : from === target ? movingKeys.map(key => [key, to]) : []);
      if (!parallel.length && (operation || movingKeys.some(key => groupOf.has(key) || freeNodes.some(node => node.key === key)
        || unlinked.some(node => node.key === key)))) {
        setFailure('目标工序没有前后约束可共享。请选择工艺链上的节点设置同级。'); return false;
      }
      return updateEdges(remaining, parallel, operationFields);
    }
    const last = movingKeys[movingKeys.length - 1];
    const chain = movingKeys.slice(1).map((key, index): Edge => [movingKeys[index], key]);
    const before = side === 'before';
    const touchesTarget = (edge: Edge) => targets.has(edge[before ? 1 : 0]);
    const adjacent = remaining.filter(touchesTarget);
    const replacements: Edge[] = before
      ? [...adjacent.map(([from]): Edge => [from, first]), ...targetKeys.map((key): Edge => [last, key])]
      : [...targetKeys.map((key): Edge => [key, first]), ...adjacent.map(([, to]): Edge => [last, to])];
    return updateEdges(remaining.filter(edge => !touchesTarget(edge)), [...replacements, ...chain], operationFields);
  }
  async function save() {
    setFailure(''); setBusy(true);
    try {
      const next = await api<RouteDraft>(url + '/drafts', request('POST', {
        revision: project.revision, definition: {...definition, configuration_only: true},
      }));
      baseline.current = definition;
      setDrafts(previous => [next, ...previous]); setSelected(next); setDraftOpen(true); onDirty(false);
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }
  async function apply() {
    if (!selected) return;
    setBusy(true); setFailure('');
    try {
      const applied = await api<Project>(url + '/drafts/' + selected.id + '/apply', request('POST', {revision: project.revision, confirmed: true}));
      setModal(false); onDirty(false); onSaved(applied);
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }
  const activeDetail = !settings && detail ? nodes.get(detail) : undefined;
  const detailOrigin = activeDetail && groupOf.get(activeDetail.key);
  const detailIsFree = !!activeDetail && (activeDetail.key in definition.free || freeNodes.some(node => node.key === activeDetail.key));
  const pendingAssignments = selected?.preview.pending_assignments ?? [];
  const canApplyDraft = !!selected?.definition.configuration_only && !selected.applied_revision && selected.source_revision === project.revision;
  const removedNodes = definition.excluded.flatMap(key => nodes.get(key) ?? []);
  const removingFromPool = !!removing && (typeof removing !== 'string'
    || freeNodes.some(node => node.key === removing && !linked.has(node.key)));
  const removingLabel = typeof removing === 'string' ? label(removing) : removing?.code;
  const used = (key: string) => groupOf.has(key) || key in definition.free || key in definition.conditional;

  return <div className="stack">
    <RouteHeading onBalance={onBalance} actions={<>
      <button className="button secondary" onClick={onConfig}>工艺配置</button>
      {!!drafts.length && <button className="button secondary" onClick={() => {
        setSelected(undefined); setDraftOpen(true);
      }}>历史草稿</button>}
      {editable && <>
        {!!preset?.categories.length && <button className="button secondary" onClick={() => loadStandard(preset.definition)}>载入标准方案</button>}
        <button className="button primary" disabled={busy} onClick={() => void save()}><Save size={16}/> 保存路线草稿</button>
      </>}
    </>}/>
    {failure && <Notice tone="error">{failure}</Notice>}
    <RouteFlow endpoints={endpoints} edges={definition.edges} groups={definition.groups} configuredKeys={configuredKeys} label={label} editable={editable}
      groupOf={groupOf}
      freeNodes={freeNodes} padOptions={availablePad} openPad={setPadDetail} viewFree={() => setSettings('free')} move={movePriority}
      unlinked={unlinked} add={() => setAdding('route')} addFree={() => setAdding('free')} moveToPool={moveToPool}
      remove={setRemoving} removePad={setRemoving} undo={undo} canUndo={history.length > 0}
      openGroups={() => openGroup()}
      removeLink={(from, to) => commitEdges(definition.edges.filter(([a, b]) => a !== from || b !== to))}
      connect={(from, to) => updateEdges(definition.edges, [[from, to]])} open={key => nodes.has(key) ? openDetail(key) : openGroup(key)}/>
    {!!removedNodes.length && <details className="panel route-card"><summary>已移除工序（{removedNodes.length}）</summary>
      <div className="route-node-list">{removedNodes.map(node => <div className="route-edge" key={node.key}>
        {node.code}{editable && <button type="button" className="text-button" aria-label={'恢复 ' + node.code}
          onClick={() => change({excluded: definition.excluded.filter(key => key !== node.key),
            free: node.category === 'PAD' ? {...definition.free, [node.key]:freeDefault} : definition.free})}>恢复为独立工序</button>}
      </div>)}</div>
    </details>}
    {settings === 'groups' && <Modal title={groupId ? label(groupId) : '产品路线设置'} wide onClose={() => setSettings(undefined)}>
      <p className="muted small">组内工序共享前后关系。实际作业从工艺配置选择。</p>
      {editable && <div className="actions">
        <button className="button secondary" onClick={addGroup}><Plus size={15}/> 添加分支组</button>
      </div>}
      {definition.groups.filter(group => !groupId || group.id === groupId).map(group => <div className="route-card stack" key={group.id}>
          <fieldset className="form-grid" disabled={!editable}>
            <label>分支名称<input value={group.name} onChange={event => changeGroup({...group, name: event.target.value})}/></label>
            <label className="span-two">组内工序<select aria-label={group.name + '组内工序'} multiple size={5} value={group.options}
              onChange={event => changeGroup({...group, options:Array.from(event.target.selectedOptions, option => option.value)})}>
              {all.filter(item => group.options.includes(item.key) || !used(item.key)).map(item => <option key={item.key} value={item.key}>{item.code}</option>)}
            </select></label>
          </fieldset>
          <div className="actions">{group.options.map(key => <button key={key} className="button secondary" onClick={() => openDetail(key)}>
            {label(key)}{configuredKeys.has(key) && ' · 工艺配置已选'}</button>)}
            {editable && <button className="text-button" onClick={() => { removeGroup(group.id); setSettings(undefined); }}>移除分支组</button>}</div>
        </div>)}
    </Modal>}
    {settings === 'free' && <Modal title="自由工序规则" wide onClose={() => setSettings(undefined)}>
      <RulePanel title="自由工序池" nodes={all.filter(node => !used(node.key))} editable={editable}
      add={moveToPool}>
      {!!availablePad.length && <div className="route-card">
        <div className="route-node-list"><PadOptions options={availablePad} open={op => {
          setSettings(undefined); setPadDetail(op);
        }}/></div>
      </div>}
      {Object.entries(definition.free).map(([key, rule]) => <RuleCard key={key} name={label(key)} editable={editable} open={() => openDetail(key)}
        remove={() => change({free: omit(definition.free, key)})}>
        <FreeFields key={key} rule={rule}
          change={next => change({free: {...definition.free, [key]:next}})}/>
      </RuleCard>)}
      </RulePanel>
    </Modal>}
    {draftOpen && !modal && <Modal title={selected ? '草稿试算' : '历史草稿'} wide onClose={() => setDraftOpen(false)}>
      {!selected && <div className="table-scroll"><table><thead><tr><th>时间</th><th>来源</th><th>状态</th><th>整线 CT</th><th>操作</th></tr></thead>
        <tbody>{drafts.map(draft => <tr key={draft.id}><td>{dateText(draft.created_at)}</td><td>V{draft.source_revision}</td>
          <td>{draft.applied_revision ? '已应用为 V' + draft.applied_revision : draft.source_revision !== project.revision ? '来源已变化'
            : draft.preview.pending_assignments?.length ? '待分配' : draft.preview.placement_issues?.length ? '待调整分配'
            : '可试算'}</td>
          <td>{draft.preview.result ? decimal(draft.preview.result.ct) + ' 秒' : '—'}</td>
          <td><button className="text-button" onClick={() => setSelected(draft)}>查看草稿</button></td></tr>)}</tbody></table></div>}
      {selected && <div className="stack">
        {selected.preview.result && <Metrics result={selected.preview.result}/>}
        {!!pendingAssignments.length && <Notice>{pendingAssignments.length} 道工序待分配，完成后可试算 CT。</Notice>}
        {selected.preview.placement_issues?.map(issue => <Notice tone="warning" key={issue}>{issue}</Notice>)}
        {canApplyDraft && <p className="muted small">应用路线后，下次优化将按这版优先级排程。</p>}
        {selected.definition.configuration_only
          ? selected.preview.assignments.length
            ? <p>工艺配置已选 {selected.preview.assignments.length} 道工序参与试算</p>
            : <p>标准路线可先保存。到工艺配置选择工序后即可试算节拍。</p>
          : <p>原草稿包含 {selected.preview.assignments.length} 道工序。可加载到编辑器，按当前工艺配置重新保存。</p>}
        <div className="route-node-list">{selected.preview.assignments.map(item => <span className="pill neutral" key={item.route_key}>{item.code}</span>)}</div>
        <div className="actions">
          {editable && <button className="button secondary" onClick={() => {
            change({...blank, ...selected.definition}); setDraftOpen(false);
          }}>加载到编辑器</button>}
          {editable && canApplyDraft &&
            <button className="button primary" disabled={!selected.preview.result || busy} onClick={() => setModal(true)}>应用路线</button>}
        </div>
      </div>}
    </Modal>}
    {activeDetail && <Modal title={activeDetail.code} onClose={() => setDetail(undefined)} footer={<>
      {editable && detailOrigin && (linked.has(activeDetail.key) || detailIsFree) && <button type="button" className="button secondary"
        onClick={() => { movePriority([activeDetail.key], [detailOrigin.id], 'before'); setDetail(undefined); }}>放回分支组</button>}
      {editable && <button type="button" className="text-button danger"
        onClick={() => { setRemoving(activeDetail.key); setDetail(undefined); }}>从路线移除</button>}
    </>}>
      <div className="stack">
      <dl className="detail-list"><div><dt>工序名称</dt><dd>{activeDetail.name}</dd></div><div><dt>标准工时</dt><dd>{decimal(activeDetail.seconds)} 秒</dd></div>
        {!detailIsFree && activeDetail.station && activeDetail.resource && <div><dt>当前工位 / 执行资源</dt><dd>{activeDetail.station} / {activeDetail.resource} · {activeDetail.resource_type === 'MACHINE' ? '设备' : '人工'}</dd></div>}
        <div><dt>工艺配置</dt><dd>{configuredKeys.has(activeDetail.key) ? '已选' : '未选'}</dd></div>
        <div><dt>直接前置</dt><dd>{definition.edges.filter(edge => edge[1] === activeDetail.key).map(edge => label(edge[0])).join('、') || '—'}</dd></div>
        <div><dt>直接后置</dt><dd>{definition.edges.filter(edge => edge[0] === activeDetail.key).map(edge => label(edge[1])).join('、') || '—'}</dd></div>
        <div><dt>约束</dt><dd>{definition.free[activeDetail.key] ? definition.free[activeDetail.key].confirmed ? '自由工序已确认' : '自由工序待核实'
          : groupOf.has(activeDetail.key) ? '分支组工序' : '按现有项目约束'}</dd></div>
        {activeDetail.constraint && <div><dt>项目能力要求</dt><dd>{[
          ...activeDetail.constraint.capabilities, ...(activeDetail.constraint.required_qualifications ?? []),
          activeDetail.constraint.locked ? '已锁定' : activeDetail.constraint.confirmed ? '已核实' : '待核实',
        ].join('、')}</dd></div>}</dl>
      </div>
    </Modal>}
    {adding && <AddRouteOperation catalog={catalog} onCatalog={onCatalog} close={() => setAdding(undefined)} toPool={adding === 'free'}
      existingIds={routeOperationIds}
      add={op => { addOperation(op, adding === 'free'); setAdding(undefined); }}/>}
    {removing && <Modal title={removingFromPool ? '删除自由工序' : '从路线移除工序'} onClose={() => setRemoving(undefined)} footer={<>
      <button type="button" className="button secondary" onClick={() => setRemoving(undefined)}>取消</button>
      <button type="button" className="button primary" onClick={() => removeOperation(removing)}>{removingFromPool ? '删除工序' : '移除工序'}</button>
    </>}>
      <p>将 <strong>{removingLabel}</strong> 从路线图移出，工艺配置中的作业清单单独维护。</p>
      {removingFromPool && <p>可通过「撤销上一步」或「已移除工序」恢复，标准工时库中的工序仍保留。</p>}
    </Modal>}
    {padDetail && <PadDetail op={padDetail} editable={editable} close={() => setPadDetail(undefined)}
      add={() => { addOperation(padDetail); setPadDetail(undefined); }}/>}
    {modal && <Modal title="确认发布工艺路线" busy={busy} onClose={() => setModal(false)} footer={<>
      <button className="button secondary" disabled={busy} onClick={() => setModal(false)}>取消</button>
      <button className="button primary" disabled={busy} onClick={() => void apply()}>确认应用</button></>}>
      <div className="stack"><Notice>将工序优先级发布为 V{project.revision + 1}。线平衡优化以工艺配置的工序清单为准。</Notice>
        {failure && <Notice tone="error">{failure}</Notice>}</div>
    </Modal>}
  </div>;
}

function omit<T>(items: Record<string, T>, key: string) {
  return Object.fromEntries(Object.entries(items).filter(([id]) => id !== key));
}

function edgeGraph(edges: Edge[]) {
  const graph = new Map<string, Set<string>>();
  for (const [from, to] of edges) {
    const children = graph.get(from) ?? new Set<string>();
    children.add(to);
    graph.set(from, children);
  }
  return graph;
}

function reaches(graph: Map<string, Set<string>>, from: string, to: string) {
  const visited = new Set<string>();
  const pending = [from];
  while (pending.length) {
    const key = pending.pop()!;
    if (key === to) return true;
    if (visited.has(key)) continue;
    visited.add(key);
    pending.push(...(graph.get(key) ?? []));
  }
  return false;
}

function detachNode(edges: Edge[], key: string): Edge[] {
  const incoming = edges.filter(([, to]) => to === key);
  const outgoing = edges.filter(([from]) => from === key);
  const remaining = edges.filter(edge => !edge.includes(key));
  const graph = edgeGraph(remaining);
  for (const [from] of incoming) for (const [, to] of outgoing) {
    if (reaches(graph, from, to)) continue;
    remaining.push([from, to]);
    const children = graph.get(from) ?? new Set<string>();
    children.add(to);
    graph.set(from, children);
  }
  return remaining;
}

function AddRouteOperation({ catalog, onCatalog, close, add, toPool, existingIds }: {
  catalog: Operation[]; onCatalog: (operations: Operation[]) => void;
  close: () => void; add: (op: Operation) => void; toPool: boolean; existingIds: Set<number>;
}) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState('');
  const [revision, setRevision] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [failure, setFailure] = useState('');
  const search = query.trim().toLowerCase();
  const options = catalog.filter(item => (!toPool || !existingIds.has(item.id)) &&
    [item.code, item.name, item.name_zh, item.category].some(value => value.toLowerCase().includes(search)));
  const op = options.find(item => String(item.id) === selected);
  useEffect(() => {
    const controller = new AbortController();
    setRefreshing(true);
    setFailure('');
    routeLibrary(controller.signal).then(items => {
      if (!controller.signal.aborted) onCatalog(items);
    }).catch(error => {
      if (!controller.signal.aborted) setFailure(errorText(error));
    }).finally(() => {
      if (!controller.signal.aborted) setRefreshing(false);
    });
    return () => controller.abort();
  }, [revision, onCatalog]);
  return <Modal title={toPool ? '从标准工时库添加自由工序' : '从标准工时库新增工序'} onClose={close} footer={<>
    <button type="button" className="button secondary" onClick={close}>取消</button>
    <button type="button" className="button primary" disabled={!op || refreshing}
      onClick={() => { if (op) add(op); }}>{toPool ? '加入自由工序池' : '加入路线草稿'}</button>
  </>}>
    <div className="stack">
      <div className="actions"><label>搜索工序<input placeholder="编号、名称或类别" value={query}
        onChange={event => { setQuery(event.target.value); setSelected(''); }}/></label>
        <button type="button" className="button secondary" onClick={() => setRevision(value => value + 1)}>刷新工时库</button></div>
      {failure && <Notice tone="error">{failure}</Notice>}
      {refreshing && <span className="muted small" role="status">正在读取工时库…</span>}
      <label>标准工序<select value={selected} onChange={event => setSelected(event.target.value)}>
        <option value="">{options.length ? '请选择' : '没有匹配的工序'}</option>
        {options.map(item => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}
      </select></label>
      {op && <p className="muted small">标准工时 {decimal(op.seconds)} 秒</p>}
    </div>
  </Modal>;
}

function Tags({ label, values, change }: {label: string; values: string[]; change: (value: string[]) => void}) {
  const [text, setText] = useState(values.join('，'));
  return <label>{label}<input value={text} placeholder="多个值用逗号分隔" onChange={event => {
    setText(event.target.value); change(split(event.target.value));
  }}/></label>;
}

function PadOptions({ options, open, remove, dragStart, dragEnd }: {options: Operation[]; open: (op: Operation) => void;
  remove?: (op: Operation) => void; dragStart?: (event: DragEvent, op: Operation) => void; dragEnd?: () => void}) {
  return options.map(op => <div className="route-pool-item" key={op.id}>
    <button type="button" className="button secondary route-free-used"
      aria-description={dragStart ? '拖到流程图可加入路线草稿' : '未加入路线'}
      draggable={!!dragStart} onDragStart={dragStart && (event => dragStart(event, op))} onDragEnd={dragEnd} onClick={() => open(op)}>
      {op.code}</button>
    {remove && <button type="button" className="icon-button danger route-delete"
      aria-label={'从自由工序池删除 ' + op.code} title={'从自由工序池删除 ' + op.code} onClick={() => remove(op)}><Trash2 size={13}/></button>}
  </div>);
}

function PadDetail({ op, editable, close, add }: {
  op: Operation; editable: boolean; close: () => void; add: () => void;
}) {
  return <Modal title={op.code} onClose={close} footer={editable && <button className="button primary" onClick={add}>加入自由工序池</button>}>
    <div className="stack">
      <dl className="detail-list"><div><dt>工序名称</dt><dd translate="no">{op.name}</dd></div><div><dt>标准工时</dt><dd>{decimal(op.seconds)} 秒</dd></div>
        <div><dt>当前路线</dt><dd>未使用</dd></div></dl>
    </div>
  </Modal>;
}

function flowLayout(keys: string[], edges: Edge[]) {
  const neighbors = new Map(keys.map(key => [key, new Set<string>()]));
  const parents = new Map(keys.map(key => [key, new Set<string>()]));
  const children = new Map(keys.map(key => [key, new Set<string>()]));
  for (const [from, to] of edges) {
    neighbors.get(from)?.add(to);
    neighbors.get(to)?.add(from);
    parents.get(to)?.add(from);
    children.get(from)?.add(to);
  }
  const placed = new Map<string, {column: number; row: number}>();
  const visited = new Set<string>();
  let firstRow = 1;
  for (const key of keys) {
    if (visited.has(key)) continue;
    const component = new Set([key]);
    for (const member of component) {
      visited.add(member);
      for (const neighbor of neighbors.get(member) ?? []) component.add(neighbor);
    }

    const levels = new Map([...component].map(member => [member, 1]));
    const waiting = new Map([...component].map(member => [member, parents.get(member)!.size]));
    const ready = [...component].filter(member => waiting.get(member) === 0);
    for (const member of ready) {
      for (const child of children.get(member) ?? []) {
        levels.set(child, Math.max(levels.get(child)!, levels.get(member)! + 1));
        const remaining = waiting.get(child)! - 1;
        waiting.set(child, remaining);
        if (remaining === 0) ready.push(child);
      }
    }
    const columns = new Map<number, string[]>();
    for (const member of component) {
      const level = levels.get(member)!;
      const column = columns.get(level) ?? [];
      column.push(member);
      columns.set(level, column);
    }
    for (const [column, members] of [...columns].sort(([a], [b]) => a - b)) {
      const parentRow = (member: string) => {
        const rows = [...parents.get(member)!].flatMap(parent => placed.has(parent) ? [placed.get(parent)!.row] : []);
        return rows.length ? rows.reduce((total, row) => total + row, 0) / rows.length : firstRow;
      };
      members.sort((a, b) => parentRow(a) - parentRow(b));
      members.forEach((member, index) => placed.set(member, {column, row: firstRow + index}));
    }
    firstRow += Math.max(...[...columns.values()].map(column => column.length));
  }
  return placed;
}

function groupFlowItems(items: FlowItem[], edges: Edge[]) {
  const parents = edgeGraph(edges.map(([from, to]) => [to, from]));
  const children = edgeGraph(edges);
  const grouped = new Map<string, FlowItem[]>();
  const owners = new Map<string, string>();
  for (const item of items) {
    const before = [...(parents.get(item.key) ?? [])].sort();
    const after = [...(children.get(item.key) ?? [])].sort();
    const signature = before.length || after.length ? JSON.stringify([before, after]) : JSON.stringify(item.key);
    const members = grouped.get(signature) ?? [];
    members.push(item);
    grouped.set(signature, members);
    owners.set(item.key, members[0].key);
  }
  const boxes = [...grouped.values()].map(members => ({key: members[0].key, members}));
  const combined = new Map<string, Edge>();
  for (const [from, to] of edges) {
    const edge: Edge = [owners.get(from)!, owners.get(to)!];
    combined.set(JSON.stringify(edge), edge);
  }
  const boxEdges = [...combined.values()];
  return {boxes, boxEdges, positions: flowLayout(boxes.map(box => box.key), boxEdges)};
}

const padDragKey = (op: Operation) => `pad-library:${op.id}`;

function RouteFlow({ endpoints, edges, groups, groupOf, configuredKeys, label, editable, connect, open, freeNodes, padOptions, openPad, viewFree, move,
  undo, canUndo, add, addFree, moveToPool, remove, removePad, removeLink, unlinked, openGroups }: {
  endpoints: FlowItem[]; edges: Edge[]; groups: Group[]; configuredKeys: Set<string>; label: (key: string) => string;
  groupOf: Map<string, Group>;
  editable: boolean; connect: (a: string, b: string) => void; open: (key: string) => void;
  freeNodes: Node[]; padOptions: Operation[]; openPad: (op: Operation) => void; viewFree: () => void;
  move: (operations: string[] | Operation, targets: string[], side: Side) => boolean;
  undo: () => void; canUndo: boolean;
  add: () => void; addFree: () => void; moveToPool: (id: string) => void;
  remove: (id: string) => void; removePad: (op: Operation) => void; unlinked: Node[]; openGroups: () => void;
  removeLink: (from: string, to: string) => void;
}) {
  const canvas = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState('');
  const [tailTarget, setTailTarget] = useState<string>();
  const [linkMode, setLinkMode] = useState(false);
  const [poolSelection, setPoolSelection] = useState<string[]>();
  const [paths, setPaths] = useState<{from: string; to: string; drawing: string; x: number; y: number}[]>([]);
  const {boxes, boxEdges, positions, connected, visibleEdges} = useMemo(() => {
    const available = new Set(endpoints.map(item => item.key));
    const visibleEdges = edges.filter(([from, to]) => available.has(from) && available.has(to));
    const connected = new Set(visibleEdges.flat());
    const inPool = new Set([...freeNodes, ...unlinked].map(node => node.key));
    const items = endpoints.filter(item => connected.has(item.key) || !inPool.has(item.key));
    return {...groupFlowItems(items, visibleEdges), connected, visibleEdges};
  }, [endpoints, edges, freeNodes, unlinked]);
  const availableFree = freeNodes.filter(node => !connected.has(node.key));
  const poolKeys = new Set(availableFree.map(node => node.key));
  const padByDragKey = new Map(padOptions.map(op => [padDragKey(op), op]));
  const draggingFromPool = poolKeys.has(dragging) || padByDragKey.has(dragging);
  const selectingPool = editable && !linkMode && poolSelection !== undefined;
  const selectedPool = selectingPool ? poolSelection.filter(key => poolKeys.has(key)) : [];
  const canDropInPool = editable && dragging && !draggingFromPool && !groups.some(group => group.id === dragging);
  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const cards = [...element.querySelectorAll<HTMLElement>(linkMode ? '[data-route-key]' : '[data-box-key]')];
    const byKey = new Map(cards.map(card => [linkMode ? card.dataset.routeKey : card.dataset.boxKey, card]));
    function draw() {
      if (!element) return;
      const bounds = element.getBoundingClientRect();
      setPaths((linkMode ? visibleEdges : boxEdges).flatMap(([a, b]) => {
        const from = byKey.get(a);
        const to = byKey.get(b);
        if (!from || !to) return [];
        const start = from.getBoundingClientRect();
        const end = to.getBoundingClientRect();
        const x = start.right - bounds.left;
        const y = start.top - bounds.top + 20;
        const nx = end.left - bounds.left - 4;
        const ny = end.top - bounds.top + 20;
        const bend = Math.min(24, (nx - x) / 2);
        return [{from: a, to: b, drawing: `M ${x} ${y} C ${x + bend} ${y} ${nx - bend} ${ny} ${nx} ${ny}`,
          x: (x + nx) / 2, y: (y + ny) / 2}];
      }));
    }
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    cards.forEach(card => observer.observe(card));
    return () => observer.disconnect();
  }, [boxEdges, visibleEdges, linkMode]);
  function startDrag(event: DragEvent, key: string) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', key);
    setTailTarget(undefined);
    setDragging(key);
  }
  function finishDrop(event: DragEvent, key: string, side?: Side) {
    event.preventDefault();
    const from = event.dataTransfer.getData('text/plain');
    setDragging('');
    if (!editable || from === key) return;
    const inFlow = endpoints.some(item => item.key === from);
    if (linkMode) { if (inFlow) connect(from, key); return; }
    const pad = padByDragKey.get(from);
    if (!pad && !inFlow && !groupOf.has(from)) return;
    const card = event.currentTarget.getBoundingClientRect();
    const targets = boxes.find(box => box.key === key)?.members.map(item => item.key) ?? [key];
    const moving = selectedPool.includes(from) ? selectedPool : [from];
    if (move(pad ?? moving, targets, side ?? (event.clientX <= card.left + card.width / 2 ? 'before' : 'after')) && !pad) {
      setPoolSelection(previous => previous?.filter(item => !moving.includes(item)));
    }
  }
  function dragOver(event: DragEvent) {
    if (editable && dragging) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; }
  }
  function rowTailAtPointer(event: DragEvent<HTMLDivElement>) {
    if (!editable || linkMode || !draggingFromPool || event.defaultPrevented) return;
    let top = -Infinity;
    let bottom = -Infinity;
    let right = -Infinity;
    let key: string | undefined;
    for (const box of event.currentTarget.querySelectorAll<HTMLElement>('[data-box-key]')) {
      const bounds = box.getBoundingClientRect();
      if (bounds.top > event.clientY || bounds.top < top) continue;
      if (bounds.top > top) {
        top = bounds.top;
        bottom = bounds.bottom;
        right = -Infinity;
      }
      bottom = Math.max(bottom, bounds.bottom);
      if (bounds.right > right) {
        right = bounds.right;
        key = box.dataset.boxKey;
      }
    }
    if (event.clientY <= bottom && event.clientX >= right) return key;
  }
  const removeButton = (key: string, title: string, fromPool = false) => editable && <button type="button" className="icon-button danger route-delete"
    aria-label={(fromPool ? '从自由工序池删除 ' : '从路线移除 ') + title}
    title={(fromPool ? '从自由工序池删除 ' : '从路线移除 ') + title} onClick={() => remove(key)}><Trash2 size={13}/></button>;
  const choiceRow = (key: string, title: string, selected: boolean | undefined, placed: boolean) => <div className="route-fork" key={key}>
    <button type="button" className={'route-choice' + (selected ? ' chosen' : '')}
      aria-description={selected ? '工艺配置已选' : undefined}
      draggable={editable && (placed || !linkMode)} onDragStart={event => startDrag(event, key)} onDragEnd={() => setDragging('')}
      onClick={() => open(key)}>{title}</button>
    {removeButton(key, title)}
  </div>;
  function dropTarget(members: FlowItem[], side: Side) {
    if (!editable || linkMode || members.some(item => item.key === dragging)) return null;
    const {key, title} = members[0];
    const name = members.length > 1 ? '同级工序框' : title;
    return <div className={'route-drop-zone ' + side + (side === 'after' && dragging && tailTarget === key ? ' active' : '')}
      aria-label={side === 'peer' ? '与 ' + name + ' 同级' : '移到 ' + name + (side === 'before' ? '之前' : '之后')}
      onDragOver={dragOver} onDrop={event => finishDrop(event, key, side)}>{{before:'前', after:'后', peer:'同级'}[side]}</div>;
  }
  function renderNode(item: FlowItem, compact = false) {
    const group = groups.find(candidate => candidate.id === item.key);
    const origin = groupOf.get(item.key);
    const acceptsDrop = !compact || linkMode;
    return <div key={item.key} className="route-node" data-route-key={item.key}>
      <div className="route-flow-card" onDragOver={acceptsDrop ? dragOver : undefined}
        onDrop={acceptsDrop ? event => finishDrop(event, item.key) : undefined}>
        {!group && (compact || origin) ? choiceRow(item.key, item.title, configuredKeys.has(item.key), true) :
          <div className="route-card-line">
            <button type="button" className="text-button" draggable={editable} onDragStart={event => startDrag(event, item.key)}
              onDragEnd={() => setDragging('')} onClick={() => open(item.key)}>{group && <GitBranch size={14}/>} {item.title}</button>
            {!group && removeButton(item.key, item.title)}
          </div>}
        {group && <div className="route-forks">{group.options.filter(key => !connected.has(key) && !poolKeys.has(key)).map(key =>
          choiceRow(key, label(key), configuredKeys.has(key), false))}</div>}
      </div>
    </div>;
  }
  return <section className="panel">
    <PanelTitle title="工艺流程图" subtitle={editable ? (linkMode ? '拖到另一个节点可建立连线，点击箭头可移除连线。'
      : selectingPool ? `已选 ${selectedPool.length} 道。拖动任一已选工序，放到「前」或「后」时按选择顺序插入。`
      : '拖动组名或工序名可调整前后或同级。池中工序可拖到一行右侧空白，接到该行末尾。') : undefined} actions={editable && <>
        <button type="button" className="button secondary" onClick={add}><Plus size={15}/> 新增工序</button>
        {!groups.length && <button type="button" className="button secondary" onClick={openGroups}>设置产品路线</button>}
        <button type="button" className="button secondary" disabled={!canUndo} onClick={undo}>撤销上一步</button>
        <button type="button" className={'button ' + (linkMode ? 'primary' : 'secondary')} aria-pressed={linkMode}
          onClick={() => { setPoolSelection(undefined); setLinkMode(value => !value); }}>连线模式</button>
      </>}/>
    <section aria-label="自由工序池" className={'route-free-summary route-free-pool' + (canDropInPool ? ' route-pool-drop' : '')}
      onDragOver={event => { if (canDropInPool) dragOver(event); }} onDrop={event => {
        if (!canDropInPool) return;
        event.preventDefault();
        setDragging('');
        moveToPool(dragging);
      }}>
      <strong>自由工序池</strong>
      {editable && !linkMode && (selectingPool || availableFree.length + padOptions.length > 1) &&
        <button type="button" className={'button ' + (selectingPool ? 'primary' : 'secondary')} aria-pressed={selectingPool}
          onClick={() => setPoolSelection(selectingPool ? undefined : [])}>多选</button>}
      <div className="route-pool-items">
        {availableFree.map(node => {
          const order = selectedPool.indexOf(node.key) + 1;
          return <div className="route-pool-item" key={node.key}><button type="button" className="button secondary route-free-used"
            aria-pressed={selectingPool ? order > 0 : undefined} aria-description={order ? `第 ${order} 道` : undefined}
            draggable={editable} onDragStart={event => startDrag(event, node.key)} onDragEnd={() => setDragging('')}
            onClick={() => {
              if (!selectingPool) { open(node.key); return; }
              setPoolSelection(order ? selectedPool.filter(key => key !== node.key) : [...selectedPool, node.key]);
            }}>
            {order > 0 && <span className="route-pool-order" aria-hidden="true">{order}</span>}{node.code}
          </button>{removeButton(node.key, node.code, true)}</div>;
        })}
        <PadOptions options={padOptions} open={openPad} remove={editable ? removePad : undefined}
          dragStart={editable && !linkMode ? (event, op) => startDrag(event, padDragKey(op)) : undefined} dragEnd={() => setDragging('')}/>
        {editable && !availableFree.length && !padOptions.length && <span className="muted small">拖入工序</span>}
      </div>
      <div className="actions route-pool-actions">
        <button type="button" className="text-button" onClick={viewFree}>查看自由工序规则</button>
        {editable && <button type="button" className="button secondary" onClick={addFree}><Plus size={15}/> 手动添加</button>}
      </div>
    </section>
    {!!unlinked.length && <section aria-label="未连线工序" className="route-free-summary">
      <div><strong>未连线工序</strong><p className="muted small">拖入工艺链可指定顺序。</p></div>
      <div className="actions">{unlinked.map(node => <div className="route-edge" key={node.key}>
        <button type="button" className="text-button route-free-used" draggable={editable} onDragStart={event => startDrag(event, node.key)}
          onDragEnd={() => setDragging('')} onClick={() => open(node.key)}>{node.code}</button>
        <span className="muted small">{node.station ?? '待分配'} · {decimal(node.seconds)} 秒</span>{removeButton(node.key, node.code)}
      </div>)}</div>
    </section>}
    {positions.size ? <div className="route-flow-scroll"><div className={'route-flow' + (dragging ? ' route-flow-dragging' : '')} ref={canvas}
      onDragOver={event => {
        const key = rowTailAtPointer(event);
        setTailTarget(key);
        if (key) dragOver(event);
      }} onDragLeave={event => {
        if (!event.currentTarget.contains(event.relatedTarget as globalThis.Node | null)) setTailTarget(undefined);
      }} onDrop={event => {
        const key = rowTailAtPointer(event);
        setTailTarget(undefined);
        if (key) finishDrop(event, key, 'after');
      }}>
      <svg aria-hidden={!linkMode || undefined}>
        <defs><marker id="route-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M 0 0 L 8 4 L 0 8 z" fill="#52779f"/></marker></defs>
        {paths.map(({from, to, drawing, x, y}) => <g key={JSON.stringify([from, to])} data-route-link={label(from) + ' → ' + label(to)}
          className={linkMode ? 'route-link-control' : undefined}>
          {linkMode && <path d={drawing} className="route-link-hit" fill="none" stroke="transparent" strokeWidth="16"
            onClick={() => removeLink(from, to)}/>}
          <path d={drawing} className="route-link-arrow" fill="none" stroke="#52779f" strokeWidth="2" markerEnd="url(#route-arrow)"/>
          {linkMode && <>
            <circle cx={x} cy={y} r="8" className="route-link-remove" role="button" tabIndex={0}
              aria-label={'移除 ' + label(from) + ' 到 ' + label(to)} onClick={() => removeLink(from, to)}
              onKeyDown={event => {
                if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); removeLink(from, to); }
              }}><title>{'移除 ' + label(from) + ' → ' + label(to)}</title></circle>
            <path d={`M ${x - 3} ${y - 3} l 6 6 m 0 -6 l -6 6`} stroke="#ad302b" strokeWidth="1.5"/>
          </>}
        </g>)}
      </svg>
      {boxes.map(box => {
        const point = positions.get(box.key);
        if (!point) return null;
        return <div className="route-position" data-box-key={box.key} key={box.key} style={{gridColumn:point.column, gridRow:point.row}}>
          {dropTarget(box.members, 'before')}
          {dropTarget(box.members, 'after')}
          {box.members.length > 1 ? <div className="route-peer-box" role="group" aria-label="同级工序"
            onDragOver={linkMode ? undefined : dragOver} onDrop={linkMode ? undefined : event => finishDrop(event, box.key)}>
            <div className="route-peer-heading">同级工序</div>
            <div className="route-forks">{box.members.map(item => renderNode(item, true))}</div>
          </div> : renderNode(box.members[0])}
          {dropTarget(box.members, 'peer')}
        </div>;
      })}
    </div></div> : <Empty>新增工序并拖入路线建立先后关系。</Empty>}
  </section>;
}

function RulePanel({ title, nodes, editable, add, children }: {
  title: string; nodes: Node[]; editable: boolean; add: (key: string) => void; children: ReactNode;
}) {
  const [selected, setSelected] = useState('');
  return <section className="panel">
    <PanelTitle title={title} actions={editable && <>
      <select aria-label={'选择' + title + '工序'} value={selected} onChange={event => setSelected(event.target.value)}>
        <option value="">选择工序</option>{nodes.map(node => <option key={node.key} value={node.key}>{node.code}</option>)}</select>
      <button className="button secondary" disabled={!selected} onClick={() => { add(selected); setSelected(''); }}>添加规则</button></>}/>
    {children}
  </section>;
}

function RuleCard({ name, editable, open, remove, children }: {
  name: string; editable: boolean; open: () => void; remove: () => void; children: ReactNode;
}) {
  return <div className="route-card stack">
    <div className="config-panel-title"><button className="text-button strong" onClick={open}>{name}</button>
      {editable && <button className="text-button" onClick={remove}>移除此规则</button>}</div>
    <fieldset disabled={!editable}>{children}</fieldset>
  </div>;
}

function FreeFields({ rule, change }: {rule: Free; change: (rule: Free) => void}) {
  return <div className="form-grid">
    <Tags label="设备能力" values={rule.capabilities} change={capabilities => change({...rule,capabilities})}/>
    <Tags label="人员资质" values={rule.qualifications} change={qualifications => change({...rule,qualifications})}/>
    {(['movable','confirmed'] as const).map(key => <label key={key} className="balance-check">
      <input type="checkbox" checked={rule[key]} onChange={event => change({...rule,[key]:event.target.checked})}/>
      {{movable:'允许移动',confirmed:'已核实'}[key]}</label>)}
  </div>;
}
