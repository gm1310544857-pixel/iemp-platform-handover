import { useEffect, useState } from 'react';
import { api, request } from './api';
import type { RouteDraft } from './ProcessRoute';
import { resourceNames, type Project } from './types';
import { decimal, errorText, Loading, Notice, PageHeading, PanelTitle } from './ui';

type Placement = { station: string; resource: string };

export function RouteDraftAllocation({ project, draftId, writable, onDirty, onBack }: {
  project: Project; draftId: string; writable: boolean; onDirty: (dirty: boolean) => void; onBack: (id: string) => void;
}) {
  const url = `/projects/${project.id}/route/drafts/${draftId}`;
  const [draft, setDraft] = useState<RouteDraft>();
  const [placements, setPlacements] = useState<Record<string, Placement>>({});
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api<RouteDraft>(url, {signal: controller.signal}).then(value => {
      if (controller.signal.aborted) return;
      setDraft(value);
      setPlacements(Object.fromEntries(value.preview.assignments.map(row => [row.route_key,
        {station: row.station ?? '', resource: row.resource ?? ''}])));
    }).catch(error => { if (!controller.signal.aborted) setFailure(errorText(error)); });
    return () => controller.abort();
  }, [url]);
  const rows = draft?.preview.assignments.filter(row => row.route_key in draft.definition.additions) ?? [];
  const current = draft?.source_revision === project.revision && !draft?.applied_revision;
  const editable = writable && !project.archived && current;
  const complete = rows.length > 0 && rows.every(row => placements[row.route_key]?.station && placements[row.route_key]?.resource);
  function change(key: string, field: keyof Placement, value: string) {
    setPlacements(previous => ({...previous, [key]: {...previous[key], [field]: value}}));
    setFailure('');
    onDirty(true);
  }
  async function save() {
    if (!complete || !editable || busy) return;
    setBusy(true);
    setFailure('');
    try {
      const next = await api<RouteDraft>(url + '/assignments', request('POST', {
        revision: project.revision, assignments: Object.fromEntries(rows.map(row => [row.route_key, placements[row.route_key]])),
      }));
      onDirty(false);
      onBack(next.id);
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }
  return <div className="stack">
    <PageHeading title="工艺配置" actions={<>
      <button type="button" className="button secondary" onClick={() => onBack(draftId)}>返回路线草稿</button>
      {editable && <button type="button" className="button primary" disabled={!complete || busy}
        onClick={() => void save()}>保存分配并返回试算</button>}
    </>}/>
    {failure && <Notice tone="error">{failure}</Notice>}
    {!draft && !failure && <Loading/>}
    {draft && !current && <Notice tone="warning">路线草稿已应用或项目版本已有更新。请返回工艺路线配置，按当前版本重新保存草稿。</Notice>}
    {draft?.preview.placement_issues?.map(issue => <Notice tone="warning" key={issue}>{issue}</Notice>)}
    {draft && <section className="panel">
      <PanelTitle title="路线草稿工序分配"/>
      {rows.length ? <div className="table-scroll"><table><thead><tr><th>工序</th><th>标准工时（秒）</th><th>工位</th><th>执行资源</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.route_key}>
          <td>{row.code}</td><td>{decimal(row.seconds)}</td>
          <td><select aria-label={row.code + ' 工位'} disabled={!editable || busy} value={placements[row.route_key]?.station ?? ''}
            onChange={event => change(row.route_key, 'station', event.target.value)}>
            <option value="">请选择</option>{project.stations.map(code => <option key={code}>{code}</option>)}
          </select></td>
          <td><select aria-label={row.code + ' 执行资源'} disabled={!editable || busy} value={placements[row.route_key]?.resource ?? ''}
            onChange={event => change(row.route_key, 'resource', event.target.value)}>
            <option value="">请选择</option>{project.resources.map(item => <option value={item.code} key={item.code}>
              {item.code} · {resourceNames[item.resource_type]}</option>)}
          </select></td>
        </tr>)}</tbody></table></div> : <div className="panel-foot">该草稿没有新增工序。</div>}
    </section>}
  </div>;
}
