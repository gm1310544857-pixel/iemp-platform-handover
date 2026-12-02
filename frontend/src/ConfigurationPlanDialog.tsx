import { useEffect, useState, type FormEvent } from 'react';
import { api, request } from './api';
import type { Project } from './types';
import { dateText, Empty, errorText, Loading, Modal, Notice } from './ui';

interface ConfigurationPlan {
  id: number; name: string; source_project_code: string; source_revision: number; created_at: string;
  station_count: number; operation_count: number; resource_count: number;
}

export function ConfigurationPlanDialog({ mode, project, revision, onClose, onPlanSaved, onImported }: {
  mode: 'save' | 'import'; project: Project; revision: number;
  onClose: () => void; onPlanSaved: (name: string) => void; onImported: (saved: Project) => void;
}) {
  const [name, setName] = useState(() => project.name.slice(0, 145) + ' V' + revision);
  const [plans, setPlans] = useState<ConfigurationPlan[]>();
  const [selectedId, setSelectedId] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const saving = mode === 'save';
  const selected = plans?.find(plan => String(plan.id) === selectedId);

  useEffect(() => {
    if (mode !== 'import') return;
    const controller = new AbortController();
    api<ConfigurationPlan[]>('/configuration-plans', {signal: controller.signal})
      .then(result => { if (!controller.signal.aborted) setPlans(result); })
      .catch(error => { if (!controller.signal.aborted) setFailure(errorText(error)); });
    return () => controller.abort();
  }, [mode]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || (saving ? !name.trim() : !selected)) return;
    setFailure('');
    setBusy(true);
    try {
      if (saving) {
        const plan = await api<ConfigurationPlan>('/configuration-plans', request('POST', {
          project_id: project.id, revision, name,
        }));
        onPlanSaved(plan.name);
      } else if (selected) {
        const saved = await api<Project>(
          `/projects/${project.id}/configuration-plans/${selected.id}/import`,
          request('POST', {revision, confirmed: true}),
        );
        onImported(saved);
      }
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }

  return <Modal title={saving ? '保存为方案' : '导入工艺配置方案'} onClose={onClose} busy={busy} onSubmit={submit}
    footer={<>
      <button type="button" className="button secondary" disabled={busy} onClick={onClose}>取消</button>
      <button type="submit" className="button primary" disabled={busy || (saving ? !name.trim() : !selected)}>
        {saving ? '保存方案' : '确认导入'}
      </button>
    </>}>
    <div className="stack">
      {saving ? <>
        <label>方案名称<input autoFocus required maxLength={160} value={name} disabled={busy}
          onChange={event => setName(event.target.value)}/></label>
        <p className="muted small"><span translate="no">{project.name}</span> · V{revision} · {project.assignments.length} 条工序</p>
      </> : plans?.length === 0 ? <Empty>还没有可导入的工艺配置方案。</Empty> : plans ? <>
        <label>选择工艺配置方案<select value={selectedId} disabled={busy} required
          onChange={event => { setSelectedId(event.target.value); setFailure(''); }}>
          <option value="">请选择方案</option>
          {plans.map(plan => <option key={plan.id} value={plan.id} translate="no">
            {plan.name} · {plan.source_project_code} V{plan.source_revision} · {dateText(plan.created_at)}
          </option>)}
        </select></label>
        {selected && <>
          <p className="muted small">{selected.operation_count} 条工序 · {selected.station_count} 个工位 · {selected.resource_count} 个资源</p>
          <Notice tone="warning">
            <div>导入将替换以下项目的工序、工位和资源配置，并保存为新版本。</div>
            <strong translate="no">{project.name}（{project.code}）</strong>
            <div>原配置可在保存记录查看。项目名称、编号和目标 CT 保持原值。</div>
          </Notice>
        </>}
      </> : !failure && <Loading/>}
      {failure && <Notice tone="error">{failure}</Notice>}
    </div>
  </Modal>;
}
