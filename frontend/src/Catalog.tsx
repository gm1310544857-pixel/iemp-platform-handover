import { confirmAction, useLanguage } from './i18n/Language';
import { useEffect, useState, type FormEvent } from 'react';
import { ArrowDownToLine, ArrowDownUp, ChevronLeft, ChevronRight, Copy, FileClock, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react';
import { api, downloadFile, query, request } from './api';
import { resourceNames, type ResourceType, type Category, type CatalogPage, type Operation, type ProjectSummary } from './types';
import { dateText, decimal, Empty, errorText, Loading, Modal, Notice, PageHeading } from './ui';

type Shared = { categories: Category[]; writable: boolean; refresh: () => Promise<void>; notify: (message: string) => void };
type OpDraft = Pick<Operation, 'category_id' | 'code' | 'name' | 'name_zh' | 'seconds' | 'remark' | 'active'> &
  { id?: number; version?: number; reason: string };
const pageSizes = [10, 15, 20, 50, 100];

function operationForm(op?: Operation, copy = false): OpDraft {
  return op ? {
    id: copy ? undefined : op.id, version: copy ? undefined : op.version, code: copy ? '' : op.code,
    name: op.name, name_zh: op.name_zh, category_id: op.category_id,
    seconds: op.seconds, remark: op.remark, active: copy || op.active, reason: '',
  } : { category_id: 0, code: '', name: '', name_zh: '', seconds: '', remark: '', active: true, reason: '' };
}

export function Catalog({ categories, writable, refresh, notify, onProject }: Shared & { onProject: (id: number) => void }) {
  const { language } = useLanguage();
  const langParam = language === 'en' ? 'en' : undefined;
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState({ sort: 'code', direction: 'asc' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [data, setData] = useState<CatalogPage | null>(null);
  const [failure, setFailure] = useState('');
  const [revision, setRevision] = useState(0);
  const [draft, setDraft] = useState<OpDraft | null>(null);
  const [detail, setDetail] = useState<Operation | null>(null);
  const [deleting, setDeleting] = useState<Operation | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [editError, setEditError] = useState('');
  const [busy, setBusy] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [selectionBusy, setSelectionBusy] = useState(false);
  const [selectionError, setSelectionError] = useState('');
  const filters = { q, category_id: category, status };
  const params = query({ ...filters, ...sort });
  const exportParams = query({ ...filters, ...sort, lang: langParam });
  const exportCsvParams = query({ ...filters, ...sort, format: 'csv', lang: langParam });
  const templateHref = '/api/operations/template' + query({ lang: langParam });
  useEffect(() => {
    const controller = new AbortController();
    setFailure('');
    setData(null);
    api<CatalogPage>('/operations' + params + '&page=' + page + '&size=' + pageSize, { signal: controller.signal })
      .then(value => {
        if (!controller.signal.aborted) {
          if (page > 1 && !value.items.length) setPage(1);
          else setData(value);
        }
      })
      .catch(error => { if (!controller.signal.aborted) setFailure(errorText(error)); });
    return () => controller.abort();
  }, [params, page, pageSize, revision]);

  const pageIds = data?.items.map(item => item.id) ?? [];
  const selectedOnPage = pageIds.filter(id => selected.has(id)).length;
  const pageSelected = pageIds.length > 0 && selectedOnPage === pageIds.length;
  function selectRows(ids: number[], checked: boolean) {
    setSelectionError('');
    setSelected(current => {
      const next = new Set(current);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }
  async function selectFiltered() {
    setSelectionBusy(true);
    setSelectionError('');
    try {
      const { ids } = await api<{ ids: number[] }>('/operations/selection' + query(filters));
      selectRows(ids, true);
    } catch (error) { setSelectionError(errorText(error)); }
    finally { setSelectionBusy(false); }
  }
  async function exportSelected(format: 'xlsx' | 'csv') {
    setSelectionBusy(true);
    setSelectionError('');
    try {
      const fileName = language === 'en' ? 'Standard_Time_Library_Selected.' + format : '标准工时库-已选.' + format;
      await downloadFile('/operations/export' + query({ format, ...sort, lang: langParam }), fileName,
        request('POST', { ids: [...selected] }));
    } catch (error) { setSelectionError(errorText(error)); }
    finally { setSelectionBusy(false); }
  }

  const edit = (op?: Operation, copy = false) => { setEditError(''); setDraft(operationForm(op, copy)); };
  const change = <K extends keyof OpDraft>(key: K, value: OpDraft[K]) =>
    setDraft(current => current && { ...current, [key]: value });
  const persist = async (body: OpDraft) => {
    const { id, ...values } = body;
    setBusy(true);
    setEditError('');
    try {
      await api(id ? '/operations/' + id : '/operations', request(id ? 'PUT' : 'POST', values));
      setDraft(null);
      setRevision(current => current + 1);
      await refresh();
      notify('标准工时已保存');
    } catch (error) { setEditError(errorText(error)); }
    finally { setBusy(false); }
  };
  const toggle = (op: Operation) => {
    if (confirmAction('确认' + (op.active ? '停用' : '启用') + '工序 ' + op.code + '？')) void persist({ ...operationForm(op), active: !op.active });
  };
  async function remove() {
    if (!deleting || busy) return;
    setBusy(true); setDeleteError('');
    try {
      await api('/operations/' + deleting.id, request('DELETE', {
        code:deleting.code, version:deleting.version, confirmed:true,
      }));
      setSelected(previous => { const next = new Set(previous); next.delete(deleting.id); return next; });
      if (detail?.id === deleting.id) setDetail(null);
      setDeleting(null);
      setRevision(current => current + 1);
      notify('标准工时已删除');
      void refresh().catch(error => setFailure(errorText(error)));
    } catch (error) { setDeleteError(errorText(error)); }
    finally { setBusy(false); }
  }
  const sorting = (field: string) => {
    setPage(1);
    setSort(current => ({ sort: field, direction: current.sort === field && current.direction === 'asc' ? 'desc' : 'asc' }));
  };
  return <div className="stack">
    <PageHeading title="标准工时库" actions={<>
      <a className="button secondary" href={templateHref}><ArrowDownToLine size={16}/> 下载模板</a>
      {writable && <button className="button secondary" onClick={() => setImportOpen(true)}><Upload size={16}/> 导入工时</button>}
      <a className="button secondary" title="按当前筛选导出" href={'/api/operations/export' + exportParams}><ArrowDownToLine size={16}/> 导出 Excel</a>
      <a className="button secondary" title="按当前筛选导出" href={'/api/operations/export' + exportCsvParams}><ArrowDownToLine size={16}/> 导出 CSV</a>
      {writable && <button className="button primary" onClick={() => edit()}><Plus size={16}/> 新增工序</button>}
    </>}/>
    {failure && <Notice tone="error">{failure}</Notice>}
    {editError && !draft && <Notice tone="error">{editError}</Notice>}
    {selectionError && <Notice tone="error">{selectionError}</Notice>}
    <section className="panel">
      <div className="toolbar">
        <div className="search-field"><Search size={17}/><input aria-label="搜索工序" placeholder="搜索工序编号或名称" value={q} disabled={selectionBusy} onChange={event => { setQ(event.target.value); setPage(1); }}/></div>
        <select aria-label="筛选分类" value={category} disabled={selectionBusy} onChange={event => { setCategory(event.target.value); setPage(1); }}>
          <option value="">全部分类</option>{categories.map(item => <option value={item.id} key={item.id} translate="no">{item.name}</option>)}
        </select>
        <select aria-label="筛选状态" value={status} disabled={selectionBusy} onChange={event => { setStatus(event.target.value); setPage(1); }}>
          <option value="all">全部状态</option><option value="active">启用</option><option value="inactive">不可选</option>
        </select>
        <button className="button secondary" disabled={!data?.total || selectionBusy}
          onClick={() => void selectFiltered()}>全选筛选结果</button>
      </div>
      {selected.size > 0 && <div className="catalog-selection">
        <span className="strong" role="status">已选 {selected.size} 条</span>
        <div className="actions">
          <button className="button secondary" disabled={selectionBusy} onClick={() => void exportSelected('xlsx')}><ArrowDownToLine size={15}/> 导出所选 Excel</button>
          <button className="button secondary" disabled={selectionBusy} onClick={() => void exportSelected('csv')}><ArrowDownToLine size={15}/> 导出所选 CSV</button>
          <button className="text-button" disabled={selectionBusy} onClick={() => { setSelected(new Set()); setSelectionError(''); }}>清空选择</button>
        </div>
      </div>}
      <div className="table-scroll catalog-table">
        <table><thead><tr>
          <th className="catalog-check"><input type="checkbox" aria-label="全选本页" title="全选本页"
            checked={pageSelected} disabled={!pageIds.length || selectionBusy}
            ref={input => { if (input) input.indeterminate = selectedOnPage > 0 && !pageSelected; }}
            onChange={event => selectRows(pageIds, event.target.checked)}/></th>
          <th>类别</th><th><button className="table-sort" onClick={() => sorting('code')}>工序编号 <ArrowDownUp size={12}/></button></th>
          <th><button className="table-sort" onClick={() => sorting('name')}>工序名称 <ArrowDownUp size={12}/></button></th>
          <th className="numeric"><button className="table-sort" onClick={() => sorting('seconds')}>工时（秒） <ArrowDownUp size={12}/></button></th>
          <th>备注</th><th>状态</th><th>版本</th><th><button className="table-sort" onClick={() => sorting('updated_at')}>修改时间 <ArrowDownUp size={12}/></button></th><th>操作</th>
        </tr></thead><tbody>
          {data?.items.map(op => <tr key={op.id} className={selected.has(op.id) ? 'selected-operation' : undefined}>
            <td className="catalog-check"><input type="checkbox" aria-label={'选择 ' + op.code}
              checked={selected.has(op.id)} disabled={selectionBusy} onChange={event => selectRows([op.id], event.target.checked)}/></td>
            <td><span className="pill neutral">{op.category_name}</span></td>
            <td><button className="text-button code" onClick={() => setDetail(op)}>{op.code}</button></td>
            <td translate="no">{op.name}{op.name_zh && <div className="muted small">{op.name_zh}</div>}</td>
            <td className="numeric strong">{decimal(op.seconds)}</td>
            <td className="truncate-cell" translate="no" title={op.remark}>{op.remark || '—'}</td>
            <td><span className={'pill ' + (op.active && op.category_active ? 'success' : 'neutral')}>{op.active ? op.category_active ? '启用' : '分类停用' : '停用'}</span></td>
            <td>V{op.version}</td><td className="nowrap muted small">{dateText(op.updated_at)}</td>
            <td><div className="row-actions">
              <button title="详情与变更记录" aria-label="详情与变更记录" className="icon-button" onClick={() => setDetail(op)}><FileClock size={15}/></button>
              {writable && <>
                <button title="编辑工序" aria-label="编辑工序" className="text-button" onClick={() => edit(op)}><Pencil size={14}/> 编辑</button>
                <button title="复制" aria-label="复制工序" className="icon-button" onClick={() => edit(op, true)}><Copy size={15}/></button>
                <button className="text-button" onClick={() => toggle(op)} disabled={busy}>{op.active ? '停用' : '启用'}</button>
                <button title="删除工序" aria-label="删除工序" className="text-button catalog-delete" disabled={busy || selectionBusy}
                  onClick={() => { setDeleteError(''); setDeleting(op); }}><Trash2 size={14}/> 删除</button>
              </>}
            </div></td>
          </tr>)}
        </tbody></table>
        {!data && !failure && <Loading/>}
        {data && !data.items.length && <Empty>没有符合条件的工序。</Empty>}
      </div>
      {data && <footer className="pagination"><span>共 {data.total} 条</span><div>
        <label className="page-size">每页 <select aria-label="每页条数" value={pageSize}
          onChange={event => { setPageSize(Number(event.target.value)); setPage(1); }}>
          {pageSizes.map(size => <option key={size} value={size}>{size} 条</option>)}
        </select></label>
        <button aria-label="上一页" className="icon-button" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft size={17}/></button>
        <span>第 {page} / {Math.max(1, Math.ceil(data.total / pageSize))} 页</span>
        <button aria-label="下一页" className="icon-button" disabled={page * pageSize >= data.total} onClick={() => setPage(page + 1)}><ChevronRight size={17}/></button>
      </div></footer>}
    </section>
    {importOpen && <Modal title="导入标准工时" wide busy={importBusy} onClose={() => setImportOpen(false)}>
      <OperationImport notify={notify} onBusyChange={setImportBusy} onImported={() => {
        setImportOpen(false);
        setPage(1);
        setRevision(current => current + 1);
        void refresh();
      }}/>
    </Modal>}
    {draft && <Modal title={draft.id ? '编辑标准工时' : '新增标准工时'} onClose={() => setDraft(null)} busy={busy}
      onSubmit={event => { event.preventDefault(); if (!draft.active && data?.items.find(item => item.id === draft.id)?.active &&
        !confirmAction('确认保存并停用该工序？')) return; void persist(draft); }}
      footer={<><button type="button" className="button secondary" onClick={() => setDraft(null)}>取消</button><button className="button primary" disabled={busy}>保存标准工时</button></>}>
      <div className="form-grid">
        <label>工序类别<select required value={draft.category_id || ''} onChange={event => change('category_id', Number(event.target.value))}>
          <option value="">请选择</option>{categories.filter(item => item.active || item.id === draft.category_id).map(item => <option key={item.id} value={item.id} translate="no">{item.name}</option>)}
        </select></label>
        <label>工序编号<input required maxLength={160} value={draft.code} onChange={event => change('code', event.target.value)}/></label>
        <label className="span-two">原始工序名称<input required maxLength={300} value={draft.name} onChange={event => change('name', event.target.value)}/></label>
        <label className="span-two">中文名称<input maxLength={300} value={draft.name_zh} onChange={event => change('name_zh', event.target.value)}/></label>
        <label>最终标准工时（秒）<input required type="number" min=".001" step=".001" value={draft.seconds} onChange={event => change('seconds', event.target.value)}/></label>
        <label>状态<select value={String(draft.active)} onChange={event => change('active', event.target.value === 'true')}>
          <option value="true">启用</option><option value="false">停用</option>
        </select></label>
        {draft.id && <label>变更原因<input maxLength={5000} value={draft.reason} onChange={event => change('reason', event.target.value)}/></label>}
        <label className="span-two">备注<textarea maxLength={5000} value={draft.remark} onChange={event => change('remark', event.target.value)}/></label>
      </div>{editError && <Notice tone="error">{editError}</Notice>}
    </Modal>}
    {deleting && <Modal title="删除标准工时" busy={busy} onClose={() => setDeleting(null)} footer={<>
      <button type="button" className="button secondary" disabled={busy} onClick={() => setDeleting(null)}>取消</button>
      <button type="button" className="button primary" disabled={busy} onClick={() => void remove()}>确认删除</button>
    </>}><div className="stack">
      <p>确认删除以下标准工时？</p>
      <p><strong translate="no">{deleting.code}</strong> · <span translate="no">{deleting.name}</span> · V{deleting.version}</p>
      <p>删除后无法恢复，其变更记录也会一并清理。</p>
      <p>已被引用的工序不能删除，请使用「停用」。</p>
      {deleteError && <Notice tone="error">{deleteError}</Notice>}
    </div></Modal>}
    {detail && <OperationDetail op={detail} onClose={() => setDetail(null)} onProject={onProject}/>}
  </div>;
}

interface Audit { id: number; field: string; old_value: string; new_value: string; modifier: string; reason: string; timestamp: string }
const auditLabels: Record<string, string> = { seconds: '最终标准工时', code: '编号', name: '原始名称', name_zh: '中文名称',
  category_id: '分类编号', active: '状态', remark: '备注', resource_type: '旧版资源备注' };

function auditValue(field: string, value: string) {
  if (field === 'active') return value === 'True' ? '启用' : '停用';
  if (field === 'resource_type') return value === 'UNSPECIFIED' ? '待确认' : resourceNames[value as ResourceType] || value;
  return value || '—';
}

function OperationDetail({ op, onClose, onProject }: {op: Operation; onClose: () => void; onProject: (id: number) => void}) {
  const [data, setData] = useState<{ logs: Audit[]; projects: Pick<ProjectSummary, 'id' | 'code' | 'name' | 'archived'>[] }>();
  const [failure, setFailure] = useState('');
  useEffect(() => {
    const ctrl = new AbortController();
    Promise.all([api<Audit[]>('/operations/' + op.id + '/history', { signal: ctrl.signal }),
      api<Pick<ProjectSummary, 'id' | 'code' | 'name' | 'archived'>[]>('/operations/' + op.id + '/references', { signal: ctrl.signal })])
      .then(([logs, projects]) => setData({ logs, projects }))
      .catch(error => { if (!ctrl.signal.aborted) setFailure(errorText(error)); });
    return () => ctrl.abort();
  }, [op.id]);
  return <Modal title={op.code} onClose={onClose} wide>
    <div className="stack">
      <div><strong translate="no">{op.name}</strong><p className="muted"><span translate="no">{op.category_name}</span> · {decimal(op.seconds)} 秒 · V{op.version}</p></div>
      {failure && <Notice tone="error">{failure}</Notice>}
      {!failure && !data && <Loading/>}
      {data && <>
        <section><h3>项目引用</h3>{data.projects.length ? <div className="actions">{data.projects.map(project =>
          <button className="button secondary" translate="no" key={project.id} onClick={() => { onClose(); onProject(project.id); }}>{project.name}</button>
        )}</div> : <p className="muted">当前无项目引用。</p>}</section>
        <section><h3>变更记录</h3>{data.logs.length ? <div className="table-scroll"><table><thead><tr><th>字段</th><th>修改前</th><th>修改后</th><th>操作者</th><th>时间</th><th>原因</th></tr></thead>
          <tbody>{data.logs.map(log => <tr key={log.id}><td>{auditLabels[log.field] || log.field}</td><td>{auditValue(log.field, log.old_value)}</td><td>{auditValue(log.field, log.new_value)}</td>
            <td>{log.modifier}</td><td>{dateText(log.timestamp)}</td><td>{log.reason || '—'}</td></tr>)}</tbody></table></div> :
          <p className="muted">暂无变更记录。</p>}</section>
      </>}
    </div>
  </Modal>;
}

export function Categories({ categories, writable, notify, refresh }: Shared) {
  const [edit, setEdit] = useState<Partial<Category> | null>(null);
  const [deleting, setDeleting] = useState<Category | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const term = search.trim().toLocaleLowerCase();
  const filtered = categories.filter(item => (!term || [item.code, item.name].some(value => value.toLocaleLowerCase().includes(term))) &&
    (status === 'all' || item.active === (status === 'active')));
  function open(item: Partial<Category>) { setFailure(''); setEdit(item); }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!edit) return;
    const { id, ...values } = edit;
    if (!values.active && categories.find(item => item.id === id)?.active &&
        !confirmAction('确认停用该类别？该类别下的工序将无法新增到项目。')) return;
    setBusy(true);
    setFailure('');
    try {
      await api(id ? '/categories/' + id : '/categories', request(id ? 'PUT' : 'POST', values));
      setEdit(null);
      await refresh();
      notify('工序分类已保存');
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (!deleting || busy) return;
    setBusy(true); setFailure('');
    const {id, ...snapshot} = deleting;
    try {
      await api('/categories/' + id, request('DELETE', {...snapshot, confirmed:true}));
      setDeleting(null);
      await refresh();
      notify('工序分类已删除');
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }
  return <div className="stack">
    <PageHeading title="工序分类" actions={writable &&
      <button className="button primary" disabled={busy} onClick={() => open({ code: '', name: '', sort_order: Math.max(0, ...categories.map(item => item.sort_order)) + 1, active: true })}><Plus size={16}/> 新增分类</button>}/>
    {failure && !edit && !deleting && <Notice tone="error">{failure}</Notice>}
    <section className="panel">
      <div className="toolbar">
        <div className="search-field"><Search size={17}/><input aria-label="搜索分类" placeholder="搜索分类编码或名称" value={search} onChange={event => setSearch(event.target.value)}/></div>
        <select aria-label="筛选分类状态" value={status} onChange={event => setStatus(event.target.value)}>
          <option value="all">全部状态</option><option value="active">已启用</option><option value="inactive">已停用</option>
        </select>
      </div>
      <div className="table-scroll categories-table"><table><thead><tr><th>分类编码</th><th>显示名称</th><th>排序</th><th>状态</th>{writable && <th>操作</th>}</tr></thead>
      <tbody>{filtered.map(item => <tr key={item.id}><td className="code">{item.code}</td><td translate="no">{item.name}</td><td>{item.sort_order}</td>
        <td><span className={'pill ' + (item.active ? 'success' : 'neutral')}>{item.active ? '已启用' : '已停用'}</span></td>
        {writable && <td><div className="row-actions">
          <button className="text-button" disabled={busy} onClick={() => open(item)}><Pencil size={14}/> 编辑</button>
          <button className="text-button category-delete" aria-label="删除分类" disabled={busy}
            onClick={() => { setFailure(''); setDeleting(item); }}><Trash2 size={14}/> 删除</button>
        </div></td>}
      </tr>)}</tbody></table>{!filtered.length && <Empty>{categories.length ? '没有符合条件的分类。' : '暂无工序分类。'}</Empty>}</div>
      <div className="panel-foot">共 {filtered.length} 条</div>
    </section>
    {edit && <Modal title={edit.id ? '编辑工序分类' : '新增工序分类'} onClose={() => setEdit(null)} onSubmit={save} busy={busy}
      footer={<><button type="button" className="button secondary" onClick={() => setEdit(null)}>取消</button><button className="button primary" disabled={busy}>保存分类</button></>}>
      <div className="form-grid">
        <label>分类编码<input required maxLength={80} readOnly={Boolean(edit.id)} value={edit.code} onChange={event => setEdit({ ...edit, code: event.target.value })}/></label>
        <label>显示名称<input required maxLength={120} value={edit.name} onChange={event => setEdit({ ...edit, name: event.target.value })}/></label>
        <label>排序<input required type="number" min="0" step="1" value={edit.sort_order} onChange={event => setEdit({ ...edit, sort_order: Number(event.target.value) })}/></label>
        <label>状态<select aria-label="状态" value={String(edit.active)} onChange={event => setEdit({ ...edit, active: event.target.value === 'true' })}><option value="true">已启用</option><option value="false">已停用</option></select></label>
      </div>{failure && <Notice tone="error">{failure}</Notice>}
    </Modal>}
    {deleting && <Modal title="删除工序分类" busy={busy} onClose={() => setDeleting(null)} footer={<>
      <button type="button" className="button secondary" disabled={busy} onClick={() => setDeleting(null)}>取消</button>
      <button type="button" className="button primary" disabled={busy} onClick={() => void remove()}>确认删除</button>
    </>}><div className="stack">
      <p>确认删除以下工序分类？</p>
      <p><strong translate="no">{deleting.code}</strong> · <span translate="no">{deleting.name}</span></p>
      <p>删除后无法恢复。仅可删除没有工序且未被历史方案或工艺规则引用的分类。</p>
      {failure && <Notice tone="error">{failure}</Notice>}
    </div></Modal>}
  </div>;
}

type ImportAction = 'add' | 'update' | 'skip' | 'error';
interface ImportPlan {
  counts: Record<ImportAction, number>;
  lines: {line: number; code: string; old: number | null; new: number | null; action: ImportAction; message: string}[];
  token: string;
}
const actionNames: Record<ImportAction, string> = { add: '新增', update: '更新', skip: '跳过', error: '错误' };

function OperationImport({ onImported, notify, onBusyChange }: {
  onImported: () => void; notify: Shared['notify']; onBusyChange?: (busy: boolean) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [overwrite, setOverwrite] = useState(false);
  const [preview, setPreview] = useState<ImportPlan | null>(null);
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(commit = false) {
    if (!file) return;
    if (commit && !confirmAction('确认导入？系统将写入预览中的新增和更新行，错误行将跳过。')) return;
    const body = new FormData();
    body.set('file', file);
    body.set('update_existing', String(overwrite));
    if (commit && preview) body.set('token', preview.token);
    setBusy(true);
    onBusyChange?.(true);
    setFailure('');
    try {
      const plan = await api<ImportPlan>('/operations/import/' + (commit ? 'commit' : 'preview'), { method: 'POST', body });
      if (commit) {
        setPreview(null);
        onImported();
        notify('导入完成 · 新增 ' + plan.counts.add + ' 条，更新 ' + plan.counts.update + ' 条');
      } else setPreview(plan);
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); onBusyChange?.(false); }
  }
  return <div className="stack">
    <div className="stack">
      <p className="muted">上传 Excel、UTF-8 CSV 或种子 JSON。预览后确认写入。</p>
      <div><a href={'/api/operations/template' + query({ lang: useLanguage().language === 'en' ? 'en' : undefined })} className="text-button"><ArrowDownToLine size={15}/> 下载标准工时导入模板</a></div>
      <label className="upload-field"><Upload size={20}/> 选择导入文件 <input type="file" accept=".xlsx,.csv,.json" disabled={busy}
        onChange={event => { setFile(event.target.files?.[0] || null); setPreview(null); setFailure(''); }}/></label>
      <label className="check"><input type="checkbox" checked={overwrite} disabled={busy} onChange={event => { setOverwrite(event.target.checked); setPreview(null); }}/> 允许更新已存在的工序编号</label>
      <div className="actions"><button className="button primary" disabled={!file || busy} onClick={() => void submit()}>解析并预览</button>
        {preview && <button className="button secondary" disabled={busy || !(preview.counts.add + preview.counts.update)} onClick={() => void submit(true)}>确认导入</button>}</div>
      {busy && <Loading>正在处理文件…</Loading>}{failure && <Notice tone="error">{failure}</Notice>}
    </div>
    {preview && <section className="panel">
      <div className="toolbar">{Object.entries(preview.counts).map(([key, count]) =>
        <span className={'pill ' + (key === 'error' && count ? 'warning' : 'neutral')} key={key}>{actionNames[key as ImportAction]} {count}</span>)}</div>
      <div className="table-scroll capped"><table><thead><tr><th>行号</th><th>工序编号</th><th>操作</th><th>旧工时（秒）</th><th>新工时（秒）</th><th>说明</th></tr></thead>
        <tbody>{preview.lines.map(row => <tr key={row.line}><td>{row.line}</td><td>{row.code || '—'}</td>
          <td>{actionNames[row.action]}</td><td>{decimal(row.old)}</td><td>{decimal(row.new)}</td><td>{row.message || '—'}</td></tr>)}</tbody>
      </table>{!preview.lines.length && <Empty>文件中没有数据行。</Empty>}</div>
    </section>}
  </div>;
}

export function ImportExport({ writable, refresh, notify }: Omit<Shared, 'categories'>) {
  const { language } = useLanguage();
  const langParam = language === 'en' ? 'en' : undefined;
  return <div className="stack">
    <PageHeading title="导入导出"/>
    <section className="panel form-panel"><h2>标准工时库导出</h2>
      <div className="actions"><a href={'/api/operations/export' + query({ lang: langParam })} className="button secondary"><ArrowDownToLine size={16}/> 全库 Excel</a>
        <a href={'/api/operations/export' + query({ format: 'csv', lang: langParam })} className="button secondary"><ArrowDownToLine size={16}/> 全库 CSV</a>
        <a href={'/api/operations/template' + query({ lang: langParam })} className="button secondary"><ArrowDownToLine size={16}/> 空白导入模板</a></div>
    </section>
    {writable && <section className="panel form-panel"><h2>批量导入</h2>
      <OperationImport notify={notify} onImported={() => void refresh()}/>
    </section>}
  </div>;
}

