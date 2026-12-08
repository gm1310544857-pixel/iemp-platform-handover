import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity, ArrowRight, Check, Copy, Eye, EyeOff, Factory, KeyRound, Shield, SlidersHorizontal,
  Trash2, UserCheck, UserPlus, UserX, Users,
} from 'lucide-react';
import { api, request } from './api';
import { confirmAction, LanguageSwitcher } from './i18n/Language';
import type { ModuleKey, User } from './types';
import { Empty, errorText, Loading, Notice, PanelTitle } from './ui';

export interface ManagedUser {
  id: number;
  username: string;
  role: 'ADMIN' | 'READER';
  active: boolean;
  modules: ModuleKey[];
  password: string;
}

export const MODULE_OPTIONS: ReadonlyArray<{ key: ModuleKey; label: string }> = [
  { key: 'standard-time', label: '标准工时与产线优化' },
  { key: 'packaging', label: '包装方案设计' },
  { key: 'training', label: '工业化培训' },
  { key: 'quotation', label: '报价' },
];

const ALL_MODULE_KEYS: ModuleKey[] = MODULE_OPTIONS.map(item => item.key);
const DEFAULT_USER_MODULE_KEYS: ModuleKey[] = ['standard-time', 'packaging'];

export function PlatformLogin({ onLogin, initialError = '' }: { onLogin: (user: User) => void; initialError?: string }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [failure, setFailure] = useState(initialError);
  const [busy, setBusy] = useState(false);

  async function signIn(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setFailure('');
    try {
      const signed = await api<User>('/auth/login', request('POST', { username, password }));
      onLogin({ ...signed, login_required: true });
    } catch (error) {
      setFailure(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return <main className="login-screen">
    <div className="login-visual">
      <div className="brand">
        <div className="brand-icon"><Factory size={24}/></div>
        <div><strong>工业化工程管理平台</strong><small>IEMP V1.0</small></div>
      </div>
      <div className="login-message">
        <Activity size={34}/>
        <h1>工业化工程<br/>管理平台</h1>
        <p>统一管理标准工时、产线节拍平衡与包装方案设计</p>
      </div>
      <div className="login-grid" aria-hidden="true"><span/><span/><span/><span/><span/><span/></div>
    </div>
    <div className="login-main">
      <div className="login-toolbar"><LanguageSwitcher/></div>
      <form className="login-form" onSubmit={signIn}>
        <div className="login-icon"><Shield size={24}/></div>
        <h2>登录系统</h2>
        <p className="muted">使用管理员或普通用户账号访问平台工作区。</p>
        <label>账号<input autoFocus required autoComplete="username" maxLength={80} value={username} onChange={event => setUsername(event.target.value)}/></label>
        <label>密码<input type="password" required autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)}/></label>
        {failure && <Notice tone="error">{failure}</Notice>}
        <button className="button primary" disabled={busy}>{busy ? '正在登录…' : '登录'} <ArrowRight size={17}/></button>
      </form>
    </div>
  </main>;
}

export function ChangePasswordCard({ notify }: { notify?: (message: string) => void }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setSuccess('');
    if (newPassword.length < 6) {
      setError('新密码长度须至少为 6 位');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('两次输入的新密码不一致');
      return;
    }
    setBusy(true);
    try {
      await api('/auth/password', request('POST', { current_password: currentPassword, new_password: newPassword }));
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess('密码已修改');
      notify?.('密码已修改');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return <section className="panel form-panel">
    <h2>修改本人密码</h2>
    <form className="password-form" onSubmit={submit}>
      <div className="user-form-grid">
        <label>当前密码<input type="password" required autoComplete="current-password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)}/></label>
        <label>新密码（至少 6 位）<input type="password" required minLength={6} maxLength={256} autoComplete="new-password" value={newPassword} onChange={event => setNewPassword(event.target.value)}/></label>
        <label>确认新密码<input type="password" required minLength={6} maxLength={256} autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)}/></label>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {success && <Notice tone="info">{success}</Notice>}
      <div><button className="button secondary" disabled={busy}><KeyRound size={16}/> {busy ? '正在保存…' : '更新密码'}</button></div>
    </form>
  </section>;
}

function toggleModuleItem(list: ModuleKey[], key: ModuleKey): ModuleKey[] {
  return list.includes(key) ? list.filter(item => item !== key) : [...list, key];
}

export function AdminUserManager({ currentUsername, notify }: { currentUsername: string; notify?: (message: string) => void }) {
  const [users, setUsers] = useState<ManagedUser[] | null>(null);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'READER' | 'ADMIN'>('READER');
  const [selectedModules, setSelectedModules] = useState<ModuleKey[]>(DEFAULT_USER_MODULE_KEYS);
  const [creating, setCreating] = useState(false);

  const [resetTarget, setResetTarget] = useState<ManagedUser | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [permTarget, setPermTarget] = useState<ManagedUser | null>(null);
  const [permModules, setPermModules] = useState<ModuleKey[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [showAllPasswords, setShowAllPasswords] = useState(false);
  const [visiblePasswords, setVisiblePasswords] = useState<Set<number>>(() => new Set());
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      setUsers(await api<ManagedUser[]>('/auth/users'));
      setError('');
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function createUser(event: FormEvent) {
    event.preventDefault();
    setError('');
    setFeedback('');
    const trimmed = username.trim();
    if (!trimmed) {
      setError('请输入账号名称');
      return;
    }
    if (password.length < 6) {
      setError('初始密码长度须至少为 6 位');
      return;
    }
    if (role === 'READER' && selectedModules.length === 0) {
      setError('请至少为普通用户勾选一个可用功能模块');
      return;
    }
    setCreating(true);
    try {
      const modulesToSave = role === 'ADMIN' ? ALL_MODULE_KEYS : selectedModules;
      const created = await api<ManagedUser>('/auth/users', request('POST', {
        username: trimmed, password, role, modules: modulesToSave,
      }));
      setUsername('');
      setPassword('');
      setRole('READER');
      setSelectedModules(DEFAULT_USER_MODULE_KEYS);
      setFeedback(`已创建账号 ${created.username}`);
      notify?.('用户账号已创建');
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setCreating(false);
    }
  }

  async function toggleActive(item: ManagedUser) {
    setError('');
    setFeedback('');
    setBusyId(item.id);
    try {
      await api<ManagedUser>(`/auth/users/${item.id}`, request('PUT', { active: !item.active }));
      const msg = item.active ? '账号已停用' : '账号已启用';
      setFeedback(msg);
      notify?.(msg);
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusyId(null);
    }
  }

  async function toggleRole(item: ManagedUser) {
    setError('');
    setFeedback('');
    setBusyId(item.id);
    const nextRole = item.role === 'ADMIN' ? 'READER' : 'ADMIN';
    try {
      await api<ManagedUser>(`/auth/users/${item.id}`, request('PUT', { role: nextRole }));
      setFeedback('账号角色已更新');
      notify?.('账号角色已更新');
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusyId(null);
    }
  }

  async function submitReset(event: FormEvent) {
    event.preventDefault();
    if (!resetTarget) return;
    setError('');
    setFeedback('');
    if (resetPassword.length < 6) {
      setError('新密码长度须至少为 6 位');
      return;
    }
    setBusyId(resetTarget.id);
    try {
      await api<ManagedUser>(`/auth/users/${resetTarget.id}`, request('PUT', { password: resetPassword }));
      setResetTarget(null);
      setResetPassword('');
      setFeedback('用户密码已重置，该账号旧登录会话已自动失效');
      notify?.('用户密码已重置');
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusyId(null);
    }
  }

  async function submitModules(event: FormEvent) {
    event.preventDefault();
    if (!permTarget) return;
    setError('');
    setFeedback('');
    if (permModules.length === 0) {
      setError('请至少为该用户保留一个功能模块权限');
      return;
    }
    setBusyId(permTarget.id);
    try {
      await api<ManagedUser>(`/auth/users/${permTarget.id}`, request('PUT', { modules: permModules }));
      setPermTarget(null);
      setFeedback('功能模块权限已更新');
      notify?.('功能模块权限已更新');
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusyId(null);
    }
  }

  async function removeUser(item: ManagedUser) {
    if (!confirmAction(`确认永久删除账号「${item.username}」？删除后该账号将无法登录。`, [item.username])) return;
    setError('');
    setFeedback('');
    setBusyId(item.id);
    try {
      await api(`/auth/users/${item.id}`, request('DELETE'));
      setFeedback('账号已删除');
      notify?.('账号已删除');
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusyId(null);
    }
  }

  function toggleRowPassword(id: number) {
    setVisiblePasswords(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function copyPassword(item: ManagedUser) {
    if (!item.password) return;
    try {
      await navigator.clipboard.writeText(item.password);
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId(current => current === item.id ? null : current), 1800);
    } catch { /* Clipboard may be blocked on non-HTTPS origins. */ }
  }

  return <section className="panel user-manager-panel" aria-label="账号与用户管理">
    <PanelTitle
      title="账号与用户管理"
      subtitle="管理员可新增用户、按系统功能模块分配访问权限、查看或重置密码，普通用户个人项目与包装方案互相隔离"
      actions={<button type="button" className="button secondary" onClick={() => setShowAllPasswords(value => !value)}>
        {showAllPasswords ? <><EyeOff size={15}/> 隐藏全部密码</> : <><Eye size={15}/> 显示全部密码</>}
      </button>}
    />
    <div className="user-manager-body">
      <form className="user-create-form" onSubmit={createUser}>
        <h3><UserPlus size={16}/> 新增用户账号</h3>
        <div className="user-form-grid">
          <label>登录账号<input required maxLength={80} placeholder="例如：zhangsan 或工号" value={username} onChange={event => setUsername(event.target.value)}/></label>
          <label>初始密码（至少 6 位）<input type="text" required minLength={6} maxLength={256} placeholder="请输入 6 位以上密码" value={password} onChange={event => setPassword(event.target.value)}/></label>
          <label>账号角色
            <select value={role} onChange={event => {
              const next = event.target.value as 'READER' | 'ADMIN';
              setRole(next);
              if (next === 'ADMIN') setSelectedModules(ALL_MODULE_KEYS);
              else setSelectedModules(DEFAULT_USER_MODULE_KEYS);
            }}>
              <option value="READER">普通用户（可新建个人项目与方案，数据互相隔离）</option>
              <option value="ADMIN">管理员（全部模块、查看所有用户数据与账号管理）</option>
            </select>
          </label>
        </div>
        <fieldset className="user-module-fieldset">
          <legend>可用功能模块权限</legend>
          <div className="user-module-checks">
            {MODULE_OPTIONS.map(option => {
              const checked = role === 'ADMIN' || selectedModules.includes(option.key);
              return <label key={option.key} className="user-module-check">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={role === 'ADMIN'}
                  onChange={() => setSelectedModules(previous => toggleModuleItem(previous, option.key))}
                />
                <span>{option.label}</span>
              </label>;
            })}
          </div>
          {role === 'ADMIN' && <p className="muted small">管理员默认拥有全部功能模块权限。</p>}
        </fieldset>
        <div className="user-create-actions">
          <button className="button primary" disabled={creating}><UserPlus size={16}/> {creating ? '正在创建…' : '新增用户'}</button>
        </div>
      </form>

      {error && <Notice tone="error">{error}</Notice>}
      {feedback && <Notice tone="info">{feedback}</Notice>}

      {resetTarget && <form className="user-reset-box" onSubmit={submitReset}>
        <div className="user-reset-head">
          <strong>重置密码：<span translate="no">{resetTarget.username}</span></strong>
          <button type="button" className="text-button" onClick={() => { setResetTarget(null); setResetPassword(''); }}>取消</button>
        </div>
        <div className="user-reset-row">
          <input type="text" required minLength={6} maxLength={256} placeholder="输入新密码（至少 6 位）" value={resetPassword} onChange={event => setResetPassword(event.target.value)}/>
          <button className="button primary" disabled={busyId === resetTarget.id}>确认重置</button>
        </div>
      </form>}

      {permTarget && <form className="user-reset-box" onSubmit={submitModules}>
        <div className="user-reset-head">
          <strong>分配功能模块权限：<span translate="no">{permTarget.username}</span></strong>
          <button type="button" className="text-button" onClick={() => setPermTarget(null)}>取消</button>
        </div>
        <div className="user-module-checks">
          {MODULE_OPTIONS.map(option => <label key={option.key} className="user-module-check">
            <input
              type="checkbox"
              checked={permModules.includes(option.key)}
              onChange={() => setPermModules(previous => toggleModuleItem(previous, option.key))}
            />
            <span>{option.label}</span>
          </label>)}
        </div>
        <div><button className="button primary" disabled={busyId === permTarget.id}>保存模块权限</button></div>
      </form>}

      {users === null ? <Loading/> : !users.length ? <Empty>暂无账号记录。</Empty> : <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>账号</th>
              <th>密码</th>
              <th>角色</th>
              <th>功能模块权限</th>
              <th>状态</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {users.map(item => {
              const isSelf = item.username === currentUsername;
              const disabled = busyId === item.id;
              const isPasswordShown = showAllPasswords || visiblePasswords.has(item.id);
              return <tr key={item.id}>
                <td>
                  <strong translate="no">{item.username}</strong>
                  {isSelf && <span className="pill neutral user-self-tag">当前账号</span>}
                </td>
                <td className="user-password-cell">
                  {item.password ? <div className="user-password-wrap">
                    <code translate="no">{isPasswordShown ? item.password : '••••••••'}</code>
                    <button type="button" className="icon-inline-btn" aria-label={isPasswordShown ? '隐藏密码' : '显示密码'}
                      title={isPasswordShown ? '隐藏密码' : '显示密码'} onClick={() => toggleRowPassword(item.id)}>
                      {isPasswordShown ? <EyeOff size={14}/> : <Eye size={14}/>}
                    </button>
                    <button type="button" className="icon-inline-btn" aria-label="复制密码" title="复制密码"
                      onClick={() => void copyPassword(item)}>
                      {copiedId === item.id ? <Check size={14}/> : <Copy size={14}/>}
                    </button>
                  </div> : <span className="muted small">重置后可见</span>}
                </td>
                <td><span className={'pill ' + (item.role === 'ADMIN' ? 'warning' : 'neutral')}>{item.role === 'ADMIN' ? '管理员' : '普通用户'}</span></td>
                <td>
                  <div className="user-module-tags">
                    {item.role === 'ADMIN'
                      ? <span className="pill success">全部模块</span>
                      : (item.modules?.length
                          ? MODULE_OPTIONS.filter(opt => item.modules.includes(opt.key)).map(opt =>
                              <span key={opt.key} className="pill neutral">{opt.label}</span>)
                          : <span className="muted small">未分配模块</span>)}
                  </div>
                </td>
                <td><span className={'pill ' + (item.active ? 'success' : 'neutral')}>{item.active ? '启用中' : '已停用'}</span></td>
                <td className="row-actions user-row-actions">
                  {item.role !== 'ADMIN' && <button type="button" className="text-button" disabled={disabled}
                    onClick={() => { setResetTarget(null); setPermTarget(item); setPermModules(item.modules ?? []); }}>
                    <SlidersHorizontal size={14}/> 模块权限
                  </button>}
                  <button type="button" className="text-button" disabled={disabled}
                    onClick={() => { setPermTarget(null); setResetTarget(item); setResetPassword(''); }}>
                    <KeyRound size={14}/> 重置密码
                  </button>
                  <button type="button" className="text-button" disabled={disabled || isSelf} onClick={() => void toggleRole(item)}>
                    <Users size={14}/> {item.role === 'ADMIN' ? '设为普通用户' : '设为管理员'}
                  </button>
                  <button type="button" className="text-button" disabled={disabled || isSelf} onClick={() => void toggleActive(item)}>
                    {item.active ? <><UserX size={14}/> 停用</> : <><UserCheck size={14}/> 启用</>}
                  </button>
                  <button type="button" className="text-button danger" disabled={disabled || isSelf} onClick={() => void removeUser(item)}>
                    <Trash2 size={14}/> 删除
                  </button>
                </td>
              </tr>;
            })}
          </tbody>
        </table>
      </div>}
    </div>
  </section>;
}
