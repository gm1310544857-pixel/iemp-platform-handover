import type { ReactNode } from 'react'
import { formatDimensions } from './formatDimensions'
import { formatPlanName } from './formatPlanName'
import { TankPlacementThumbnail, type TankOrientation, type TankSize } from './TankPlacementThumbnail'

export type CandidatePlanRow = {
  id: string
  note?: ReactNode
  quantity: number
  layers: readonly number[]
  orientation?: TankOrientation
  orientationLabel?: string
  productSize?: TankSize
  inner?: Partial<TankSize>
  outer?: Partial<TankSize>
  evaluation?: ReactNode
}

const columns = [
  ['操作', '12%'], ['方案', '17%'], ['装载', '12%'], ['朝向', '10%'],
  ['内尺寸', '17%'], ['外尺寸', '17%'], ['评价', '15%'],
]

function LayerCounts({ layers }: { layers: readonly number[] }) {
  if (!layers.length) return <small>-</small>
  const [first] = layers
  if (layers.every(count => count === first)) return <small>{`${first} 件/层`}</small>
  return <small>{`逐层 ${layers.join(' / ')}`}</small>
}

export function CandidatePlanTable({ label, rows, selectedId, onSelect, actionLabel }: {
  label: string
  rows: readonly CandidatePlanRow[]
  selectedId?: string
  onSelect?: (id: string) => void
  actionLabel?: (id: string) => string
}) {
  return <div className="candidate-table-wrap unified-candidates" tabIndex={0} role="region" aria-label={label}>
    <table aria-label={label}>
      <colgroup>
        {columns.map(([header, width]) => <col key={header} style={{ width }} />)}
      </colgroup>
      <thead><tr>{columns.map(([header]) => <th key={header} scope="col">{header}</th>)}</tr></thead>
      <tbody>{rows.map((row, index) => {
        const selected = row.id === selectedId
        const name = formatPlanName(index)
        return <tr key={row.id} data-candidate-id={row.id} data-current={selected}
          onClick={onSelect && (() => onSelect(row.id))}>
          <td>{onSelect ? <button type="button" data-candidate-id={row.id}
            aria-label={actionLabel?.(row.id) ?? `选择${name}`} aria-pressed={selected}
          >{selected ? '已选' : '选择'}</button>
            : <span className="candidate-badge" data-state="current">{selected ? '已选' : '-'}</span>}</td>
          <th scope="row">
            <span className="candidate-plan-id">{name}</span>
            {row.note && <small>{row.note}</small>}
          </th>
          <td><span>{`${row.quantity} 件 · ${row.layers.length || '-'} 层`}</span><LayerCounts layers={row.layers} /></td>
          <td><div className="candidate-orientation"><span translate="no">{row.orientationLabel ?? row.orientation ?? '-'}</span>
            {row.orientation && row.productSize && <TankPlacementThumbnail orientation={row.orientation} size={row.productSize} />}
          </div></td>
          <td className="candidate-dimensions">{formatDimensions(row.inner)}</td>
          <td className="candidate-dimensions">{formatDimensions(row.outer)}</td>
          <td>{row.evaluation ?? '-'}</td>
        </tr>
      })}</tbody>
    </table>
  </div>
}
