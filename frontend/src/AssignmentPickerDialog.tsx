import { useState } from 'react';
import { Search } from 'lucide-react';
import type { NewAssignment } from './assignmentDraft';
import { resourceNames, type Category, type Operation, type Resource } from './types';
import { decimal, Empty, Modal } from './ui';

type Props = {
  choices: Operation[];
  categories: Category[];
  stations: string[];
  resources: Resource[];
  onAdd: (rows: NewAssignment[]) => void;
  onClose: () => void;
};

const maxBatchSize = 10_000;

function isValidQuantity(value: number) {
  return Number.isSafeInteger(value) && value > 0 && value <= maxBatchSize;
}

function OperationHeaders() {
  return <><th>类别</th><th>工序编号</th><th>工序名称</th><th className="numeric">最终工时（秒）</th><th>版本</th></>;
}

function OperationCells({ operation }: { operation: Operation }) {
  return <>
    <td><span className="pill neutral">{operation.category_name}</span></td>
    <td className="code">{operation.code}</td>
    <td translate="no">{operation.name}{operation.name_zh && <div className="muted small">{operation.name_zh}</div>}</td>
    <td className="numeric strong">{decimal(operation.seconds)}</td>
    <td>V{operation.version}</td>
  </>;
}

export function AssignmentPickerDialog({ choices, categories, stations, resources, onAdd, onClose }: Props) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [station, setStation] = useState('');
  const [resource, setResource] = useState('');
  const [quantities, setQuantities] = useState(() => new Map<number, string>());
  const [preview, setPreview] = useState(false);

  const available = new Map(choices.filter(op => op.active && op.category_active).map(op => [op.id, op]));
  const query = search.trim().toLowerCase();
  const filtered = [...available.values()].filter(op =>
    (!category || String(op.category_id) === category) &&
    [op.code, op.name, op.name_zh].some(value => value.toLowerCase().includes(query)),
  );
  const selected = [...quantities].flatMap(([id, quantity]) => {
    const operation = available.get(id);
    return operation ? [{ operation, quantity: Number(quantity) }] : [];
  });
  const total = selected.reduce((sum, { quantity }) => sum + (isValidQuantity(quantity) ? quantity : 0), 0);
  const invalidQuantity = selected.some(({ quantity }) => !isValidQuantity(quantity));
  const canAdd = total > 0 && total <= maxBatchSize && !invalidQuantity;
  const selectedInFilter = filtered.filter(op => quantities.has(op.id)).length;
  const allSelected = filtered.length > 0 && selectedInFilter === filtered.length;

  function toggle(ids: number[], checked: boolean) {
    setQuantities(current => {
      const next = new Map(current);
      for (const id of ids) {
        if (!checked) next.delete(id);
        else if (!next.has(id)) next.set(id, '1');
      }
      return next;
    });
  }

  function confirm() {
    if (!canAdd) return;
    onAdd(selected.flatMap(({ operation, quantity }) =>
      Array.from({ length: quantity }, () => ({ operation, station, resource })),
    ));
  }

  return <Modal title="添加工序" wide onClose={onClose} footer={preview ? <>
    <button className="button secondary" onClick={() => setPreview(false)}>返回选择</button>
    <button className="button primary" onClick={confirm} disabled={!canAdd}>确认添加</button>
  </> : <>
    <button className="button secondary" onClick={onClose}>取消</button>
    <button className="button primary" onClick={() => setPreview(true)} disabled={!canAdd}>预览添加</button>
  </>}>
    <div className="stack">
      {preview ? <>
        <p className="strong" role="status">已选 {total} 条</p>
        <div className="table-scroll capped"><table aria-label="添加工序预览">
          <thead><tr><OperationHeaders/><th>目标工位</th><th>目标资源</th><th className="numeric">数量</th></tr></thead>
          <tbody>{selected.map(({ operation, quantity }) => <tr key={operation.id}>
            <OperationCells operation={operation}/><td>{station || '待分配'}</td><td>{resource || '待分配'}</td>
            <td className="numeric">{quantity}</td>
          </tr>)}</tbody>
        </table></div>
      </> : <>
        <div className="form-grid">
          <label>目标工位<select value={station} onChange={event => setStation(event.target.value)}>
            <option value="">待分配</option>{stations.map(code => <option key={code}>{code}</option>)}
          </select></label>
          <label>目标资源<select value={resource} onChange={event => setResource(event.target.value)}>
            <option value="">待分配</option>{resources.map(item =>
              <option key={item.code} value={item.code}>{item.code} · {resourceNames[item.resource_type]}</option>,
            )}
          </select></label>
        </div>
        <section className="panel" aria-label="可选工序">
          <div className="toolbar">
            <div className="search-field"><Search size={17}/><input type="search" aria-label="搜索工序"
              placeholder="搜索工序编号或名称" value={search} onChange={event => setSearch(event.target.value)}/></div>
            <select aria-label="筛选分类" value={category} onChange={event => setCategory(event.target.value)}>
              <option value="">全部分类</option>{categories.filter(item => item.active).map(item =>
                <option key={item.id} value={item.id}>{item.name}</option>,
              )}
            </select>
          </div>
          <div className="catalog-selection">
            <span className="strong" role="status">已选 {total} 条</span>
            {quantities.size > 0 && <button className="text-button" onClick={() => setQuantities(new Map())}>清空选择</button>}
            {(invalidQuantity || total > maxBatchSize) && <span role="alert">请输入正整数，每批最多添加 {maxBatchSize.toLocaleString('zh-CN')} 条。</span>}
          </div>
          <div className="table-scroll capped"><table>
            <thead><tr>
              <th className="catalog-check"><input type="checkbox" aria-label="全选筛选结果" title="全选筛选结果"
                checked={allSelected} disabled={filtered.length === 0}
                ref={input => { if (input) input.indeterminate = selectedInFilter > 0 && !allSelected; }}
                onChange={event => toggle(filtered.map(op => op.id), event.target.checked)}/></th>
              <OperationHeaders/><th>数量</th>
            </tr></thead>
            <tbody>{filtered.map(operation => {
              const quantity = quantities.get(operation.id);
              return <tr key={operation.id}>
                <td className="catalog-check"><input type="checkbox" aria-label={'选择 ' + operation.code}
                  checked={quantity !== undefined} onChange={event => toggle([operation.id], event.target.checked)}/></td>
                <OperationCells operation={operation}/>
                <td><input type="number" min={1} max={maxBatchSize} step={1} style={{ width: '5rem' }} aria-label={'数量 ' + operation.code}
                  value={quantity ?? '1'} disabled={quantity === undefined}
                  aria-invalid={quantity !== undefined && !isValidQuantity(Number(quantity))}
                  onChange={event => {
                    const value = event.target.value;
                    setQuantities(current => new Map(current).set(operation.id, value));
                  }}/></td>
              </tr>;
            })}</tbody>
          </table>{filtered.length === 0 && <Empty>{available.size ? '没有符合筛选条件的工序。' : '暂无可添加的工序。'}</Empty>}</div>
        </section>
      </>}
    </div>
  </Modal>;
}
