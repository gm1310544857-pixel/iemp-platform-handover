import { useEffect, useState } from 'react';
import { api, request } from './api';
import type { CategoryTemplate, TemplateRule } from './balanceTypes';
import { stationModes } from './balanceTypes';
import { Empty, errorText, Loading, Notice, PanelTitle } from './ui';

const tags = (value: string) => [...new Set(value.split(/[,，、\n]/).map(part => part.trim()).filter(Boolean))];

export function BalanceTemplates({ endpoint, editable, onSaved }: {
  endpoint: string; editable: boolean; onSaved: () => void;
}) {
  const [templates, setTemplates] = useState<CategoryTemplate[]>();
  const [selected, setSelected] = useState<number>();
  const [refresh, setRefresh] = useState(0);
  const [failure, setFailure] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    api<CategoryTemplate[]>(endpoint + '/templates', { signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return;
      setTemplates(result);
      setFailure('');
    }).catch(error => { if (!controller.signal.aborted) setFailure(errorText(error)); });
    return () => controller.abort();
  }, [endpoint, refresh]);
  const category = templates?.find(item => item.id === selected) ?? templates?.[0];
  return <div className="stack">
    <section className="panel">
      <PanelTitle title="类别模板" subtitle="已启用的规则可由相同标准工序版本的项目继承。项目规则优先。"
        actions={category && <label className="balance-inline-label">工艺类别
          <select value={category.id} onChange={event => setSelected(Number(event.target.value))}>
            {templates?.map(item => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}
          </select></label>}/>
      {failure ? <Notice tone="error">{failure} <button className="text-button" onClick={() => setRefresh(value => value + 1)}>重试</button></Notice>
        : !templates ? <Loading/> : !category ? <Empty>保存项目工序后即可生成类别模板建议。</Empty> : null}
    </section>
    {category && <TemplateEditor key={category.id + '/' + category.revision} category={category}
      editable={editable} save={async rules => {
        await api(endpoint + '/templates/' + category.id, request('PUT', { revision: category.revision, rules }));
        setRefresh(value => value + 1);
        onSaved();
      }}/>}
  </div>;
}

function TemplateEditor({ category, editable, save }: {
  category: CategoryTemplate; editable: boolean; save: (rules: Record<number, TemplateRule>) => Promise<void>;
}) {
  const [rules, setRules] = useState(() => Object.fromEntries(category.operations.map(item => [item.id, item.rule ?? item.suggestion])));
  const [active, setActive] = useState<number>();
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const editing = category.operations.find(item => item.id === active);
  const eligible = (rule: TemplateRule) => Boolean(rule.time_kind)
    && (rule.mode !== 'SELECTED' || rule.stations.length > 0)
    && (rule.mode !== 'CAPABILITY' || rule.capabilities.length > 0);
  function patch(id: number, values: Partial<TemplateRule>) {
    setRules(previous => ({ ...previous, [id]: { ...previous[id], ...values } }));
  }
  function enableReady() {
    const ready = category.operations.filter(item => !rules[item.id].confirmed
      && item.operation_version === rules[item.id].operation_version && eligible(rules[item.id]));
    if (!ready.length) return;
    setRules(previous => {
      const next = { ...previous };
      ready.forEach(item => { next[item.id] = { ...next[item.id], confirmed: true }; });
      return next;
    });
  }
  async function submit() {
    setBusy(true);
    setFailure('');
    try { await save(rules); }
    catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }
  return <section className="panel">
    <PanelTitle title={category.code + (category.revision ? ' · 模板 V' + category.revision : ' · 初始建议')}
      subtitle="自动建议来自当前项目和标准工时库。"
      actions={editable && <><button className="button secondary" disabled={busy} onClick={enableReady}>批量启用完整规则</button>
        <button className="button primary" disabled={busy || !category.operations.length} onClick={() => void submit()}>{busy ? '保存中…' : '保存模板'}</button></>}/>
    {failure && <div className="balance-template-editor"><Notice tone="error">{failure}</Notice></div>}
    <div className="table-scroll"><table className="balance-table">
      <thead><tr><th>标准工序</th><th>直接前置</th><th>工位条件</th><th>时间类型 / 移动</th><th>状态</th><th>操作</th></tr></thead>
      <tbody>{category.operations.map(item => {
        const rule = rules[item.id];
        return <tr key={item.id}><td><strong>{item.code}</strong><div className="muted small">{item.name}</div></td>
          <td>{rule.predecessor_operation_ids.length ? rule.predecessor_operation_ids.map(id =>
            category.operations.find(parent => parent.id === id)?.code ?? id).join('、') : '—'}</td>
          <td>{stationModes[rule.mode]}{rule.capabilities.length > 0 && <div className="small muted">{rule.capabilities.join('、')}</div>}</td>
          <td>{rule.time_kind === 'OPERATOR' ? '人工' : rule.time_kind === 'MACHINE' ? '机器' : '未设置'} · {rule.allow_move ? '按条件移动' : '锁定'}</td>
          <td>{rule.operation_version !== item.operation_version ? '标准工序版本有更新' : rule.confirmed ? '已启用' : '未启用'}</td>
          <td><button className="text-button" onClick={() => setActive(item.id)}>{editable ? '编辑规则' : '查看规则'}</button></td>
        </tr>;
      })}</tbody>
    </table></div>
    {editing && <TemplateRuleFields key={editing.id} name={editing.code} version={editing.operation_version}
      rule={rules[editing.id]} operations={category.operations.filter(item => item.id !== editing.id)}
      editable={editable && !busy} update={values => patch(editing.id, values)} close={() => setActive(undefined)}/>}
  </section>;
}

function TemplateRuleFields({ name, version, rule, operations, editable, update, close }: {
  name: string; version: number; rule: TemplateRule; operations: {id: number; code: string}[];
  editable: boolean; update: (values: Partial<TemplateRule>) => void; close: () => void;
}) {
  const [stationText, setStationText] = useState(rule.stations.join('，'));
  const [capabilityText, setCapabilityText] = useState(rule.capabilities.join('，'));
  const [qualificationText, setQualificationText] = useState(rule.required_qualifications.join('，'));
  const change = update;
  return <div className="balance-template-editor stack">
    <div className="config-panel-title"><h3>{name} · 规则</h3><button className="text-button" onClick={close}>收起</button></div>
    <fieldset className="form-grid" disabled={!editable}>
      <label>时间类型<select value={rule.time_kind ?? ''} onChange={event => change({ time_kind: (event.target.value || null) as TemplateRule['time_kind'] })}>
        <option value="">选择时间类型</option><option value="OPERATOR">人工占用</option><option value="MACHINE">设备自动运行</option></select></label>
      <label>工位适用条件<select value={rule.mode} onChange={event => change({ mode: event.target.value as TemplateRule['mode'] })}>
        {Object.entries(stationModes).map(([code, label]) => <option value={code} key={code}>{label}</option>)}</select></label>
      {rule.mode === 'SELECTED' && <label>允许的工位编号<input value={stationText} placeholder="逗号分隔"
        onChange={event => { setStationText(event.target.value); change({ stations: tags(event.target.value) }); }}/></label>}
      <label>设备能力要求<input value={capabilityText} placeholder="逗号分隔"
        onChange={event => { setCapabilityText(event.target.value); change({ capabilities: tags(event.target.value) }); }}/></label>
      <label>额外人员资质类别<input value={qualificationText} placeholder="工序类别编号，逗号分隔"
        onChange={event => { setQualificationText(event.target.value); change({ required_qualifications: tags(event.target.value) }); }}/></label>
      <label>联动作业组<input maxLength={60} value={rule.group ?? ''} onChange={event => change({ group: event.target.value.trim() || null })}/></label>
      <label className="span-two">直接前置工序<select multiple size={Math.max(2, Math.min(5, operations.length))}
        value={rule.predecessor_operation_ids.map(String)} onChange={event => change({
          predecessor_operation_ids: Array.from(event.currentTarget.selectedOptions, option => Number(option.value)),
        })}>{operations.map(item => <option key={item.id} value={item.id}>{item.code}</option>)}</select></label>
      <label className="span-two">确认依据<textarea rows={2} maxLength={3000} value={rule.notes} onChange={event => change({ notes: event.target.value })}/></label>
      <label className="balance-check"><input type="checkbox" checked={rule.allow_move}
        onChange={event => change({ allow_move: event.target.checked })}/>允许按规则调整</label>
      <label className="balance-check"><input type="checkbox" checked={rule.confirmed && rule.operation_version === version}
        onChange={event => update({ operation_version: version, confirmed: event.target.checked })}/>启用此模板规则</label>
    </fieldset>
  </div>;
}
