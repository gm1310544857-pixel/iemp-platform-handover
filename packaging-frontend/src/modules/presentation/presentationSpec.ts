import type { AssemblyCartonPlan, AssemblyDimensions } from '../assembly/domain/types'
import type { BoardBoxCandidate } from '../board-box/domain/types'
import { resolvedBoardBoxInnerFootprint } from '../board-box/domain/resolvedInnerFootprint'
import type { Dimensions, PackingCandidate } from '../shell/domain/types'
import { formatDimensions } from '../../components/formatDimensions'
import { planarTankOrientation, type TankOrientation } from '../../components/TankPlacementThumbnail'

export type PackageKind = 'shell' | 'assembly' | 'board-box'
export type PresentationDimensions = { length: number; width: number; height: number }
export type PresentationPlacement = {
  id: string
  x: number
  y: number
  z: number
  length: number
  width: number
  height: number
  layerIndex: number
  orientation?: TankOrientation
}
export type PresentationMetric = { label: string; value: string }
export type PresentationPanel = { id: string; x: number; y: number; z: number; length: number; width: number; height: number; layerIndex: number }
export type PresentationFixingDevice = PresentationPanel & { productId: string; side: string; label: string }
export type PresentationSpec = {
  kind: PackageKind
  title: string
  subtitle: string
  candidateId: string
  outerDimensions: PresentationDimensions
  innerDimensions?: PresentationDimensions
  innerStatus?: string
  placements: PresentationPlacement[]
  dividers: Array<{ id: string; y: number; label: string; x?: number; z?: number; length?: number; width?: number }>
  verticalDividers?: PresentationPanel[]
  /** Present only for V2 board-box candidates; keeps final views tied to candidate geometry. */
  palletBaseHeight?: number
  fixingDevices?: PresentationFixingDevice[]
  layerCount: number
  metrics: PresentationMetric[]
  logic: string[]
  conclusion: string
  provenance: string
  engineeringStatus: string
  pending: string[]
}

const dimensions = (value: Dimensions | AssemblyDimensions | PresentationDimensions) =>
  `${value.length} × ${value.width} × ${value.height} mm`

export function fromShellCandidate(candidate: PackingCandidate): PresentationSpec {
  const outer = candidate.outerDimensions
  const inner = candidate.innerDimensions
  const wallX = (outer.length - inner.length) / 2
  const wallZ = (outer.width - inner.width) / 2
  const bottom = outer.height - inner.height
  const layers = [...new Set(candidate.placements.map((item) => item.layerIndex))].sort((a, b) => a - b)
  return {
    kind: 'shell', title: '壳体纸箱包装', subtitle: '产品排列与箱体结构', candidateId: candidate.id,
    outerDimensions: outer, innerDimensions: inner, innerStatus: '当前候选计算值',
    placements: candidate.placements.map((item) => ({
      id: String(item.productIndex), x: wallX + item.positionX, y: bottom + item.positionZ,
      z: wallZ + item.positionY, length: item.sizeX, width: item.sizeY, height: item.sizeZ, layerIndex: item.layerIndex, orientation: item.orientationId,
    })),
    dividers: candidate.needsInterlayerSupport ? layers.slice(1).map((layer) => ({
      id: `shell-layer-${layer}`, y: bottom + Math.min(...candidate.placements.filter((item) => item.layerIndex === layer).map((item) => item.positionZ)), x: wallX, z: wallZ, length: inner.length, width: inner.width,
      label: '层间支撑位置示意',
    })) : [],
    layerCount: layers.length,
    metrics: [
      { label: '外尺寸', value: formatDimensions(outer) },
      { label: '每箱数量', value: `${candidate.placements.length} 件` },
      { label: '装载层数', value: `${layers.length} 层` },
      { label: '内尺寸', value: formatDimensions(inner) },
    ],
    logic: [
      `${candidate.grid.columns} 列 × ${candidate.grid.rows} 排 × ${layers.length} 层`,
      `统一朝向 ${candidate.orientation.id}，产品位置取自当前候选`,
      candidate.needsInterlayerSupport ? '层间支撑位置示意，结构及承载能力待确认' : '当前候选未要求层间支撑',
    ],
    conclusion: `每箱 ${candidate.placements.length} 件、共 ${layers.length} 层；${candidate.engineeringStatus}。`,
    provenance: '产品外形为参数化示意；箱内摆放取自当前候选 placements；无盖箱身的箱盖尚未设计。',
    engineeringStatus: candidate.engineeringStatus,
    pending: [
      '箱盖结构与封箱方式待确认',
      ...(candidate.needsInterlayerSupport ? ['层间支撑结构及承载能力待确认'] : []),
      ...(candidate.warnings ?? []).slice(0, 2),
    ],
  }
}

export function fromAssemblyPlan(plan: AssemblyCartonPlan): PresentationSpec {
  const outer = plan.carton.outerDimensions
  const inner = plan.carton.innerDimensions
  const product = plan.product
  return {
    kind: 'assembly', title: '总成纸箱包装', subtitle: '单件总成与纸箱空间关系', candidateId: plan.carton.id,
    outerDimensions: outer, innerDimensions: inner,
    innerStatus: '参考计算，待样箱确认',
    placements: [{
      id: 'assembly-1', x: (outer.length - product.length) / 2, y: (outer.height - product.height) / 2,
      z: (outer.width - product.width) / 2, length: product.length, width: product.width,
      height: product.height, layerIndex: 0,
    }],
    dividers: [], layerCount: 1,
    metrics: [
      { label: '外尺寸', value: formatDimensions(outer) },
      { label: '每箱数量', value: '1 件' },
      { label: '纸箱类型', value: '按产品尺寸设计' },
      { label: '实际剩余空间', value: dimensions(plan.actualRemainingSpace) },
    ],
    logic: [
      '每箱 1 件，固定方向',
      '产品按箱内空间居中摆位示意',
      '缓冲件形状、位置和防护效果待确认',
    ],
    conclusion: `每箱 1 件，选用${plan.carton.name}；实际包装适配性及防护待验证。`,
    provenance: '产品外形与居中摆位示意；当前计算未提供缓冲件坐标。',
    engineeringStatus: plan.status,
    pending: ['内部支撑与缓冲件位置待确认', '实物装箱与包装防护能力待验证'],
  }
}

export function fromBoardBoxCandidate(candidate: BoardBoxCandidate): PresentationSpec {
  const outer = candidate.outerDimensions
  const footprint = resolvedBoardBoxInnerFootprint(candidate)
  const base = candidate.palletBaseHeight
  const offsetX = (outer.length - footprint.length) / 2
  const offsetZ = (outer.width - footprint.width) / 2
  const innerStatus = candidate.standard.innerFootprintStatus === 'measured' ? '已实测内净尺寸' : '内净尺寸估算'
  return {
    kind: 'board-box', title: '围板箱包装', subtitle: '分层装载与隔板结构', candidateId: candidate.id,
    outerDimensions: outer, innerDimensions: candidate.innerDimensions, innerStatus,
    placements: candidate.placements.map((item) => ({
      id: item.id, x: offsetX + item.position.length, y: base + item.position.height,
      z: offsetZ + item.position.width, length: item.dimensions.length, width: item.dimensions.width,
      height: item.dimensions.height, layerIndex: item.layerIndex, orientation: planarTankOrientation(item.orientation),
    })),
    dividers: candidate.partitions.filter((item) => item.kind === 'horizontal-board').map((item) => ({
      id: item.id, y: base + item.position.height, label: (item.dimensions?.height ?? item.thickness ?? 0) <= 0 ? '厚度待确认的水平层板示意' : '水平隔板', x: offsetX + item.position.length, z: offsetZ + item.position.width,
      length: item.footprint?.length ?? footprint.length, width: item.footprint?.width ?? footprint.width,
    })),
    verticalDividers: candidate.partitions.filter((item) => item.kind === 'vertical-A' || item.kind === 'vertical-B').map((item) => {
      const thickness = item.thickness ?? 20
      const span = item.spanLength ?? (item.kind === 'vertical-A' ? footprint.width : footprint.length)
      return item.kind === 'vertical-A'
        ? { id: item.id, x: offsetX + item.position.length, y: base + item.position.height, z: offsetZ + item.position.width, length: thickness, width: span, height: item.panelHeight ?? 0, layerIndex: item.layerIndex ?? 0 }
        : { id: item.id, x: offsetX + item.position.length, y: base + item.position.height, z: offsetZ + item.position.width, length: span, width: thickness, height: item.panelHeight ?? 0, layerIndex: item.layerIndex ?? 0 }
    }),
    palletBaseHeight: base,
    fixingDevices: [],
    layerCount: candidate.installedLayerCount,
    metrics: [
      { label: '外尺寸', value: formatDimensions(outer) },
      { label: '实际数量', value: `${candidate.placements.length} 件` },
      { label: '装载层数', value: `${candidate.installedLayerCount} 层` },
      { label: '每层数量', value: `${candidate.perLayer} 件` },
      { label: '托盘底座', value: `${base} mm` },
    ],
    logic: [
      `每层最多 ${candidate.perLayer} 件，实际装载 ${candidate.placements.length} 件`,
      candidate.partitions.some((item) => item.kind === 'horizontal-board') ? candidate.partitions.some((item) => item.kind === 'horizontal-board' && (item.dimensions?.height ?? item.thickness ?? 0) <= 0) ? '上下层之间设置厚度待确认的水平层板示意' : '上下层之间设置水平隔板' : '当前候选无需水平隔板',
      `托盘底座 ${base} mm、围板及产品位置取自当前候选`,
    ],
    conclusion: `${candidate.placements.length} 件分 ${candidate.installedLayerCount} 层装入${candidate.standard.name}；${candidate.engineeringStatus}。`,
    provenance: `${innerStatus}；托盘底座、产品和隔板位置均取自当前候选；产品外形为参数化示意，缓冲件造型待确定。`,
    engineeringStatus: candidate.engineeringStatus,
    pending: candidate.checks.filter((item) => item.state !== 'pass').map((item) => `${item.label}：${item.detail ?? '待确认'}`),
  }
}
