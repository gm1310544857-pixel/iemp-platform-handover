import { useId, useRef, useState } from 'react';
import type { Assignment } from './types';
import type { BalanceView } from './balanceTypes';
import { decimal, Empty } from './ui';

const nodeWidth = 168;
const nodeHeight = 51;
const column = 225;
const rowHeight = 70;

export function BalanceFlow({ rows, view, open }: {rows: Assignment[]; view: BalanceView; open: (row: Assignment) => void}) {
  const arrow = useId();
  const [zoom, setZoom] = useState(1);
  const [offsets, setOffsets] = useState<Record<number, {x: number; y: number}>>({});
  const drag = useRef<{id: number; x: number; y: number; dx: number; dy: number; moved: boolean} | null>(null);
  const levels = new Map<number, number>();
  const laneCounts = new Map<number, number>();
  const rowIds = new Set(rows.map(row => row.id));
  for (const row of [...rows].sort((a, b) => view.eligibility[a.id].ancestors.length - view.eligibility[b.id].ancestors.length)) {
    const parents = view.eligibility[row.id].predecessors.filter(id => rowIds.has(id));
    levels.set(row.id, Math.max(0, ...parents.map(id => (levels.get(id) ?? 0) + 1)));
  }
  const positions = new Map(rows.map(row => {
    const level = levels.get(row.id) ?? 0;
    const lane = laneCounts.get(level) ?? 0;
    laneCounts.set(level, lane + 1);
    return [row.id, { x: 20 + level * column + (offsets[row.id]?.x ?? 0),
      y: 17 + lane * rowHeight + (offsets[row.id]?.y ?? 0) }];
  }));
  const width = Math.max(440, ...Array.from(positions.values(), point => point.x + nodeWidth + 20));
  const height = Math.max(150, ...Array.from(positions.values(), point => point.y + nodeHeight + 17));
  if (!rows.length) return <Empty>没有可显示的工序。</Empty>;
  return <>
    <div className="panel-foot balance-page"><span>箭头指向后续工序。点击节点编辑或拖动调整布局。</span>
      <div className="row-actions"><button className="button secondary" aria-label="缩小流程图" disabled={zoom <= .5} onClick={() => setZoom(zoom - .25)}>−</button>
        <span>{zoom * 100}%</span><button className="button secondary" aria-label="放大流程图" disabled={zoom >= 2} onClick={() => setZoom(zoom + .25)}>+</button>
        <button className="text-button" onClick={() => { setOffsets({}); setZoom(1); }}>重置视图</button></div>
    </div>
    <div className="balance-flow" aria-label="工艺流程关系图">
      <svg viewBox={`0 0 ${width} ${height}`} width={width * zoom} height={height * zoom}>
        <defs><marker id={arrow} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M 0 0 L 8 4 L 0 8 z" fill="#7394bd"/>
        </marker></defs>
        {rows.flatMap(row => view.eligibility[row.id].predecessors.flatMap(parent => {
          const from = positions.get(parent);
          if (!from) return [];
          const to = positions.get(row.id)!;
          const x = from.x + nodeWidth;
          const y = from.y + nodeHeight / 2;
          const end = to.y + nodeHeight / 2;
          const center = (x + to.x) / 2;
          return <path key={parent + '-' + row.id}
            d={`M ${x} ${y} C ${center} ${y}, ${center} ${end}, ${to.x - 4} ${end}`}
            stroke="#7394bd" strokeWidth={1.5} fill="none" markerEnd={`url(#${arrow})`}/>;
        }))}
        {rows.map(row => {
          const point = positions.get(row.id)!;
          const rule = view.policy.operations[row.id];
          return <g key={row.id} transform={`translate(${point.x},${point.y})`} role="button" tabIndex={0}
            aria-label={row.sequence + ' ' + row.code} className="balance-flow-node"
            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(row); } }}
            onPointerDown={event => {
              if (event.button !== 0) return;
              const saved = offsets[row.id] ?? { x: 0, y: 0 };
              drag.current = { id: row.id, x: event.clientX, y: event.clientY, dx: saved.x, dy: saved.y, moved: false };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={event => {
              const active = drag.current;
              if (active?.id !== row.id) return;
              const dx = (event.clientX - active.x) / zoom;
              const dy = (event.clientY - active.y) / zoom;
              if (!active.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
              active.moved = true;
              setOffsets(previous => ({ ...previous, [row.id]: { x: Math.max(-((levels.get(row.id) ?? 0) * column), active.dx + dx),
                y: Math.max((offsets[row.id]?.y ?? 0) - point.y + 12, active.dy + dy) } }));
            }}
            onPointerUp={() => {
              if (drag.current?.id === row.id && !drag.current.moved) open(row);
              drag.current = null;
            }}
            onPointerCancel={() => { drag.current = null; }}>
            <title>{row.code} · {row.station} · {row.name}{rule.locked ? ' · 已锁定' : ''}</title>
            <rect width={nodeWidth} height={nodeHeight} rx={8} fill="#edf5ff"
              stroke={rule.locked ? '#b8813e' : '#b7cbe7'}/>
            <text x={10} y={20} fontSize={12} fontWeight={700}>{row.sequence} · {row.code.length > 18 ? row.code.slice(0, 17) + '…' : row.code}</text>
            <text x={10} y={39} fontSize={11}>{row.station} · {decimal(row.seconds)} 秒{rule.locked ? ' · 锁定' : ''}</text>
          </g>;
        })}
      </svg>
    </div>
  </>;
}
