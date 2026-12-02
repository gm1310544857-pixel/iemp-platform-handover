import type { Assignment, Operation } from './types';

export type NewAssignment = { operation: Operation; station: string; resource: string };
export type AssignmentRow = Partial<Assignment> & {
  key: number; category: string; station: string; resource: string; predecessorKeys: number[] | null;
  copyFromId?: number;
};

export function operationSnapshot(operation?: Operation): Partial<AssignmentRow> {
  return {
    id: undefined, copyFromId: undefined, operation_id: operation?.id, code: operation?.code, name: operation?.name,
    seconds: operation?.seconds, operation_version: operation?.version,
  };
}

export function newAssignment(key: number, item?: NewAssignment): AssignmentRow {
  return {
    key, station: item?.station ?? '', category: item?.operation.category ?? '', resource: item?.resource ?? '',
    predecessorKeys: null, ...operationSnapshot(item?.operation),
  };
}

export function assignmentGaps(row: AssignmentRow) {
  const messages: string[] = [];
  if (!row.station) messages.push('工位待分配');
  if (!row.resource) messages.push('资源待分配');
  if (!row.operation_id) messages.push('工序待选择');
  return messages;
}

export function assignmentOrderError(rows: AssignmentRow[]) {
  const visited = new Map<number, string>();
  for (const row of rows) {
    for (const predecessor of row.predecessorKeys ?? []) {
      if (!visited.has(predecessor)) return '该操作会把前序工序移到后面，请保留原有先后顺序。';
      if (visited.get(predecessor) !== row.station) return '该工位调整会拆开有前序关系的工序。请同时移动相关工序。';
    }
    visited.set(row.key, row.station);
  }
  return '';
}

export function replaceOperationRow(rows: AssignmentRow[], key: number, patch: Partial<AssignmentRow>) {
  return rows.map(row => row.key === key ? { ...row, ...patch, predecessorKeys: null } :
    row.predecessorKeys?.includes(key) ? { ...row, predecessorKeys: row.predecessorKeys.filter(id => id !== key) } : row);
}

export function deleteAssignments(rows: AssignmentRow[], keys: ReadonlySet<number>) {
  return rows.filter(row => !keys.has(row.key)).map(row => row.predecessorKeys?.some(key => keys.has(key))
    ? { ...row, predecessorKeys: row.predecessorKeys.filter(key => !keys.has(key)) } : row);
}

export function duplicateAssignments(rows: AssignmentRow[], keys: ReadonlySet<number>, nextKey: () => number) {
  const selected = rows.filter(row => keys.has(row.key));
  const copies = new Map(selected.map(row => [row.key, nextKey()]));
  const duplicated = selected.map(row => ({ ...row, key: copies.get(row.key)!, id: undefined,
    copyFromId: row.id ?? row.copyFromId,
    predecessorKeys: row.predecessorKeys?.map(key => copies.get(key) ?? key) ?? null }));
  const last = rows.reduce((index, row, current) => keys.has(row.key) ? current : index, -1);
  return { rows: [...rows.slice(0, last + 1), ...duplicated, ...rows.slice(last + 1)], keys: duplicated.map(row => row.key) };
}

function shift(rows: AssignmentRow[], keys: ReadonlySet<number>, direction: -1 | 1) {
  const next = [...rows];
  const start = direction < 0 ? 1 : rows.length - 2;
  const step = -direction;
  for (let i = start; i >= 0 && i < next.length; i += step) {
    const neighbor = i + direction;
    if (keys.has(next[i].key) && !keys.has(next[neighbor].key)) {
      [next[i], next[neighbor]] = [next[neighbor], next[i]];
    }
  }
  return next;
}

export function shiftAssignments(rows: AssignmentRow[], keys: ReadonlySet<number>, direction: -1 | 1, grouped: boolean) {
  if (!grouped) return shift(rows, keys, direction);
  const byStation = new Map<string, AssignmentRow[]>();
  for (const row of rows) {
    const group = byStation.get(row.station) ?? [];
    group.push(row);
    byStation.set(row.station, group);
  }
  const shifted = new Map([...byStation].map(([station, items]) => [station, shift(items, keys, direction).values()]));
  return rows.map(row => shifted.get(row.station)!.next().value!);
}

export function placeAssignment(rows: AssignmentRow[], key: number, beforeKey: number | null, station?: string) {
  const moving = rows.find(row => row.key === key);
  if (!moving || beforeKey === key) return rows;
  const remaining = rows.filter(row => row.key !== key);
  const destination = station ?? moving.station;
  let index = remaining.length;
  if (beforeKey !== null) {
    const anchor = remaining.findIndex(row => row.key === beforeKey);
    if (anchor === -1) return rows;
    index = anchor;
  } else if (station !== undefined) {
    const last = remaining.reduce((index, row, current) => row.station === destination ? current : index, -1);
    if (last >= 0) index = last + 1;
  }
  return [...remaining.slice(0, index), destination === moving.station ? moving : { ...moving, station: destination },
    ...remaining.slice(index)];
}

function clipboardCell(value: string | number) {
  const text = String(value);
  return /["\t\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

export function assignmentsAsClipboard(rows: AssignmentRow[], selected: ReadonlySet<number>) {
  return [
    ['工序类别', '工序编号', '工位编号', '执行资源编号', '工序顺序'],
    ...rows.flatMap((row, index) => selected.has(row.key)
      ? [[row.category, row.code ?? '', row.station, row.resource, index + 1]] : []),
  ].map(row => row.map(clipboardCell).join('\t')).join('\n');
}

