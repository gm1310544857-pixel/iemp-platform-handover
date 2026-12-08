import { confirmAction, translateCopy } from './i18n/Language';
import { useEffect, useState, type FormEvent } from 'react';
import { Archive, ArrowRight, Copy, FileClock, Pencil, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import { api, request } from './api';
import type { Project, ProjectMeta, ProjectSummary, Result } from './types';
import { ReportLink, Metrics } from './Results';
import { dateText, decimal, Empty, errorText, fixed, Loading, Modal, Notice, PageHeading, percent } from './ui';

export const blankProject: ProjectMeta = { code: '', name: '', model: '', target_ct: '', remark: '' };

export function ProjectFields({ values, change, disabled, autoFocus }: {
  values: ProjectMeta; change: (field: keyof ProjectMeta, value: string) => void; disabled?: boolean; autoFocus?: boolean;
}) {
  return <fieldset className="form-grid project-fields" disabled={disabled}>
    <label>项目编号<input required maxLength={80} autoFocus={autoFocus} value={values.code} onChange={event => change('code', event.target.value)}/></label>
    <label>项目名称<input required maxLength={160} value={values.name} onChange={event => change('name', event.target.value)}/></label>
    <label>目标 CT（秒 / 件）<input required type="number" min=".001" step=".001" value={values.target_ct} onChange={event => change('target_ct', event.target.value)}/></label>
    <label>产品型号 / 描述<input maxLength={160} value={values.model} onChange={event => change('model', event.target.value)}/></label>
    <label className="project-remark">项目备注<input maxLength={5000} value={values.remark} onChange={event => change('remark', event.target.value)}/></label>
  </fieldset>;
}

interface Update {sequence: number; code: string; old: string; new: string; delta: string; available: boolean; old_version: number; new_version: number}
export interface Updates { items: Update[]; token: string }

function projectDefaults(source?: ProjectSummary, updates?: Updates): ProjectMeta {
  if (!source) return blankProject;
  const { name, model, target_ct, remark } = source;
  const suffix = translateCopy(updates ? '（工时更新）' : '（副本）');
  return { code: '', name: name.slice(0, 160 - suffix.length) + suffix, model, target_ct, remark };
}

export function ProjectDialog({ projects, source, updates, onClose, onSaved }: {
  projects: ProjectSummary[]; source?: ProjectSummary; updates?: Updates; onClose: () => void; onSaved: (project: Project) => void;
}) {
  const [copyExisting, setCopyExisting] = useState(false);
  const [sourceId, setSourceId] = useState('');
  const [values, setValues] = useState(() => projectDefaults(source, updates));
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const selectedSource = source ?? projects.find(project => String(project.id) === sourceId);
  const needsSource = copyExisting && !selectedSource;
  const canUpdate = !updates || updates.items.some(item => item.available);
  const change = (field: keyof ProjectMeta, value: string) => setValues(current => ({ ...current, [field]: value }));
  function chooseSource(id: string) {
    const nextSource = projects.find(project => String(project.id) === id);
    setSourceId(id);
    setValues(current => ({ ...projectDefaults(nextSource), code: current.code }));
    setFailure('');
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canUpdate || needsSource || busy) return;
    setFailure('');
    setBusy(true);
    try {
      const { code, name, model, target_ct, remark } = values;
      const body = selectedSource ? {
        code, name, update_token: updates?.token,
        model: !updates && model !== selectedSource.model ? model : undefined,
        target_ct: !updates && target_ct !== selectedSource.target_ct ? target_ct : undefined,
        remark: !updates && remark !== selectedSource.remark ? remark : undefined,
      } : values;
      const endpoint = selectedSource ? '/projects/' + selectedSource.id + '/clone' : '/projects';
      const project = await api<Project>(endpoint, request('POST', body));
      onSaved(project);
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }
  const title = updates ? '检查基础工时更新' : source ? '复制项目' : '新建项目';
  return <Modal title={title} onClose={onClose} onSubmit={submit} busy={busy} wide={Boolean(updates)}
    footer={<><button className="button secondary" type="button" disabled={busy} onClick={onClose}>{canUpdate ? '取消' : '关闭'}</button>
      {canUpdate && <button className="button primary" disabled={busy || needsSource}>{updates ? '应用并新建方案' : source ? '确认复制' : '创建项目'}</button>}</>}>
    <div className="stack">
      {!source && <fieldset className="form-grid" disabled={busy}>
        <label className={copyExisting ? undefined : 'span-two'}>创建方式<select value={copyExisting ? 'copy' : 'blank'} onChange={event => {
          setCopyExisting(event.target.value === 'copy');
          chooseSource('');
        }}>
          <option value="blank">从空白创建</option>
          <option value="copy" disabled={!projects.length}>复制已有项目</option>
        </select></label>
        {copyExisting && <label>来源项目<select required value={sourceId} onChange={event => chooseSource(event.target.value)}>
          <option value="">请选择来源项目</option>
          {projects.map(project => <option key={project.id} value={project.id} translate="no">
            {project.code} · {project.name}{project.archived ? translateCopy('（已归档）') : ''}
          </option>)}
        </select></label>}
      </fieldset>}
      {updates && (updates.items.length ? <>
        <Notice>可应用的新版工时将写入新方案。已停用的工序沿用原快照。</Notice>
        <div className="table-scroll capped"><table><thead><tr><th>工序</th><th>旧值（秒）</th><th>新值（秒）</th><th>差值（秒）</th><th>状态</th></tr></thead><tbody>
          {updates.items.map(row => <tr key={row.sequence}><td>{row.sequence} · {row.code}</td>
            <td>{decimal(row.old)} <small>V{row.old_version}</small></td><td>{decimal(row.new)} <small>V{row.new_version}</small></td>
            <td>{decimal(row.delta)}</td><td>{row.available ? '可应用' : '已停用'}</td></tr>)}
        </tbody></table></div>
      </> : <Empty>当前项目引用的基础工时已是最新版本。</Empty>)}
      {canUpdate && !needsSource && (updates ? <fieldset className="form-grid" disabled={busy}>
        <label>项目编号<input required maxLength={80} autoFocus value={values.code} onChange={event => change('code', event.target.value)}/></label>
        <label>项目名称<input required maxLength={160} value={values.name} onChange={event => change('name', event.target.value)}/></label>
      </fieldset> : <ProjectFields values={values} change={change} disabled={busy} autoFocus={Boolean(source)}/>)}
      {failure && <Notice tone="error">{failure}</Notice>}
    </div>
  </Modal>;
}

export function Projects({ projects, writable, isAdmin, onNew, onOpen, onClone, refresh, notify, onDeleted, onEdited }: {
  projects: ProjectSummary[]; writable: boolean; isAdmin?: boolean; onNew: () => void; onOpen: (id: number) => void;
  onClone: (project: ProjectSummary) => void; refresh: () => Promise<void>; notify: (message: string) => void;
  onDeleted: (id: number) => Promise<void>;
  onEdited: (project: Project) => void;
}) {
  const [archived, setArchived] = useState(false);
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<ProjectSummary>();
  const [editing, setEditing] = useState<ProjectSummary>();
  const [historyId, setHistoryId] = useState<number>();
  const [query, setQuery] = useState('');
  const keyword = query.trim().toLocaleLowerCase();
  const list = projects.filter(item => item.archived === archived && (!keyword
    || [item.code, item.name].some(value => value.toLocaleLowerCase().includes(keyword))));
  async function toggle(project: ProjectSummary) {
    if (!confirmAction((project.archived ? '恢复' : '归档') + '项目 ' + project.name + '？', [project.name])) return;
    setBusy(true);
    setFailure('');
    try {
      await api('/projects/' + project.id + '/archive', request('PUT', { archived: !project.archived, revision: project.revision }));
      await refresh();
      notify(project.archived ? '项目已恢复' : '项目已归档');
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (!deleting || busy) return;
    setFailure('');
    setBusy(true);
    try {
      await api('/projects/' + deleting.id, request('DELETE', {code:deleting.code, revision:deleting.revision, confirmed:true}));
      await onDeleted(deleting.id);
      setDeleting(undefined);
      notify('项目已删除');
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }
  return <div className="stack">
    <PageHeading title="项目管理" actions={writable &&
      <button className="button primary" onClick={onNew}><Plus size={16}/> 新建项目</button>}/>
    {failure && !deleting && <Notice tone="error">{failure}</Notice>}
    <section className="panel">
      <div className="tabs"><button className={!archived ? 'active' : ''} onClick={() => setArchived(false)}>进行中</button>
        <button className={archived ? 'active' : ''} onClick={() => setArchived(true)}>已归档</button></div>
      <div className="toolbar project-toolbar">
        <div className="search-field"><Search size={17}/><input type="search" aria-label="搜索项目" placeholder="搜索项目编号或名称"
          value={query} onChange={event => setQuery(event.target.value)}/></div>
        {query && <button className="text-button" onClick={() => setQuery('')}>清空搜索</button>}
        <span className="muted small">共 {list.length} 个项目</span>
      </div>
      <div className="table-scroll"><table><thead><tr><th>项目名称 / 编号</th>{isAdmin && <th>创建人</th>}<th>目标 CT</th><th>整线 CT</th><th>UPH</th><th>人工线平衡率</th><th>最后修改</th><th>操作</th></tr></thead>
        <tbody>{list.map(project => <tr key={project.id}>
          <td><button className="text-button strong" translate="no" onClick={() => onOpen(project.id)}>{project.name}</button><div className="muted small" translate="no">{project.code}</div></td>
          {isAdmin && <td className="nowrap muted" translate="no">{project.owner_username || '—'}</td>}
          <td>{decimal(project.target_ct)} 秒</td><td>{decimal(project.result.ct)}</td><td>{fixed(project.result.uph)}</td>
          <td>{percent(project.result.line_balance)}</td><td className="nowrap muted">{dateText(project.updated_at)}</td>
          <td><div className="row-actions project-row-actions"><button className="text-button" onClick={() => onOpen(project.id)}>配置 <ArrowRight size={13}/></button>
            {writable && <>
              {!project.archived && <button className="text-button" aria-label="编辑项目" disabled={busy}
                onClick={() => setEditing(project)}><Pencil size={14}/> 编辑</button>}
              <button className="text-button" title="复制项目" aria-label="复制项目" disabled={busy} onClick={() => onClone(project)}><Copy size={14}/> 复制</button>
            </>}
            <button className="text-button" aria-label="保存记录" onClick={() => setHistoryId(project.id)}><FileClock size={14}/> 历史记录</button>
            {writable && <>
              <button className="text-button" title={project.archived ? '恢复项目' : '归档项目'} aria-label={project.archived ? '恢复项目' : '归档项目'}
                onClick={() => void toggle(project)} disabled={busy}>{project.archived ? <RotateCcw size={14}/> : <Archive size={14}/>}{project.archived ? '恢复' : '归档'}</button>
              <button className="text-button danger" title="删除项目" aria-label="删除项目" disabled={busy}
                onClick={() => { setFailure(''); setDeleting(project); }}><Trash2 size={14}/> 删除</button>
            </>}
            <ReportLink id={project.id} revision={project.revision}/>
          </div></td>
        </tr>)}</tbody></table>{!list.length && <Empty>{keyword ? '没有找到匹配的项目。' : archived ? '暂无已归档项目。' : '暂无进行中的项目。'}</Empty>}</div>
      <div className="panel-foot">归档会保留项目配置和历史方案，暂停编辑，之后可恢复。</div>
    </section>
    {deleting && <Modal title="删除项目" busy={busy} onClose={() => setDeleting(undefined)} footer={<>
      <button type="button" className="button secondary" disabled={busy} onClick={() => setDeleting(undefined)}>取消</button>
      <button type="button" className="button primary" disabled={busy} onClick={() => void remove()}>确认删除</button>
    </>}>
      <div className="stack">
        <p>确定删除 <strong translate="no">{deleting.name}</strong>（<span translate="no">{deleting.code}</span>）？</p>
        <p>项目配置、历史版本、路线草稿及优化记录将永久删除，无法恢复。</p>
        <p>标准工时库及其他项目继续保留。</p>
        {failure && <Notice tone="error">{failure}</Notice>}
      </div>
    </Modal>}
    {editing && <EditProjectDialog project={editing} onClose={() => setEditing(undefined)} onSaved={saved => {
      onEdited(saved); setEditing(undefined); notify('项目信息已保存');
    }}/>}
    {historyId !== undefined && <ProjectHistory id={historyId} onClose={() => setHistoryId(undefined)}/>}
  </div>;
}

function EditProjectDialog({ project, onClose, onSaved }: {project: ProjectSummary; onClose: () => void; onSaved: (project: Project) => void}) {
  const [values, setValues] = useState<ProjectMeta>(() => ({code:project.code, name:project.name, model:project.model,
    target_ct:String(project.target_ct), remark:project.remark}));
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const dirty = Object.entries(values).some(([field, value]) => value !== String(project[field as keyof ProjectMeta]));
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !dirty) return;
    setBusy(true); setFailure('');
    try { onSaved(await api<Project>('/projects/' + project.id + '/metadata', request('PUT', {...values, revision:project.revision}))); }
    catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }
  return <Modal title="编辑项目" busy={busy} onClose={onClose} onSubmit={save} footer={<>
    <button type="button" className="button secondary" disabled={busy} onClick={onClose}>取消</button>
    <button className="button primary" disabled={busy || !dirty}>保存修改</button>
  </>}>
    <div className="stack"><ProjectFields values={values} change={(field, value) => setValues(previous => ({...previous, [field]:value}))} disabled={busy} autoFocus/>
      {failure && <Notice tone="error">{failure}</Notice>}
    </div>
  </Modal>;
}

interface Version { revision: number; timestamp: string; modifier: string; result: Result }
interface VersionDetail extends Version { configuration: Omit<Project, 'result'> }

export function ProjectHistory({ id, onClose }: {id: number; onClose: () => void}) {
  const [list, setList] = useState<Version[]>();
  const [detail, setDetail] = useState<VersionDetail | null>(null);
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<Version[]>('/projects/' + id + '/versions').then(setList).catch(error => setFailure(errorText(error)));
  }, [id]);
  async function open(revision: number) {
    setBusy(true);
    setFailure('');
    try { setDetail(await api<VersionDetail>('/projects/' + id + '/versions/' + revision)); }
    catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }
  return <Modal title={detail ? '项目方案 V' + detail.revision : '项目保存记录'} onClose={onClose} wide
    footer={detail && <button className="button secondary" onClick={() => setDetail(null)}>返回记录</button>}>
    <div className="stack">
      {failure && <Notice tone="error">{failure}</Notice>}{(busy || (!list && !failure)) && <Loading/>}
      {detail ? <>
        <Metrics result={detail.result}/>
        {!detail.result.model_version && <Notice>历史计算口径。{detail.result.model_note}</Notice>}
        {detail.result.message && <Notice tone="warning">{detail.result.message}</Notice>}
        <div className="table-scroll capped"><table><thead><tr><th>序号</th><th>工位</th><th>工序编号</th><th>分配资源</th><th>工时快照（秒）</th><th>引用版本</th></tr></thead>
          <tbody>{detail.configuration.assignments.map(row => <tr key={row.id}><td>{row.sequence}</td><td>{row.station}</td><td>{row.code}</td>
            <td>{row.resource}</td><td>{decimal(row.seconds)}</td><td>V{row.operation_version}</td></tr>)}</tbody></table></div>
      </> : list && <div className="table-scroll capped"><table><thead><tr><th>版本</th><th>操作者</th><th>保存时间</th><th>CT（秒）</th><th>操作</th></tr></thead>
        <tbody>{list.map(row => <tr key={row.revision}><td>V{row.revision}</td><td>{row.modifier}</td><td>{dateText(row.timestamp)}</td>
          <td>{decimal(row.result.ct)}</td><td><button className="text-button" disabled={busy} onClick={() => void open(row.revision)}>查看快照</button></td></tr>)}</tbody></table></div>}
    </div>
  </Modal>;
}

