import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { NewAssignment } from './assignmentDraft';
import {
  guessPasteMapping, hasPasteHeader, parseAssignmentPaste, pasteColumnCount, pasteFields, previewAssignmentPaste,
  type PasteMapping,
} from './assignmentPaste';
import type { Operation, Resource } from './types';
import { decimal, Empty, Modal, Notice } from './ui';

type Props = {
  choices: Operation[];
  stations: string[];
  resources: Resource[];
  initialText?: string;
  onAdd: (rows: NewAssignment[]) => void;
  onClose: () => void;
};

export function AssignmentPasteDialog({ choices, stations, resources, initialText = '', onAdd, onClose }: Props) {
  const [input, setInput] = useState(initialText);
  const [headerOverride, setHeaderOverride] = useState<boolean>();
  const [columnOverrides, setColumnOverrides] = useState<Partial<PasteMapping>>({});
  const helpId = useId();
  const textArea = useRef<HTMLTextAreaElement>(null);
  const parsed = useMemo(() => parseAssignmentPaste(input), [input]);
  const hasHeader = headerOverride ?? hasPasteHeader(parsed.rows[0]);
  const { mapping, columns, preview } = useMemo(() => {
    const mapping = { ...guessPasteMapping(parsed.rows, hasHeader), ...columnOverrides };
    const columns = Array.from({ length: pasteColumnCount(parsed.rows) }, (_, index) => {
      const firstValue = parsed.rows[0]?.cells[index]?.trim().replace(/\s+/g, ' ');
      const description = firstValue && firstValue.length > 24 ? firstValue.slice(0, 24) + '…' : firstValue;
      return `第 ${index + 1} 列${description ? ' · ' + description : ''}`;
    });
    for (const field of pasteFields) {
      const column = mapping[field.key];
      if (column != null && column >= columns.length) mapping[field.key] = null;
    }
    const source = hasHeader ? parsed.rows.slice(1) : parsed.rows;
    const preview = previewAssignmentPaste(source, mapping, choices, stations, resources);
    return { mapping, columns, preview };
  }, [parsed, hasHeader, columnOverrides, choices, stations, resources]);
  const invalidCount = preview.rows.filter(row => row.errors.length).length;
  const canAdd = Boolean(preview.rows.length && !parsed.error && !preview.mappingError && !invalidCount);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => textArea.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, []);

  return <Modal title="从 Excel 粘贴工序" wide onClose={onClose}
    onSubmit={event => {
      event.preventDefault();
      if (canAdd) onAdd(preview.rows.map(row => ({ operation: row.operation!, station: row.station, resource: row.resource })));
    }}
    footer={<>
      <button type="button" className="button secondary" onClick={onClose}>取消</button>
      <button type="submit" className="button primary" disabled={!canAdd}>确认加入配置</button>
    </>}>
    <div className="stack">
      <div className="grid gap-2">
        <label className="strong" htmlFor={`${helpId}-text`}>Excel 粘贴内容</label>
        <p id={helpId} className="small muted">从 Excel 复制工序编号、工位和资源。可附上类别和顺序，工时从工时库读取。</p>
        <textarea ref={textArea} id={`${helpId}-text`} aria-describedby={helpId} rows={4}
          className="w-full font-mono text-xs" spellCheck={false} wrap="off"
          placeholder="在这里粘贴 Excel 单元格" value={input}
          onChange={event => {
            setInput(event.target.value);
            if (!event.target.value.trim()) {
              setHeaderOverride(undefined);
              setColumnOverrides({});
            }
          }}/>
      </div>
      {parsed.error && <Notice tone="error">{parsed.error}</Notice>}
      {columns.length > 0 ? <>
        <fieldset>
          <legend className="strong mb-2">列映射</legend>
          <label className="inline-flex items-center gap-2 small mb-2">
            <input type="checkbox" checked={hasHeader} onChange={event => {
              setHeaderOverride(event.target.checked);
              setColumnOverrides({});
            }}/>
            首行是表头
          </label>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {pasteFields.map(field => <label key={field.key} className="grid min-w-0 gap-1 small">
              <span>{field.label}{!field.required && <span className="muted">（可选）</span>}</span>
              <select aria-label={`${field.label}列`} className="w-full" value={mapping[field.key] ?? ''}
                onChange={event => {
                  const value = event.target.value;
                  setColumnOverrides(previous => ({ ...previous, [field.key]: value === '' ? null : Number(value) }));
                }}>
                <option value="">{field.required ? '选择列' : '不导入'}</option>
                {columns.map((column, index) => <option key={index} value={index}>{column}</option>)}
              </select>
            </label>)}
          </div>
        </fieldset>
        {preview.mappingError ? <Notice tone="warning">{preview.mappingError}</Notice> : preview.rows.length > 0 ? <>
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="mb-0">匹配预览</h3>
              <div role="status" className="small muted">
                {preview.rows.length - invalidCount} 行可加入{invalidCount ? `，${invalidCount} 行需修正` : ''}
              </div>
            </div>
            {invalidCount > 0 && <div className="mb-2"><Notice tone="error">请修正标记的问题后再加入配置。</Notice></div>}
            <div className="table-scroll max-h-72 rounded-lg border border-[var(--line)]" tabIndex={0} role="region" aria-label="工序匹配预览">
              <table className="min-w-[680px]">
                <thead><tr>
                  <th scope="col">源行</th><th scope="col">顺序</th><th scope="col">工序编号</th><th scope="col">类别</th>
                  <th scope="col">工位</th><th scope="col">资源</th><th scope="col" className="numeric">工时（秒）</th><th scope="col">校验状态</th>
                </tr></thead>
                <tbody>{preview.rows.map(row => <tr key={row.line}>
                  <td className="muted">{row.line}</td>
                  <td>{row.orderText || '—'}</td>
                  <td className="max-w-44 wrap-anywhere">
                    <strong>{row.code || '—'}</strong>
                    {row.operation && <div className="small muted">{row.operation.name}</div>}
                  </td>
                  <td>{row.category || row.operation?.category || '—'}</td>
                  <td>{row.station || '—'}</td>
                  <td>{row.resource || '—'}</td>
                  <td className="numeric">{decimal(row.operation?.seconds ?? null)}</td>
                  <td>{row.errors.length > 0
                    ? <ul className="row-issue">{row.errors.map(error => <li key={error}>{error}</li>)}</ul>
                    : <span className="text-green">已匹配</span>}</td>
                </tr>)}</tbody>
              </table>
            </div>
          </div>
          {mapping.order != null && <p className="small muted">本次粘贴按顺序值从小到大追加到配置末尾。顺序值相同或留空的行分别保留原有先后，留空的行排在最后。</p>}
        </> : <Empty>请粘贴至少一行工序数据。</Empty>}
      </> : !parsed.error && <Empty>粘贴内容后可映射列并预览工序。</Empty>}
    </div>
  </Modal>;
}
