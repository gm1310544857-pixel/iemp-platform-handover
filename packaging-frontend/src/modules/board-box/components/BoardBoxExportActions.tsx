import type { BoardBoxCandidate, BoardBoxResult } from '../domain/types'
import { boardBoxSvgDocument } from '../visualization/BoardBoxViews'

type Props = { result?: BoardBoxResult; candidate?: BoardBoxCandidate }

function download(name: string, content: string, type: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([content], { type }))
  link.download = name
  link.click()
  URL.revokeObjectURL(link.href)
}

const cell = (value: string | number | undefined) => `"${String(value ?? '').replace(/"/g, '""')}"`
const xmlText = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function exportPayload(result: BoardBoxResult, candidate: BoardBoxCandidate) {
  return {
    selectedCandidateId: candidate.id,
    input: result.request,
    splitAdvice: result.splitAdvice,
    standard: candidate.standard,
    outerDimensions: candidate.outerDimensions,
    resolvedInnerFootprint: candidate.resolvedInnerFootprint,
    theoreticalOuterHeight: candidate.theoreticalOuterHeight,
    palletBaseHeight: candidate.palletBaseHeight,
    quantity: candidate.quantity,
    capacity: candidate.capacity,
    singleBoxCapacity: candidate.singleBoxCapacity,
    perLayer: candidate.perLayer,
    installedLayerCount: candidate.installedLayerCount,
    orientation: candidate.orientation,
    usedSpace: candidate.usedSpace,
    remainingSpace: candidate.remainingSpace,
    remainingSpacePosition: candidate.remainingSpacePosition,
    placements: candidate.placements,
    fixingDevices: candidate.fixingDevices,
    partitions: candidate.partitions,
    horizontalBoard: candidate.horizontalBoard,
    verticalBoards: candidate.verticalBoards,
    bom: candidate.bom,
    checks: candidate.checks,
    warnings: candidate.warnings,
  }
}

export function BoardBoxExportActions({ result, candidate }: Props) {
  const disabled = !result || !candidate
  const exportJson = () => {
    if (!result || !candidate) return
    download(`${candidate.id}-围板箱方案.json`, JSON.stringify(exportPayload(result, candidate), null, 2), 'application/json;charset=utf-8')
  }
  const exportCsv = () => {
    if (!result || !candidate) return
    const headers = ['记录类型', '候选', '标识/名称', '规格', '朝向/层', '数量', '长度', '宽度', '高度', '材料/状态', '备注']
    const summary = ['当前方案', candidate.id, '方案汇总', candidate.standard.id, `${candidate.orientation}° / ${candidate.installedLayerCount} 层`, candidate.quantity, candidate.outerDimensions.length, candidate.outerDimensions.width, candidate.outerDimensions.height, candidate.engineeringStatus, `理论单箱容量 ${candidate.singleBoxCapacity} 件；当前已装层网格容量 ${candidate.capacity} 件；理论外高（含托盘 ${candidate.palletBaseHeight} mm）${candidate.theoreticalOuterHeight} mm`]
    const placements = candidate.placements.map((item) => ['产品 placement', candidate.id, item.id, candidate.standard.id, `${item.orientation}° / 第 ${item.layerIndex + 1} 层`, item.productIndex + 1, item.position.length, item.position.width, item.position.height, `${item.dimensions.length}×${item.dimensions.width}×${item.dimensions.height} mm`, '位置为围板箱内坐标'])
    const fixingDevices = candidate.fixingDevices.map((item) => ['固定装置 fixing-device', candidate.id, item.id, candidate.standard.id, item.side, 1, item.position.length, item.position.width, item.position.height, `${item.dimensions.length}×${item.dimensions.width}×${item.dimensions.height} mm`, '固定装置概念示意，具体结构待工程确认'])
    const partitions = candidate.partitions.map((item) => ['隔板 partition', candidate.id, item.id, candidate.standard.id, item.layerIndex === undefined ? '' : `第 ${item.layerIndex + 1} 层`, 1, item.dimensions?.length ?? item.footprint?.length ?? item.spanLength, item.dimensions?.width ?? item.footprint?.width, item.dimensions?.height ?? item.panelHeight, item.thickness === undefined ? '材料/厚度待确认' : `${item.material ?? '材料待确认'} / ${item.thickness} mm`, item.kind])
    const bom = candidate.bom.map((item) => ['BOM', candidate.id, item.name, candidate.standard.id, '', item.quantity, '', '', '', item.source, item.note ?? ''])
    const geometry = ['空间 geometry', candidate.id, '已用/剩余/居中位置', candidate.standard.id, '', candidate.singleBoxCapacity, candidate.usedSpace.length, candidate.usedSpace.width, candidate.usedSpace.height, `当前已装层网格容量 ${candidate.capacity} 件；剩余 ${candidate.remainingSpace.length}×${candidate.remainingSpace.width} mm`, `居中位置 ${candidate.remainingSpacePosition.length}×${candidate.remainingSpacePosition.width}×${candidate.remainingSpacePosition.height} mm`]
    const splitAdvice = result.splitAdvice ? [['拆分建议 split-advice', candidate.id, '建议拆分', candidate.standard.id, '', result.splitAdvice.totalQuantity, result.splitAdvice.perBoxCapacity, '', '', '', `${result.splitAdvice.boxQuantities.join(' + ')} 件/箱`]] : []
    download(`${candidate.id}-围板箱当前方案.csv`, `\uFEFF${[headers, summary, geometry, ...placements, ...fixingDevices, ...partitions, ...bom, ...splitAdvice].map((row) => row.map(cell).join(',')).join('\n')}`, 'text/csv;charset=utf-8')
  }
  const exportSvg = () => {
    if (!result || !candidate) return
    const payload = xmlText(JSON.stringify(exportPayload(result, candidate)))
    const svg = boardBoxSvgDocument(candidate).replace('</svg>', `<metadata id="board-box-export-payload">${payload}</metadata></svg>`)
    download(`${candidate.id}-围板箱示意.svg`, svg, 'image/svg+xml;charset=utf-8')
  }
  return <div className="export-actions board-box-export-actions"><button type="button" disabled={disabled} onClick={exportJson}>导出围板箱 JSON</button><button type="button" disabled={disabled} onClick={exportCsv}>导出围板箱 CSV</button><button type="button" disabled={disabled} onClick={exportSvg}>导出围板箱 SVG</button></div>
}
