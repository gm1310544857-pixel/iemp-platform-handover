import type { Operation, Resource } from './types';

export const pasteFields = [
  { key: 'code', label: '工序编号', required: true, headers: ['工序编号', '工序代码', '工序编码', 'operation code', 'code'] },
  { key: 'category', label: '类别', required: false, headers: ['类别', '类别编号', '类别名称', '分类', '工序类别', 'category'] },
  { key: 'station', label: '工位', required: true, headers: ['工位', '工位编号', '工位代码', 'station', 'station code'] },
  { key: 'resource', label: '资源', required: true, headers: ['资源', '资源编号', '资源代码', '执行资源', '执行资源编号', '执行资源代码', '分配资源', 'resource', 'resource code'] },
  { key: 'order', label: '顺序', required: false, headers: ['顺序', '序号', '工序顺序', 'order', 'sequence'] },
] as const;

type PasteField = typeof pasteFields[number]['key'];
export type PasteMapping = Record<PasteField, number | null>;

type SourceRow = { line: number; cells: string[] };

export function parseAssignmentPaste(text: string) {
  const rows: SourceRow[] = [];
  let line = 1;
  let rowLine = line;
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let afterQuote = false;
  const source = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

  function finishCell() {
    cells.push(cell);
    cell = '';
    afterQuote = false;
  }

  function finishRow() {
    finishCell();
    if (cells.some(value => value.trim())) rows.push({ line: rowLine, cells });
    cells = [];
  }

  for (let index = 0; index < source.length; index++) {
    const character = source[index];
    if (quoted) {
      if (character === '"' && source[index + 1] === '"') {
        cell += '"';
        index++;
      } else if (character === '"') {
        quoted = false;
        afterQuote = true;
      } else {
        cell += character;
        if (character === '\n') line++;
      }
    } else if (character === '\t') {
      finishCell();
    } else if (character === '\n') {
      finishRow();
      rowLine = ++line;
    } else if (afterQuote) {
      return { rows, error: `第 ${line} 行的带引号单元格后应为制表符或换行。` };
    } else if (character === '"' && !cell) {
      quoted = true;
    } else {
      cell += character;
    }
  }

  if (quoted) return { rows, error: `从第 ${rowLine} 行开始的单元格引号未闭合。` };
  finishRow();
  return { rows, error: '' };
}

export function pasteColumnCount(rows: SourceRow[]) {
  return rows.reduce((count, row) => Math.max(count, row.cells.length), 0);
}

const headerText = (value: string) => value.trim().toLowerCase().replace(/[\s_-]+/g, '');

function headerColumns(cells: string[], field: typeof pasteFields[number]) {
  const aliases = field.headers.map(headerText);
  return cells.flatMap((cell, index) => aliases.includes(headerText(cell)) ? [index] : []);
}

export function hasPasteHeader(row?: SourceRow) {
  if (!row) return false;
  const matched = pasteFields.filter(field => headerColumns(row.cells, field).length);
  return matched.length >= 2 || matched.some(field => field.key === 'code');
}

export function guessPasteMapping(rows: SourceRow[], hasHeader: boolean): PasteMapping {
  if (hasHeader) {
    return Object.fromEntries(pasteFields.map(field => {
      const columns = headerColumns(rows[0]?.cells ?? [], field);
      return [field.key, columns.length === 1 ? columns[0] : null];
    })) as PasteMapping;
  }
  const count = pasteColumnCount(rows);
  return { code: count > 0 ? 0 : null, category: null, station: count > 1 ? 1 : null, resource: count > 2 ? 2 : null, order: null };
}

type PreviewRow = {
  line: number;
  code: string;
  category: string;
  station: string;
  resource: string;
  orderText: string;
  order: number;
  operation?: Operation;
  errors: string[];
};

export function previewAssignmentPaste(
  source: SourceRow[], mapping: PasteMapping, choices: Operation[], stations: string[], resources: Resource[],
): { rows: PreviewRow[]; mappingError: string } {
  const missing = pasteFields.filter(field => field.required && mapping[field.key] == null);
  if (missing.length) return { rows: [], mappingError: `请选择${missing.map(field => field.label).join('、')}所在列。` };
  const mapped = Object.values(mapping).filter(column => column != null);
  if (new Set(mapped).size !== mapped.length) return { rows: [], mappingError: '每个字段请选择不同的 Excel 列。' };

  const operations = new Map(choices.filter(op => op.active && op.category_active).map(op => [op.code, op]));
  const stationCodes = new Set(stations);
  const resourceCodes = new Set(resources.map(resource => resource.code));
  const rows = source.map(({ line, cells }): PreviewRow => {
    const read = (field: PasteField) => (cells[mapping[field] ?? -1] ?? '').trim();
    const code = read('code');
    const category = read('category');
    const station = read('station');
    const resource = read('resource');
    const orderText = read('order');
    const order = orderText ? Number(orderText) : Infinity;
    const operation = operations.get(code);
    const errors: string[] = [];
    if (!code) errors.push('工序编号为空');
    else if (!operation) errors.push('工序不存在或已停用');
    if (operation && category && category !== operation.category && category !== operation.category_name) {
      errors.push(`类别应为 ${operation.category}`);
    }
    if (!station) errors.push('工位为空');
    else if (!stationCodes.has(station)) errors.push('工位在当前项目中不存在');
    if (!resource) errors.push('资源为空');
    else if (!resourceCodes.has(resource)) errors.push('资源在当前项目中不存在');
    if (orderText && (!/^\+?\d+(?:\.0+)?$/.test(orderText) || !Number.isSafeInteger(order) || order <= 0)) {
      errors.push('顺序必须为正整数');
    }
    return { line, code, category, station, resource, orderText, order, operation, errors };
  });

  if (rows.every(row => row.errors.length === 0)) {
    rows.sort((left, right) => left.order - right.order || left.line - right.line);
  }
  return { rows, mappingError: '' };
}
