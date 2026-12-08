import { confirmAction, translateCopy, useLanguage } from './i18n/Language';
import { useCallback, useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import {
  Activity, ArrowDownUp, ArrowRight, BarChart3, Boxes, ChevronRight, ClipboardList,
  Database, FolderKanban, Gauge, GitBranch, LayoutDashboard, LogOut, Plus, Settings, SlidersHorizontal, Workflow,
} from 'lucide-react';
import { api, request } from './api';
import { Balance, type BalanceMode } from './Balance';
import { Catalog, Categories, ImportExport } from './Catalog';
import { Configuration } from './Configuration';
import { ProcessRoute } from './ProcessRoute';
import { RouteDraftAllocation } from './RouteDraftAllocation';
import { ProjectDialog, Projects, type Updates } from './ProjectActions';
import { Analysis, Metrics, ReportLink, StationChart, TargetPanel } from './Results';
import { AdminUserManager, ChangePasswordCard } from './UserManagement';
import type { CatalogPage, Category, Project, ProjectSummary, User } from './types';
import { dateText, decimal, Empty, errorText, fixed, Loading, Notice, PageHeading, PanelTitle, percent } from './ui';

const nav = [
  { key: 'home', title: '工作台', icon: LayoutDashboard, group: '概览' },
  { key: 'catalog', title: '标准工时库', icon: Database, group: '基础数据' },
  { key: 'categories', title: '工序分类', icon: Boxes },
  { key: 'projects', title: '项目管理', icon: FolderKanban, group: '项目作业' },
  { key: 'config', title: '工艺配置', icon: SlidersHorizontal },
  { key: 'route', title: '工艺路线配置', icon: GitBranch },
  { key: 'analysis', title: '节拍分析', icon: BarChart3 },
  { key: 'balance', title: '线平衡优化', icon: Workflow },
  { key: 'transfer', title: '导入导出', icon: ArrowDownUp, group: '系统' },
  { key: 'settings', title: '系统设置', icon: Settings },
] as const;
type Page = typeof nav[number]['key'];
type Route = { page: Page; id?: number; draftId?: string };

function readRoute(): Route {
  const [path, query = ''] = window.location.hash.slice(1).split('?');
  const [page, id] = path.split('/');
  const value = new URLSearchParams(query).get('routeDraft');
  const draftId = value && /^[a-f0-9]{32}$/.test(value) && (page === 'config' || page === 'route') ? value : undefined;
  return {page: nav.find(item => item.key === page)?.key || 'home', id: /^\d+$/.test(id || '') ? Number(id) : undefined, draftId};
}

function routeUrl(page: Page, id?: number, draftId?: string) {
  const address = '#' + page + (id && (page === 'config' || page === 'route' || page === 'analysis' || page === 'balance') ? '/' + id : '');
  return draftId ? address + '?routeDraft=' + encodeURIComponent(draftId) : address;
}

export default function App({ externalUser, onExternalLogout }: { externalUser?: User; onExternalLogout?: () => void } = {}) {
  useLanguage();
  const [user, setUser] = useState<User | null | undefined>(externalUser);
  const [error, setError] = useState('');
  useEffect(() => {
    if (externalUser) {
      setUser(externalUser);
      setError('');
      return;
    }
    api<User>('/auth/me').then(setUser).catch(error => {
      if (errorText(error) !== '请先登录') setError(errorText(error));
      setUser(null);
    });
    const expire = () => setUser(null);
    window.addEventListener('session-expired', expire);
    return () => window.removeEventListener('session-expired', expire);
  }, [externalUser]);
  if (user === undefined) return <div className="splash"><Loading/></div>;
  if (error) return <div className="splash"><Notice tone="error">{error}
    <button className="text-button" onClick={() => window.location.reload()}>重试</button></Notice></div>;
  if (!user) return <Login onLogin={setUser} initialError={error}/>;
  return <Workspace user={user} onLogout={() => { setUser(null); onExternalLogout?.(); }}/>;
}

function Login({ onLogin, initialError }: {onLogin: (user: User) => void; initialError: string}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [failure, setFailure] = useState(initialError);
  const [busy, setBusy] = useState(false);
  async function signIn(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setFailure('');
    try { onLogin(await api<User>('/auth/login', request('POST', { username, password }))); }
    catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }
  return <main className="login-screen">
    <div className="login-visual">
      <div className="brand"><div className="brand-icon"><Gauge size={24}/></div><div><strong>燃油箱标准工时</strong><small>管理系统 V1.0</small></div></div>
      <div className="login-message"><Activity size={34}/><h1>燃油箱标准工时<br/>管理系统</h1><p>维护标准工时、配置项目工艺、分析产线节拍</p></div>
      <div className="login-grid" aria-hidden="true"><span/><span/><span/><span/><span/><span/></div>
    </div>
    <div className="login-main">
      <form className="login-form" onSubmit={signIn}>
        <div className="login-icon"><Gauge size={24}/></div>
        <h2>登录系统</h2>
        <p className="muted">使用管理员或只读账号访问工作台。</p>
        <label>账号<input autoFocus required autoComplete="username" maxLength={80} value={username} onChange={event => setUsername(event.target.value)}/></label>
        <label>密码<input type="password" required autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)}/></label>
        {failure && <Notice tone="error">{failure}</Notice>}
        <button className="button primary" disabled={busy}>{busy ? '正在登录…' : '登录'} <ArrowRight size={17}/></button>
      </form>
    </div>
  </main>;
}

function Workspace({ user, onLogout }: {user: User; onLogout: () => void}) {
  const [route, setRoute] = useState(readRoute);
  const [selected, setSelected] = useState<number | undefined>(() => readRoute().id);
  const [data, setData] = useState<{categories: Category[]; projects: ProjectSummary[]; operationCount: number}>();
  const [project, setProject] = useState<Project | null>(null);
  const [projectError, setProjectError] = useState('');
  const [balanceMode, setBalanceMode] = useState<BalanceMode>('quick');
  const [failure, setFailure] = useState('');
  const [toast, setToast] = useState('');
  const [dialog, setDialog] = useState<{source?: ProjectSummary; updates?: Updates} | null>(null);
  const dirty = useRef(false);
  const writable = true;
  const isAdmin = user.role === 'ADMIN';
  const page = route.page;
  const current = route.id ?? selected ?? data?.projects.find(item => !item.archived)?.id ?? data?.projects[0]?.id;
  const currentRevision = data?.projects.find(item => item.id === current)?.revision;

  const refresh = useCallback(async () => {
    try {
      const [categories, projects, operations] = await Promise.all([
        api<Category[]>('/categories'), api<ProjectSummary[]>('/projects'), api<CatalogPage>('/operations?size=1'),
      ]);
      setData({ categories, projects, operationCount: operations.total });
      setFailure('');
    } catch (error) { setFailure(errorText(error)); }
  }, []);

  const updateActiveProject = useCallback((saved: Project) => {
    setProject(previous => previous?.id === saved.id ? saved : previous);
    void refresh();
  }, [refresh]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    const update = () => {
      const next = readRoute();
      if (dirty.current && route.page === 'config' && !route.draftId && (next.page === 'balance' || next.page === 'route')) {
        window.history.replaceState(null, '', routeUrl(route.page, route.id ?? current, route.draftId));
        setToast('工艺配置有未保存的修改，请先点击「保存项目」。');
        return;
      }
      if (dirty.current && !confirmAction('项目有未保存的修改，确认离开？')) {
        window.history.replaceState(null, '', routeUrl(route.page, route.id ?? current, route.draftId));
        return;
      }
      dirty.current = false;
      setRoute(next);
      if (next.id) setSelected(next.id);
    };
    const warn = (event: BeforeUnloadEvent) => {
      if (!dirty.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('hashchange', update);
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('hashchange', update);
      window.removeEventListener('beforeunload', warn);
    };
  }, [route, current]);

  useEffect(() => {
    if (!current) { setProject(null); return; }
    const controller = new AbortController();
    setProjectError('');
    api<Project>('/projects/' + current, { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) setProject(value); })
      .catch(error => { if (!controller.signal.aborted) setProjectError(errorText(error)); });
    return () => controller.abort();
  }, [current, currentRevision]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 3300);
    return () => clearTimeout(timer);
  }, [toast]);

  function navigate(target: Page, id?: number, draftId?: string) {
    const url = routeUrl(target, id ?? current, draftId);
    if (target === page && (id == null || id === current) && draftId === route.draftId) return;
    if (dirty.current && page === 'config' && !route.draftId && (target === 'balance' || target === 'route')) {
      setToast('工艺配置有未保存的修改，请先点击「保存项目」。');
      return;
    }
    if (dirty.current && !confirmAction('项目有未保存的修改，确认离开？')) return;
    dirty.current = false;
    if (id) setSelected(id);
    window.history.pushState(null, '', url);
    setRoute(readRoute());
    window.scrollTo({ top: 0 });
  }
  function link(event: MouseEvent<HTMLAnchorElement>, target: Page, id?: number) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    navigate(target, id);
  }
  function newProject() {
    if (dirty.current && !confirmAction('当前项目有未保存修改。继续创建项目？')) return;
    setDialog({});
  }
  function dialogSaved(saved: Project) {
    dirty.current = false;
    setDialog(null);
    setProject(saved);
    navigate('config', saved.id);
    void refresh();
    setToast('项目已创建');
  }
  async function projectDeleted(id: number) {
    const remaining = data?.projects.filter(item => item.id !== id) ?? [];
    setData(previous => previous ? {...previous, projects:previous.projects.filter(item => item.id !== id)} : previous);
    if (current === id) {
      dirty.current = false;
      setProject(null);
      setProjectError('');
      setSelected((remaining.find(item => !item.archived) ?? remaining[0])?.id);
      if (route.id === id) {
        window.history.replaceState(null, '', '#projects');
        setRoute({page:'projects'});
      }
    }
    await refresh();
  }
  async function logout() {
    if (dirty.current && !confirmAction('项目有未保存的修改，确认退出？')) return;
    try { await api('/auth/logout', request('POST')); onLogout(); }
    catch (error) { setFailure(errorText(error)); }
  }

  const active = project?.id === current && project && project.revision >= (currentRevision ?? 0) ? project : null;
  const shared = { categories: data?.categories || [], writable, refresh, notify: setToast };
  return <div className="app-shell">
    <aside className="sidebar" aria-label="主导航">
      <a className="brand" href="#home" onClick={event => link(event, 'home')}>
        <div className="brand-icon"><Gauge size={22}/></div><div><strong>燃油箱标准工时</strong><small>管理系统 V1.0</small></div>
      </a>
      <nav>{nav.map(item => <div key={item.key}>
        {'group' in item && <div className="nav-group">{item.group}</div>}
        <a href={routeUrl(item.key, current)} onClick={event => link(event, item.key)}
          className={'nav-link ' + (page === item.key ? 'selected' : '')} aria-current={page === item.key ? 'page' : undefined}>
          <item.icon size={17}/><span>{item.title}</span>
        </a>
      </div>)}</nav>
      <div className={'sidebar-footer' + (user.login_required === false ? ' local-workspace-footer' : '')}>
        {user.login_required === false ? <><Gauge size={19}/><div><strong>本地工作区</strong><small>直接使用</small></div></> : <>
          <div className="avatar">{user.username.slice(0, 1).toUpperCase()}</div>
          <div><strong>{user.username}</strong><small>{writable ? '管理员' : '只读用户'}</small></div>
          <button className="icon-button" title="退出登录" aria-label="退出登录" onClick={() => void logout()}><LogOut size={17}/></button>
        </>}
      </div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <div className="breadcrumb"><span>标准工时管理</span><ChevronRight size={13}/><strong>{nav.find(item => item.key === page)?.title}</strong></div>
        {page !== 'catalog' && page !== 'categories' && <div className="top-actions">
          <label className="project-picker"><FolderKanban size={16}/><span>当前项目</span>
            <select aria-label="切换当前项目" value={current || ''} onChange={event => {
              const id = Number(event.target.value);
              if (page === 'config' || page === 'route' || page === 'analysis' || page === 'balance') navigate(page, id);
              else { setSelected(id); setRoute({ page }); if (route.id) window.history.replaceState(null, '', routeUrl(page)); }
            }}>
              {!data?.projects.length && <option value="">暂无项目</option>}
              {data?.projects.map(item => <option value={item.id} key={item.id} translate="no">{item.name}{item.archived ? translateCopy('（已归档）') : ''}</option>)}
            </select>
          </label>
          {writable && <button className="button primary top-new" onClick={newProject}><Plus size={17}/> 新建项目</button>}
        </div>}
      </header>
      <main className="content">
        {failure && <div className="global-error"><Notice tone="error">{failure} <button className="text-button" onClick={() => void refresh()}>重试</button></Notice></div>}
        {!data && !failure ? <Loading/> : data && <>
          {page === 'home' && <Dashboard active={active} projects={data.projects} count={data.operationCount} isAdmin={isAdmin}
            loading={Boolean(current && !active && !projectError)} projectError={projectError} onOpen={id => navigate('config', id)} onAnalysis={() => navigate('analysis')}
            onProjects={() => navigate('projects')} onCatalog={() => navigate('catalog')} onNew={writable ? newProject : undefined}/>}
          {page === 'catalog' && <Catalog {...shared} onProject={id => navigate('config', id)}/>}
          {page === 'categories' && <Categories {...shared}/>}
          {page === 'projects' && <Projects projects={data.projects} writable={writable} isAdmin={isAdmin} refresh={refresh} notify={setToast}
            onNew={newProject} onOpen={id => navigate('config', id)} onClone={source => setDialog({ source })} onDeleted={projectDeleted} onEdited={updateActiveProject}/>}
          {page === 'transfer' && <ImportExport {...shared}/>}
          {page === 'settings' && <SettingsPage user={user} onLogout={() => void logout()} notify={setToast}/>}
          {(page === 'config' || page === 'route' || page === 'analysis' || page === 'balance') && (projectError ? <Notice tone="error">{projectError}</Notice> :
            !current ? <section className="panel"><Empty>暂无项目，请先在项目管理中新建。</Empty></section> :
            !active ? <Loading/> : page === 'config' ?
              route.draftId ? <RouteDraftAllocation key={active.id + '/' + route.draftId} project={active} draftId={route.draftId} writable={writable}
                onDirty={value => { dirty.current = value; }} onBack={id => navigate('route', active.id, id)}/> :
              <Configuration key={active.id} project={active} categories={data.categories} writable={writable}
                onDirty={value => { dirty.current = value; }} onSaved={saved => {
                  setProject(previous => previous?.id === saved.id ? saved : previous);
                  setToast('项目已保存');
                  void refresh();
                }}
                onBalance={() => navigate('balance')} onClone={(source, updates) => setDialog({ source, updates })}/> :
              page === 'route' ? <ProcessRoute key={active.id} project={active} writable={writable} draftId={route.draftId}
                onSaved={saved => { updateActiveProject(saved); setToast('工艺路线已发布为 V' + saved.revision); }}
                onDirty={value => { dirty.current = value; }} onBalance={() => navigate('balance')}
                onConfig={() => navigate('config')}/> :
              page === 'balance' ? <Balance key={active.id} project={active} writable={writable} notify={setToast}
                onConfig={() => navigate('config')} onProjectSaved={updateActiveProject}
                mode={balanceMode} onModeChange={setBalanceMode}/> :
              <div className="stack"><PageHeading title="节拍分析"
                actions={<><button className="button secondary" onClick={() => navigate('config')}>工艺配置</button><ReportLink id={active.id} revision={active.revision}/></>}/>
                <Analysis result={active.result}/>
              </div>
          )}
        </>}
      </main>
    </div>
    {toast && <div className="toast" role="status">{toast}</div>}
    {dialog && <ProjectDialog {...dialog} projects={data?.projects ?? []} onClose={() => setDialog(null)} onSaved={dialogSaved}/>}
  </div>;
}

function Dashboard({ active, projects, count, isAdmin, loading, projectError, onOpen, onAnalysis, onProjects, onCatalog, onNew }: {
  active: Project | null; projects: ProjectSummary[]; count: number; isAdmin?: boolean; loading: boolean; projectError: string;
  onOpen: (id: number) => void; onAnalysis: () => void; onProjects: () => void; onCatalog: () => void; onNew?: () => void;
}) {
  return <div className="stack dashboard">
    <PageHeading title="工作台"
      actions={<><button className="button secondary" onClick={onCatalog}><Database size={16}/> 标准工序 {count} 条</button>
        <button className="button secondary" onClick={onProjects}><FolderKanban size={16}/> 项目 {projects.length} 个</button></>}/>
    {projectError && <Notice tone="error">{projectError}</Notice>}
    {loading ? <section className="panel"><Loading/></section> : active ? <>
      <section className="project-banner">
        <div className="banner-icon"><ClipboardList size={25}/></div>
        <div className="banner-text"><h2 translate="no">{active.name}</h2></div>
        <div className="banner-actions"><button className="button banner-secondary" onClick={onAnalysis}>节拍分析</button>
          <button className="button banner-primary" onClick={() => onOpen(active.id)}>进入工艺配置 <ArrowRight size={17}/></button></div>
      </section>
      <Metrics result={active.result}/>
      {active.result.message && <Notice tone="warning">{active.result.message}</Notice>}
      <div className="overview-grid"><StationChart result={active.result}/><TargetPanel result={active.result}/></div>
    </> : !projectError && <section className="panel"><Empty>暂无项目。{onNew && <button className="text-button" onClick={onNew}>新建项目</button>}</Empty></section>}
    <section className="panel"><PanelTitle title="最近修改项目" actions={<button className="text-button" onClick={onProjects}>全部项目 <ArrowRight size={15}/></button>}/>
      <div className="table-scroll"><table><thead><tr><th>项目名称 / 编号</th>{isAdmin && <th>创建人</th>}<th>整线 CT（秒）</th><th>UPH</th><th>人工线平衡率</th><th>更新时间</th><th>状态</th></tr></thead>
        <tbody>{projects.slice(0, 6).map(item => <tr key={item.id}>
          <td><button className="text-button strong" translate="no" onClick={() => onOpen(item.id)}>{item.name}</button><div className="muted small" translate="no">{item.code}</div></td>
          {isAdmin && <td className="nowrap muted" translate="no">{item.owner_username || '—'}</td>}
          <td>{decimal(item.result.ct)}</td><td>{fixed(item.result.uph)}</td><td>{percent(item.result.line_balance)}</td>
          <td className="nowrap muted">{dateText(item.updated_at)}</td><td><span className={'pill ' + (item.archived ? 'neutral' : 'success')}>{item.archived ? '已归档' : '进行中'}</span></td>
        </tr>)}</tbody>
      </table>{!projects.length && <Empty>暂无项目记录。</Empty>}</div>
    </section>
  </div>;
}

function SettingsPage({ user, onLogout, notify }: {user: User; onLogout: () => void; notify: (message: string) => void}) {
  if (user.login_required === false) return <div className="stack">
    <PageHeading title="系统设置"/>
    <section className="panel form-panel"><h2>工作区信息</h2>
      <dl className="detail-list account-list"><div><dt>访问方式</dt><dd>无需登录</dd></div>
        <div><dt>数据保存</dt><dd>本机数据库</dd></div><div><dt>系统版本</dt><dd>V1.0</dd></div></dl>
    </section>
  </div>;
  return <div className="stack">
    <PageHeading title="系统设置"/>
    <section className="panel form-panel"><h2>当前账号</h2>
      <dl className="detail-list account-list"><div><dt>账号</dt><dd translate="no">{user.username}</dd></div>
        <div><dt>角色</dt><dd>{user.role === 'ADMIN' ? '管理员' : '普通用户'}</dd></div><div><dt>系统版本</dt><dd>V1.0</dd></div></dl>
      <div><button className="button secondary" onClick={onLogout}><LogOut size={16}/> 退出登录</button></div>
    </section>
    <ChangePasswordCard notify={notify}/>
    {user.role === 'ADMIN' && <AdminUserManager currentUsername={user.username} notify={notify}/>}
  </div>;
}

