import { confirmAction } from './i18n/Language';
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Copy, GripVertical, Search, Trash2, Undo2 } from 'lucide-react';
import {
  assignmentGaps, assignmentOrderError, assignmentsAsClipboard, deleteAssignments, duplicateAssignments,
  operationSnapshot, placeAssignment, replaceOperationRow, shiftAssignments, type AssignmentRow,
} from './assignmentDraft';
import { resourceNames, type Category, type Operation, type Resource, type Result } from './types';
import { decimal, Empty, Notice } from './ui';

interface Props {
  rows: AssignmentRow[];
  stations: string[];
  resources: Resource[];
  categories: Category[];
  choices: Operation[] | undefined;
  operationNames: ReadonlyMap<number, string>;
  result: Result | null;
  pending: boolean;
  revision: number;
  editable: boolean;
  busy: boolean;
  reveal: number;
  nextKey: () => number;
  onChange: (rows: AssignmentRow[]) => void;
  onPaste: (text: string) => void;
  onUndo: () => void;
  canUndo: boolean;
}

function isInput(target: EventTarget | null) {
  return target instanceof Element && Boolean(
    target.closest('input:not([type=checkbox]), select, textarea, [contenteditable]:not([contenteditable=false]), [role=textbox]')
  );
}

const stationValue = (station: string) => station ? 'station:' + station : 'unassigned';

export function AssignmentEditor({ rows, stations, resources, categories, choices, operationNames, result, pending,
  revision, editable, busy, reveal, nextKey, onChange, onPaste, onUndo, canUndo }: Props) {
  const [grouped, setGrouped] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [query, setQuery] = useState('');
  const [stationFilter, setStationFilter] = useState('');
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [stationTarget, setStationTarget] = useState('');
  const [resourceTarget, setResourceTarget] = useState('');
  const [failure, setFailure] = useState('');
  const [feedback, setFeedback] = useState('');
  const [dragged, setDragged] = useState<number | null>(null);
  const editor = useRef<HTMLDivElement>(null);
  const enabled = editable && !busy;
  const positions = useMemo(() => new Map(rows.map((row, index) => [row.key, index + 1])), [rows]);
  const options = useMemo(() => {
    const map = new Map<string, Operation[]>();
    for (const operation of choices ?? []) {
      const group = map.get(operation.category) ?? [];
      group.push(operation);
      map.set(operation.category, group);
    }
    return map;
  }, [choices]);
  const activeCategories = categories.filter(item => item.active);
  const resourceKinds = new Map(resources.map(resource => [resource.code, resource.resource_type]));
  const stationResults = new Map(result?.stations.map(station => [station.code, station.ct]));
  const activeSelection = new Set([...selected].filter(key => positions.has(key)));
  const search = query.trim().toLowerCase();
  const operationName = (row: AssignmentRow) => row.operation_id == null ? undefined : operationNames.get(row.operation_id) ?? row.name;
  const filtered = rows.filter(row =>
    (!stationFilter || stationFilter === stationValue(row.station)) &&
    (!search || [row.code, operationName(row), row.name, row.category].some(value => value?.toLowerCase().includes(search)))
  );
  const checkedCount = filtered.filter(row => activeSelection.has(row.key)).length;
  const allChecked = filtered.length > 0 && checkedCount === filtered.length;
  const groupStations = rows.some(row => !row.station) ? [...stations, ''] : stations;

  useEffect(() => { setSelected(new Set()); setFailure(''); setFeedback(''); }, [revision]);

  useEffect(() => {
    if (!reveal) return;
    setQuery('');
    setStationFilter('');
    setCollapsed(new Set());
    const frame = window.requestAnimationFrame(() => {
      const row = editor.current?.querySelector<HTMLElement>('[data-assignment-key="' + reveal + '"]');
      row?.scrollIntoView({ block: 'nearest' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [reveal]);

  function apply(next: AssignmentRow[]) {
    const error = assignmentOrderError(next);
    if (error) {
      setFailure(error);
      return false;
    }
    if (next.length === rows.length && next.every((row, index) => row === rows[index])) return false;
    setFailure('');
    setFeedback('');
    onChange(next);
    return true;
  }

  function select(keys: number[], checked: boolean) {
    setSelected(current => {
      const next = new Set([...current].filter(key => positions.has(key)));
      for (const key of keys) {
        if (checked) next.add(key);
        else next.delete(key);
      }
      return next;
    });
  }

  function changeAllocation(keys: ReadonlySet<number>, field: 'station' | 'resource', value: string) {
    if (value && (field === 'station' ? !stations.includes(value) : !resourceKinds.has(value))) {
      setFailure(field === 'station' ? '所选工位已不存在，请重新选择。' : '所选资源已不存在，请重新选择。');
      return;
    }
    apply(rows.map(row => keys.has(row.key) && row[field] !== value ? { ...row, [field]: value } : row));
  }

  function duplicate(keys: ReadonlySet<number>, selectCopies = false) {
    const copies = duplicateAssignments(rows, keys, nextKey);
    if (apply(copies.rows) && selectCopies) setSelected(new Set(copies.keys));
  }

  function remove(keys: ReadonlySet<number>) {
    const referenced = rows.some(row => !keys.has(row.key) && row.predecessorKeys?.some(key => keys.has(key)));
    const warning = referenced ? ' 其他工序对这些工序的前序引用也将移除。' : '';
    if (confirmAction('确认删除 ' + keys.size + ' 条工序配置？' + warning) &&
      apply(deleteAssignments(rows, keys))) select([...keys], false);
  }

  function acceptDrop(event: DragEvent, before: number | null, station?: string) {
    if (!enabled || dragged === null) return;
    event.preventDefault();
    event.stopPropagation();
    setDragged(null);
    apply(placeAssignment(rows, dragged, before, station));
  }

  function handleKey(event: KeyboardEvent) {
    if (!enabled || isInput(event.target) || event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (event.key === 'Delete' && !event.ctrlKey && !event.metaKey && !event.altKey && activeSelection.size) {
      event.preventDefault();
      remove(activeSelection);
    }
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey &&
      event.key.toLowerCase() === 'z' && canUndo) {
      event.preventDefault();
      setFailure('');
      setFeedback('');
      onUndo();
    }
  }

  function handleCopy(event: ClipboardEvent) {
    if (!enabled || isInput(event.target) || !activeSelection.size || window.getSelection()?.toString()) return;
    event.clipboardData.setData('text/plain', assignmentsAsClipboard(rows, activeSelection));
    event.preventDefault();
    setFeedback('已复制 ' + activeSelection.size + ' 条工序配置');
  }

  function handlePaste(event: ClipboardEvent) {
    if (!enabled || !choices || isInput(event.target)) return;
    const text = event.clipboardData.getData('text/plain');
    if (!text.trim() || !/[\t\r\n]/.test(text.trim())) return;
    event.preventDefault();
    onPaste(text);
  }

  function renderTable(visible: AssignmentRow[], station?: string) {
    const groupChecked = visible.length > 0 && visible.every(row => activeSelection.has(row.key));
    return <div className="table-scroll config-table"><table>
      <thead><tr>
        {editable && <th className="catalog-check"><input type="checkbox" checked={groupChecked}
          ref={input => { if (input) input.indeterminate = !groupChecked && visible.some(row => activeSelection.has(row.key)); }}
          disabled={!enabled || !visible.length}
          aria-label={station === undefined ? '全选当前筛选结果' : '全选 ' + (station || '待分配工位')}
          onChange={event => select(visible.map(row => row.key), event.target.checked)}/></th>}
        <th>序号</th><th className="config-station">工位</th><th className="config-category">类别</th>
        <th className="config-code">工序编号</th><th>原始工序名称</th><th className="numeric">工时（秒）</th>
        <th className="config-resource">分配资源</th><th>校验状态</th>{editable && <th>操作</th>}
      </tr></thead>
      <tbody>{visible.map((row, visibleIndex) => {
        const sequence = positions.get(row.key)!;
        const messages = result?.errors[sequence];
        const warnings = result?.warnings?.[sequence];
        const gaps = assignmentGaps(row);
        const categoryOptions = row.category && !activeCategories.some(item => item.code === row.category)
          ? [...activeCategories, { code: row.category, name: row.category }] : activeCategories;
        const operations = options.get(row.category) ?? [];
        const historic = row.operation_id && !operations.some(op => op.id === row.operation_id);
        const keySet = new Set([row.key]);
        return <tr key={row.key} data-assignment-key={row.key} className={activeSelection.has(row.key) ? 'selected-operation' : undefined}
          onDragOver={event => { if (enabled && dragged !== null && dragged !== row.key) event.preventDefault(); }}
          onDrop={event => {
            if (dragged === row.key) {
              event.stopPropagation();
              setDragged(null);
              return;
            }
            const bounds = event.currentTarget.getBoundingClientRect();
            const below = event.clientY > bounds.top + bounds.height / 2;
            acceptDrop(event, below ? visible[visibleIndex + 1]?.key ?? null : row.key, station);
          }}>
          {editable && <td className="catalog-check"><input type="checkbox" aria-label={'选择工序 ' + sequence}
            checked={activeSelection.has(row.key)} disabled={!enabled} onChange={event => select([row.key], event.target.checked)}/></td>}
          <td className="muted">{sequence}</td>
          <td>{editable ? <select aria-label="工位" disabled={!enabled} value={row.station}
            onChange={event => changeAllocation(keySet, 'station', event.target.value)}>
            <option value="">待分配</option>{stations.map(code => <option key={code}>{code}</option>)}
          </select> : row.station}</td>
          <td>{editable ? <select aria-label="类别" disabled={!enabled} value={row.category}
            onChange={event => apply(replaceOperationRow(rows, row.key, { category: event.target.value, ...operationSnapshot() }))}>
            <option value="">请选择</option>{categoryOptions.map(item => <option key={item.code} value={item.code} translate="no">{item.name}</option>)}
          </select> : row.category}</td>
          <td>{editable ? <select aria-label="工序编号" title={row.code} disabled={!row.category || !choices || !enabled}
            value={row.operation_id || ''} onChange={event => {
              const operation = operations.find(item => item.id === Number(event.target.value));
              apply(replaceOperationRow(rows, row.key, operationSnapshot(operation)));
            }}>
            <option value="">请选择</option>{historic ? <option value={row.operation_id}>{row.code}（快照）</option> : null}
            {operations.map(op => <option key={op.id} value={op.id} translate="no">{op.id === row.operation_id && row.code ? row.code : op.code}</option>)}
          </select> : row.code}</td>
          <td className="op-name" translate="no">{operationName(row) || '—'}</td>
          <td className="numeric strong">{decimal(row.seconds ?? null)}
            {row.operation_version != null && <div className="muted tiny">V{row.operation_version}</div>}</td>
          <td>{editable ? <select aria-label="分配资源" disabled={!enabled} value={row.resource}
            onChange={event => changeAllocation(keySet, 'resource', event.target.value)}>
            <option value="">待分配</option>
            {resources.map(item => <option value={item.code} key={item.code}>{item.code} · {resourceNames[item.resource_type]}</option>)}
          </select> : row.resource}</td>
          <td className="validation-cell">{gaps.length ? <div className="assignment-gaps">
            {gaps.map(message => <span className="pill warning" key={message}>{message}</span>)}
          </div> : messages?.length ? <span className="row-issue" title={messages.join('；')}>{messages.join('；')}</span> :
            warnings?.length ? <span className="row-warn" title={warnings.join('；')}>{warnings.join('；')}</span> :
              <span className="muted">{pending ? '—' : '正常'}</span>}</td>
          {editable && <td><div className="row-actions">
            <button type="button" className="icon-button assignment-drag" aria-label="拖动工序"
              title="拖动调整顺序，分组视图可拖到其他工位" draggable={enabled} disabled={!enabled}
              onDragStart={event => {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', String(row.key));
                setDragged(row.key);
              }} onDragEnd={() => setDragged(null)}><GripVertical size={15}/></button>
            <button className="icon-button" aria-label="复制工序行" title="复制" disabled={!enabled} onClick={() => duplicate(keySet)}><Copy size={14}/></button>
            <button className="icon-button" aria-label="上移工序" title="上移" disabled={!enabled}
              onClick={() => apply(shiftAssignments(rows, keySet, -1, grouped))}><ArrowUp size={14}/></button>
            <button className="icon-button" aria-label="下移工序" title="下移" disabled={!enabled}
              onClick={() => apply(shiftAssignments(rows, keySet, 1, grouped))}><ArrowDown size={14}/></button>
            <button className="icon-button danger" aria-label="删除工序行" title="删除" disabled={!enabled}
              onClick={() => remove(keySet)}><Trash2 size={14}/></button>
          </div></td>}
        </tr>;
      })}</tbody>
    </table>{!visible.length && <Empty>{rows.length ? '没有符合筛选条件的工序。' : '暂无工序。'}</Empty>}</div>;
  }

  function renderGroup(station: string) {
    const items = rows.filter(row => row.station === station);
    const visible = filtered.filter(row => row.station === station);
    if ((stationFilter || search) && !visible.length) return null;
    const label = station || '待分配工位';
    const isCollapsed = collapsed.has(station);
    const used = [...new Set(items.map(row => row.resource).filter(Boolean))];
    const people = used.filter(code => resourceKinds.get(code) === 'OPERATOR');
    const machines = used.filter(code => resourceKinds.get(code) === 'MACHINE');
    const ct = stationResults.get(station) ?? null;
    return <section className="station-group" aria-label={'工位 ' + label} key={stationValue(station)}>
      <div className={'station-group-header' + (dragged !== null ? ' station-drop-ready' : '')}
        onDragOver={event => { if (enabled && dragged !== null) event.preventDefault(); }}
        onDrop={event => acceptDrop(event, null, station)}>
        <button className="text-button station-group-toggle" aria-expanded={!isCollapsed}
          aria-label={(isCollapsed ? '展开 ' : '折叠 ') + label} onClick={() => setCollapsed(current => {
            const next = new Set(current);
            if (next.has(station)) next.delete(station);
            else next.add(station);
            return next;
          })}>{isCollapsed ? <ChevronRight size={16}/> : <ChevronDown size={16}/>}<strong>{label}</strong></button>
        <span>{items.length} 条工序</span>
        <span>人工 {people.join('、') || '—'}</span>
        <span>机器 {machines.join('、') || '—'}</span>
        <span className="station-group-ct">工位 CT <strong>{ct === null ? '—' : decimal(ct) + ' 秒'}</strong></span>
      </div>
      {!isCollapsed && renderTable(visible, station)}
    </section>;
  }

  return <div className="assignment-editor" ref={editor} role="region" aria-label="工序编辑区" tabIndex={editable ? 0 : undefined}
    onKeyDown={handleKey} onCopy={handleCopy} onPaste={handlePaste}>
    <div className="toolbar">
      <div className="assignment-views">
        <button className={'button ' + (grouped ? 'secondary' : 'primary')} aria-pressed={!grouped}
          onClick={() => setGrouped(false)}>表格视图</button>
        <button className={'button ' + (grouped ? 'primary' : 'secondary')} aria-pressed={grouped}
          onClick={() => setGrouped(true)}>按工位分组</button>
      </div>
      <div className="search-field"><Search size={16}/><input aria-label="搜索配置工序" placeholder="搜索编号或名称"
        value={query} onChange={event => setQuery(event.target.value)}/></div>
      <select aria-label="筛选工位" value={stationFilter} onChange={event => setStationFilter(event.target.value)}>
        <option value="">全部工位</option><option value="unassigned">待分配工位</option>
        {stations.map(code => <option key={code} value={stationValue(code)}>{code}</option>)}
      </select>
      {editable && grouped && <label className="check">
        <input type="checkbox" aria-label="全选当前筛选结果" checked={allChecked} disabled={!enabled || !filtered.length}
          ref={input => { if (input) input.indeterminate = checkedCount > 0 && !allChecked; }}
          onChange={event => select(filtered.map(row => row.key), event.target.checked)}/>全选当前筛选结果
      </label>}
      {editable && <button className="button secondary" disabled={!enabled || !canUndo} onClick={() => {
        setFailure(''); setFeedback(''); onUndo();
      }}><Undo2 size={15}/> 撤销</button>}
    </div>
    {editable && activeSelection.size > 0 && <div className="catalog-selection assignment-selection">
      <strong role="status">已选 {activeSelection.size} 条</strong>
      <div className="actions">
        <select aria-label="批量工位" disabled={!enabled} value={stationTarget} onChange={event => setStationTarget(event.target.value)}>
          <option value="">选择工位</option>{stations.map(code => <option key={code}>{code}</option>)}
        </select>
        <button className="button secondary" disabled={!enabled || !stationTarget}
          onClick={() => changeAllocation(activeSelection, 'station', stationTarget)}>应用工位</button>
        <select aria-label="批量资源" disabled={!enabled} value={resourceTarget} onChange={event => setResourceTarget(event.target.value)}>
          <option value="">选择资源</option>{resources.map(item => <option key={item.code} value={item.code}>{item.code} · {resourceNames[item.resource_type]}</option>)}
        </select>
        <button className="button secondary" disabled={!enabled || !resourceTarget}
          onClick={() => changeAllocation(activeSelection, 'resource', resourceTarget)}>应用资源</button>
        <button className="button secondary" disabled={!enabled} onClick={() => duplicate(activeSelection, true)}>批量复制</button>
        <button className="button secondary" disabled={!enabled} onClick={() => apply(shiftAssignments(rows, activeSelection, -1, grouped))}>批量上移</button>
        <button className="button secondary" disabled={!enabled} onClick={() => apply(shiftAssignments(rows, activeSelection, 1, grouped))}>批量下移</button>
        <button className="button secondary" disabled={!enabled} onClick={() => remove(activeSelection)}>批量删除</button>
        <button className="text-button" onClick={() => setSelected(new Set())}>清空选择</button>
      </div>
    </div>}
    {failure && <Notice tone="error">{failure}</Notice>}
    {feedback && <div className="panel-foot" role="status">{feedback}</div>}
    {grouped ? <div className="assignment-groups">
      {groupStations.map(renderGroup)}
      {!filtered.length && (search || stationFilter || !groupStations.length) && <Empty>没有符合筛选条件的工序。</Empty>}
    </div> : renderTable(filtered)}
  </div>;
}

