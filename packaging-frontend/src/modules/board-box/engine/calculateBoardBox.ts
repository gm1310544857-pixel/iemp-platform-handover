import { activeBoardBoxStandards } from '../domain/config'
import { decimalScale } from '../../measurementMath'
import type {
  BoardBoxBomItem,
  BoardBoxCandidate,
  BoardBoxCheck,
  BoardBoxCheckState,
  BoardBoxDemoRules,
  BoardBoxDimensions2D,
  BoardBoxFixingDevice,
  BoardBoxPlacement,
  BoardBoxPartition,
  BoardBoxRequest,
  BoardBoxResult,
  BoardBoxRules,
  BoardBoxStandard,
  BoardBoxVerticalBoard,
} from '../domain/types'

type SupportedRules = BoardBoxRules | BoardBoxDemoRules
type SupportedRequest = BoardBoxRequest<SupportedRules>

type NormalizedRules = Omit<BoardBoxRules, 'verticalBoardMaterial' | 'horizontalBoardMaterial'> & {
  verticalBoardMaterial?: string
  horizontalBoardMaterial?: string
}

type Footprint = {
  productLength: number
  productWidth: number
  lengthStart: number
  lengthEnd: number
  widthStart: number
  widthEnd: number
  partitionThickness: number
}

type Evaluation = { candidate?: BoardBoxCandidate; reason?: string }

/** Catalog convention for standards without a recorded inner footprint. */
const ESTIMATED_INNER_WALL_ALLOWANCE = 60
const MAX_SEARCH_LAYERS = 3

function valueOf<T>(value: T | { value: T }): T {
  if (typeof value === 'object' && value !== null && 'value' in value) return (value as { value: T }).value
  return value as T
}

const positive = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0
const nonNegative = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0
/** Keep physical geometry at calculation precision while removing binary floating-point noise. */
const normalizeGeometry = (value: number) => {
  const normalized = Number.parseFloat(value.toPrecision(15))
  return Object.is(normalized, -0) ? 0 : normalized
}
const check = (id: string, label: string, state: BoardBoxCheckState, detail?: string): BoardBoxCheck => ({ id, label, state, detail })
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

function normalizeRules(rawRules: unknown): NormalizedRules | undefined {
  if (!isRecord(rawRules)) return undefined
  const rule = <T>(key: string): T => valueOf(rawRules[key] as T | { value: T })
  return {
    fixingLengthStart: rule<number>('fixingLengthStart'),
    fixingLengthEnd: rule<number>('fixingLengthEnd'),
    fixingWidthStart: rule<number>('fixingWidthStart'),
    fixingWidthEnd: rule<number>('fixingWidthEnd'),
    wallInstallMarginLength: rule<number>('wallInstallMarginLength'),
    wallInstallMarginWidth: rule<number>('wallInstallMarginWidth'),
    verticalPartitionsEnabled: rule<boolean>('verticalPartitionsEnabled'),
    verticalBoardThickness: rule<number>('verticalBoardThickness'),
    verticalInstallationGap: rule<number>('verticalInstallationGap'),
    verticalExtraHeight: rule<number>('verticalExtraHeight'),
    verticalBoardMaterial: rawRules.verticalBoardMaterial === undefined ? undefined : rule<string>('verticalBoardMaterial'),
    palletBaseHeight: rule<number>('palletBaseHeight'),
    horizontalBoardThickness: rule<number>('horizontalBoardThickness'),
    horizontalBoardMaterial: rawRules.horizontalBoardMaterial === undefined ? undefined : rule<string>('horizontalBoardMaterial'),
    interlayerSupportHeight: rule<number>('interlayerSupportHeight'),
    topCushion: rule<number>('topCushion'),
    topClearance: rule<number>('topClearance'),
    lidStructureHeight: rule<number>('lidStructureHeight'),
    searchLayerLimit: rawRules.searchLayerLimit === undefined ? undefined : rule<number>('searchLayerLimit'),
    interlayerBearingApproved: rule<boolean>('interlayerBearingApproved'),
    lidFixationApproved: rule<boolean>('lidFixationApproved'),
    specialPartProtectionApproved: rule<boolean>('specialPartProtectionApproved'),
  }
}

function validate(request: SupportedRequest, catalog: readonly BoardBoxStandard[]): string[] {
  const errors: string[] = []
  const { dimensions, weightKg } = request.product
  if (!positive(dimensions.length) || !positive(dimensions.width) || !positive(dimensions.height)) errors.push('产品长、宽、高必须为正数。')
  if (weightKg !== undefined && !nonNegative(weightKg)) errors.push('产品重量必须为非负数。')
  if (request.selectionMode !== 'automatic' && request.selectionMode !== 'specified-standard') errors.push('装箱模式无效。')
  if (request.heightMode !== 'automatic' && request.heightMode !== 'manual') errors.push('外高模式无效。')
  if (request.selectionMode === 'specified-standard' && (!positive(request.specifiedQuantity) || !Number.isInteger(request.specifiedQuantity))) errors.push('指定数量必须为正整数。')
  if (request.heightMode === 'manual' && !positive(request.manualOuterHeight)) errors.push('手动外高必须为正数。')

  const rules = normalizeRules(request.rules)
  if (!rules) {
    errors.push('包装规则必须为 V2 规则对象。')
    return errors
  }
  const dimensionsToValidate: Array<[string, unknown]> = [
    ['长度起始固定量', rules.fixingLengthStart], ['长度终止固定量', rules.fixingLengthEnd],
    ['宽度起始固定量', rules.fixingWidthStart], ['宽度终止固定量', rules.fixingWidthEnd],
    ['长度方向围板安装余量', rules.wallInstallMarginLength], ['宽度方向围板安装余量', rules.wallInstallMarginWidth],
    ['竖向隔板厚度', rules.verticalBoardThickness], ['竖向隔板安装间隙', rules.verticalInstallationGap],
    ['竖向隔板附加高度', rules.verticalExtraHeight], ['托盘底座高度', rules.palletBaseHeight],
    ['水平隔板厚度', rules.horizontalBoardThickness], ['层间支撑高度', rules.interlayerSupportHeight],
    ['顶部缓冲', rules.topCushion], ['顶部净空', rules.topClearance], ['顶盖结构高度', rules.lidStructureHeight],
  ]
  for (const [label, value] of dimensionsToValidate) if (!nonNegative(value)) errors.push(`${label}必须为有限非负数。`)
  if (rules.searchLayerLimit !== undefined && (!positive(rules.searchLayerLimit) || !Number.isInteger(rules.searchLayerLimit))) errors.push('层数搜索上限必须为正整数。')
  if (typeof rules.verticalPartitionsEnabled !== 'boolean' || typeof rules.interlayerBearingApproved !== 'boolean' || typeof rules.lidFixationApproved !== 'boolean' || typeof rules.specialPartProtectionApproved !== 'boolean') errors.push('包装规则中的开关和批准状态必须为布尔值。')

  for (const standard of catalog.filter((item) => item.active)) {
    if (!positive(standard.outerFootprint.length) || !positive(standard.outerFootprint.width)) errors.push(`${standard.id} 外尺寸必须为有限正数。`)
    if (standard.innerFootprintStatus === 'measured' && (!standard.innerFootprint || !positive(standard.innerFootprint.length) || !positive(standard.innerFootprint.width))) errors.push(`${standard.id} 标记为实测内净尺寸但未记录有效尺寸。`)
    if (standard.innerFootprintStatus !== 'measured' && standard.innerFootprint) errors.push(`${standard.id} 内净尺寸来源与存储数据不一致。`)
    if (!positive(standard.heightRules.maxOuterHeight) || standard.heightRules.maxOuterHeightStatus !== 'temporary' && standard.heightRules.maxOuterHeightStatus !== 'confirmed') errors.push(`${standard.id} 高度规则无效。`)
    if (standard.payloadLimit.status === 'confirmed' && !positive(standard.payloadLimit.maximumKg)) errors.push(`${standard.id} 已确认载荷上限必须为正数。`)
  }
  return errors
}

function resolveInnerFootprint(standard: BoardBoxStandard): { footprint: BoardBoxDimensions2D; state: BoardBoxCheckState; warning?: string } {
  if (standard.innerFootprintStatus === 'measured' && standard.innerFootprint) return { footprint: { ...standard.innerFootprint }, state: 'pass' }
  return {
    footprint: {
      length: standard.outerFootprint.length - ESTIMATED_INNER_WALL_ALLOWANCE,
      width: standard.outerFootprint.width - ESTIMATED_INNER_WALL_ALLOWANCE,
    },
    state: 'pending',
    warning: `${standard.id} 内净尺寸按目录固定预留 60 mm 估算，尚未实测。`,
  }
}

function hasDemoProvenance(request: SupportedRequest): boolean {
  if (request.product.source === 'demo-assumption') return true
  return Object.values(request.rules).some((value) => typeof value === 'object' && value !== null
    && 'source' in value && (value as { source?: unknown }).source === 'demo-assumption')
}

function footprintFor(orientation: 0 | 90, rules: NormalizedRules, dimensions: BoardBoxDimensions2D): Footprint {
  if (orientation === 0) {
    return {
      productLength: dimensions.length, productWidth: dimensions.width,
      lengthStart: rules.fixingLengthStart, lengthEnd: rules.fixingLengthEnd,
      widthStart: rules.fixingWidthStart, widthEnd: rules.fixingWidthEnd,
      partitionThickness: rules.verticalPartitionsEnabled ? rules.verticalBoardThickness : 0,
    }
  }
  return {
    productLength: dimensions.width, productWidth: dimensions.length,
    lengthStart: rules.fixingWidthStart, lengthEnd: rules.fixingWidthEnd,
    widthStart: rules.fixingLengthStart, widthEnd: rules.fixingLengthEnd,
    partitionThickness: rules.verticalPartitionsEnabled ? rules.verticalBoardThickness : 0,
  }
}

function occupied(count: number, product: number, startFixing: number, endFixing: number, partitionThickness: number, wallMargin: number): number {
  return count * (product + startFixing + endFixing) + Math.max(0, count - 1) * partitionThickness + 2 * wallMargin
}

function maximumCount(inner: number, product: number, startFixing: number, endFixing: number, partitionThickness: number, wallMargin: number): number {
  const scale = decimalScale(inner, product, startFixing, endFixing, partitionThickness, wallMargin)
  const scaledInner = Math.round(inner * scale)
  let count = 0
  while (Math.round(occupied(count + 1, product, startFixing, endFixing, partitionThickness, wallMargin) * scale) <= scaledInner) count += 1
  return count
}

function gridLimits(inner: BoardBoxDimensions2D, footprint: Footprint, rules: NormalizedRules, fitPartitions: boolean) {
  const maxLength = maximumCount(inner.length, footprint.productLength, footprint.lengthStart, footprint.lengthEnd, footprint.partitionThickness, rules.wallInstallMarginLength)
  const maxWidth = maximumCount(inner.width, footprint.productWidth, footprint.widthStart, footprint.widthEnd, footprint.partitionThickness, rules.wallInstallMarginWidth)
  if (!fitPartitions || !rules.verticalPartitionsEnabled) return { lengthCount: maxLength, widthCount: maxWidth }
  const partitionFitsAlongLength = inner.length > 2 * (rules.wallInstallMarginLength + rules.verticalInstallationGap)
  const partitionFitsAlongWidth = inner.width > 2 * (rules.wallInstallMarginWidth + rules.verticalInstallationGap)
  return {
    lengthCount: partitionFitsAlongWidth ? maxLength : Math.min(1, maxLength),
    widthCount: partitionFitsAlongLength ? maxWidth : Math.min(1, maxWidth),
  }
}

function selectGrid(footprint: Footprint, rules: NormalizedRules, perLayer: number, limits: ReturnType<typeof gridLimits>) {
  let best: { lengthCount: number; widthCount: number; used: BoardBoxDimensions2D } | undefined
  for (let lengthCount = Math.ceil(perLayer / limits.widthCount); lengthCount <= Math.min(limits.lengthCount, perLayer); lengthCount += 1) {
    const widthCount = Math.ceil(perLayer / lengthCount)
    const used = {
      length: normalizeGeometry(occupied(lengthCount, footprint.productLength, footprint.lengthStart, footprint.lengthEnd, footprint.partitionThickness, rules.wallInstallMarginLength)),
      width: normalizeGeometry(occupied(widthCount, footprint.productWidth, footprint.widthStart, footprint.widthEnd, footprint.partitionThickness, rules.wallInstallMarginWidth)),
    }
    if (!best || used.length * used.width < best.used.length * best.used.width) best = { lengthCount, widthCount, used }
  }
  return best
}

function ceilFifty(value: number): number {
  return Math.max(400, Math.ceil((value - 1e-9) / 50) * 50)
}

function placements(footprint: Footprint, rules: NormalizedRules, orientation: 0 | 90, productHeight: number, layers: number, perLayer: number, lengthCount: number, centerOffset: BoardBoxDimensions2D): BoardBoxPlacement[] {
  const output: BoardBoxPlacement[] = []
  const lengthPitch = footprint.productLength + footprint.lengthStart + footprint.lengthEnd + footprint.partitionThickness
  const widthPitch = footprint.productWidth + footprint.widthStart + footprint.widthEnd + footprint.partitionThickness
  const layerPitch = productHeight + rules.horizontalBoardThickness + rules.interlayerSupportHeight
  for (let layerIndex = 0; layerIndex < layers; layerIndex += 1) {
    for (let index = 0; index < perLayer; index += 1) {
      const lengthIndex = index % lengthCount
      const widthIndex = Math.floor(index / lengthCount)
      output.push({
        id: `product-${output.length + 1}`, productIndex: output.length,
        position: {
          length: normalizeGeometry(centerOffset.length + rules.wallInstallMarginLength + footprint.lengthStart + lengthIndex * lengthPitch),
          width: normalizeGeometry(centerOffset.width + rules.wallInstallMarginWidth + footprint.widthStart + widthIndex * widthPitch),
          height: normalizeGeometry(layerIndex * layerPitch),
        },
        dimensions: { length: footprint.productLength, width: footprint.productWidth, height: productHeight }, orientation, layerIndex,
      })
    }
  }
  return output
}

function partitionInstances(inner: BoardBoxDimensions2D, footprint: Footprint, rules: NormalizedRules, productHeight: number, installedPlacements: BoardBoxPlacement[], interlayerCount: number): BoardBoxPartition[] {
  const partitions: BoardBoxPartition[] = []
  const horizontalState: BoardBoxCheckState = rules.horizontalBoardThickness > 0 && Boolean(rules.horizontalBoardMaterial) ? 'pass' : 'pending'
  for (let layerIndex = 0; layerIndex < interlayerCount; layerIndex += 1) {
    partitions.push({
      id: `horizontal-${layerIndex + 1}`,
      kind: 'horizontal-board',
      position: { length: 0, width: 0, height: normalizeGeometry((layerIndex + 1) * productHeight + layerIndex * (rules.horizontalBoardThickness + rules.interlayerSupportHeight)) },
      dimensions: { length: inner.length, width: inner.width, height: rules.horizontalBoardThickness },
      footprint: { ...inner },
      layerIndex,
      thickness: rules.horizontalBoardThickness,
      thicknessState: horizontalState,
      material: rules.horizontalBoardMaterial,
    })
  }
  if (!rules.verticalPartitionsEnabled) return partitions

  const verticalState: BoardBoxCheckState = rules.verticalBoardThickness > 0 && Boolean(rules.verticalBoardMaterial) ? 'pass' : 'pending'
  const panelHeight = productHeight + rules.verticalExtraHeight
  // Installation gap is fabrication clearance at both ends of a panel span.
  // It deliberately does not change the product/fixing occupancy calculation.
  const panelSpanLength = inner.length - 2 * (rules.wallInstallMarginLength + rules.verticalInstallationGap)
  const panelSpanWidth = inner.width - 2 * (rules.wallInstallMarginWidth + rules.verticalInstallationGap)
  const layerIndices = [...new Set(installedPlacements.map((placement) => placement.layerIndex))].sort((left, right) => left - right)
  for (const layerIndex of layerIndices) {
    const layer = installedPlacements.filter((placement) => placement.layerIndex === layerIndex)
    const rows = [...new Map(layer.map((placement) => [placement.position.width, [] as BoardBoxPlacement[]]))]
    for (const placement of layer) rows.find(([width]) => width === placement.position.width)![1].push(placement)
    rows.sort(([left], [right]) => left - right)
    for (const [, row] of rows) {
      row.sort((left, right) => left.position.length - right.position.length)
      for (let index = 0; index < row.length - 1; index += 1) {
        const before = row[index]
        partitions.push({
          id: `vertical-A-${layerIndex + 1}-${index + 1}`,
          kind: 'vertical-A',
          position: { length: normalizeGeometry(before.position.length + before.dimensions.length + footprint.lengthEnd), width: rules.wallInstallMarginWidth + rules.verticalInstallationGap, height: before.position.height },
          dimensions: { length: rules.verticalBoardThickness, width: panelSpanWidth, height: panelHeight },
          spanLength: panelSpanWidth,
          panelHeight,
          layerIndex,
          thickness: rules.verticalBoardThickness,
          thicknessState: verticalState,
          material: rules.verticalBoardMaterial,
        })
      }
    }
    for (let rowIndex = 0; rowIndex < rows.length - 1; rowIndex += 1) {
      const [, before] = rows[rowIndex]
      const [, after] = rows[rowIndex + 1]
      if (!before.length || !after.length) continue
      const rowStart = before[0]
      partitions.push({
        id: `vertical-B-${layerIndex + 1}-${rowIndex + 1}`,
        kind: 'vertical-B',
        position: { length: rules.wallInstallMarginLength + rules.verticalInstallationGap, width: normalizeGeometry(rowStart.position.width + rowStart.dimensions.width + footprint.widthEnd), height: rowStart.position.height },
        dimensions: { length: panelSpanLength, width: rules.verticalBoardThickness, height: panelHeight },
        spanLength: panelSpanLength,
        panelHeight,
        layerIndex,
        thickness: rules.verticalBoardThickness,
        thicknessState: verticalState,
        material: rules.verticalBoardMaterial,
      })
    }
  }
  return partitions
}

function verticalBoards(partitions: BoardBoxPartition[], inner: BoardBoxDimensions2D, productHeight: number, rules: NormalizedRules): BoardBoxVerticalBoard[] {
  if (!rules.verticalPartitionsEnabled) return []
  const thicknessState: BoardBoxCheckState = rules.verticalBoardThickness > 0 && Boolean(rules.verticalBoardMaterial) ? 'pass' : 'pending'
  const firstA = partitions.find((partition) => partition.kind === 'vertical-A')
  const firstB = partitions.find((partition) => partition.kind === 'vertical-B')
  return [
    { type: 'A', length: firstA?.spanLength ?? inner.width, height: productHeight + rules.verticalExtraHeight, quantity: partitions.filter((partition) => partition.kind === 'vertical-A').length, thickness: rules.verticalBoardThickness, material: rules.verticalBoardMaterial, thicknessState, requiresSlotConnectionDesign: Boolean(firstA) && Boolean(firstB) },
    { type: 'B', length: firstB?.spanLength ?? inner.length, height: productHeight + rules.verticalExtraHeight, quantity: partitions.filter((partition) => partition.kind === 'vertical-B').length, thickness: rules.verticalBoardThickness, material: rules.verticalBoardMaterial, thicknessState, requiresSlotConnectionDesign: Boolean(firstA) && Boolean(firstB) },
  ]
}

function fixingDevices(installedPlacements: BoardBoxPlacement[], footprint: Footprint): BoardBoxFixingDevice[] {
  return installedPlacements.flatMap((placement) => [
    {
      id: `fixing-${placement.id}-length-start`, productId: placement.id, side: 'length-start' as const,
      position: { length: normalizeGeometry(placement.position.length - footprint.lengthStart), width: placement.position.width, height: placement.position.height },
      dimensions: { length: footprint.lengthStart, width: placement.dimensions.width, height: placement.dimensions.height }, state: 'pending' as const,
    },
    {
      id: `fixing-${placement.id}-length-end`, productId: placement.id, side: 'length-end' as const,
      position: { length: normalizeGeometry(placement.position.length + placement.dimensions.length), width: placement.position.width, height: placement.position.height },
      dimensions: { length: footprint.lengthEnd, width: placement.dimensions.width, height: placement.dimensions.height }, state: 'pending' as const,
    },
    {
      id: `fixing-${placement.id}-width-start`, productId: placement.id, side: 'width-start' as const,
      position: { length: placement.position.length, width: normalizeGeometry(placement.position.width - footprint.widthStart), height: placement.position.height },
      dimensions: { length: placement.dimensions.length, width: footprint.widthStart, height: placement.dimensions.height }, state: 'pending' as const,
    },
    {
      id: `fixing-${placement.id}-width-end`, productId: placement.id, side: 'width-end' as const,
      position: { length: placement.position.length, width: normalizeGeometry(placement.position.width + placement.dimensions.width), height: placement.position.height },
      dimensions: { length: placement.dimensions.length, width: footprint.widthEnd, height: placement.dimensions.height }, state: 'pending' as const,
    },
  ])
}

function bom(layers: number, horizontalQuantity: number, vertical: BoardBoxVerticalBoard[], fixingQuantity: number): BoardBoxBomItem[] {
  const items: BoardBoxBomItem[] = [
    { id: 'base', name: '围板箱底座', quantity: 1, unit: 'piece', source: 'recorded-standard' },
    { id: 'panel', name: '围板', quantity: 1, unit: 'set', source: 'recorded-standard' },
    { id: 'lid', name: '顶盖', quantity: 1, unit: 'piece', source: 'recorded-standard' },
  ]
  if (fixingQuantity > 0) items.push({ id: 'fixing-devices', name: '四周定位固定装置（概念示意）', quantity: fixingQuantity, unit: 'piece', source: 'demo-assumption', note: '定位装置形式、材料和固定方式待工程确认。' })
  if (layers > 1) items.push({ id: 'horizontal-board', name: '水平隔板', quantity: horizontalQuantity, unit: 'piece', source: 'demo-assumption', note: '材料、厚度和支撑方式待工程确认。' })
  for (const board of vertical) if (board.quantity > 0) items.push({ id: `vertical-${board.type}`, name: `竖向隔板 ${board.type}`, quantity: board.quantity, unit: 'piece', source: 'demo-assumption', note: '材料和安装方式待工程确认。' })
  return items
}

function maximumLayerCount(standard: BoardBoxStandard, rules: NormalizedRules) {
  return Math.min(MAX_SEARCH_LAYERS, standard.heightRules.maxLayers, rules.searchLayerLimit ?? MAX_SEARCH_LAYERS)
}

function evaluate(standard: BoardBoxStandard, orientation: 0 | 90, installedLayerCount: number, request: SupportedRequest, rules: NormalizedRules, splitQuantityLimit?: number): Evaluation {
  const inner = resolveInnerFootprint(standard)
  if (!positive(inner.footprint.length) || !positive(inner.footprint.width)) return { reason: `${standard.id} 解析后的内净尺寸必须为有限正数。` }
  const footprint = footprintFor(orientation, rules, request.product.dimensions)
  const limits = gridLimits(inner.footprint, footprint, rules, request.selectionMode === 'specified-standard')
  const maxPerLayer = limits.lengthCount * limits.widthCount
  if (!maxPerLayer) return { reason: `${standard.id} ${orientation}° 平面排布不足一件。` }
  const enumeratedCapacity = maxPerLayer * installedLayerCount
  let quantity = request.selectionMode === 'specified-standard' ? request.specifiedQuantity! : enumeratedCapacity
  if (splitQuantityLimit !== undefined) {
    const weight = request.product.weightKg
    const maxPayloadQuantity = weight && standard.payloadLimit.status !== 'not-recorded'
      ? Math.floor(standard.payloadLimit.maximumKg / weight)
      : Infinity
    const limit = Math.min(splitQuantityLimit, enumeratedCapacity, maxPayloadQuantity)
    quantity = Math.floor(limit / installedLayerCount) * installedLayerCount
    if (quantity === 0) return {}
  }
  if (enumeratedCapacity < quantity) return { reason: `${standard.id} ${orientation}° ${installedLayerCount} 层容量不足指定数量。` }
  const perLayer = quantity / installedLayerCount
  if (!Number.isInteger(perLayer)) return { reason: `${standard.id} ${orientation}° ${installedLayerCount} 层无法均分指定数量。` }
  const interlayerCount = Math.max(0, installedLayerCount - 1)
  const stackHeight = installedLayerCount * request.product.dimensions.height + interlayerCount * (rules.horizontalBoardThickness + rules.interlayerSupportHeight)
  const theoreticalOuterHeight = normalizeGeometry(rules.palletBaseHeight + stackHeight + rules.topCushion + rules.topClearance + rules.lidStructureHeight)
  const outerHeight = request.heightMode === 'manual' ? request.manualOuterHeight! : ceilFifty(theoreticalOuterHeight)
  if (outerHeight < 400) return { reason: `${standard.id} 手动外高低于最小 400 mm。` }
  if (request.heightMode === 'manual' && Math.abs(outerHeight / 50 - Math.round(outerHeight / 50)) > 1e-9) return { reason: `${standard.id} 手动外高不符合加工档位。` }
  if (outerHeight + 1e-9 < theoreticalOuterHeight) return { reason: `${standard.id} 外高不足以容纳 ${installedLayerCount} 层产品。` }
  if (outerHeight > standard.heightRules.maxOuterHeight && standard.heightRules.maxOuterHeightStatus === 'confirmed') return { reason: `${standard.id} 推荐外高 ${outerHeight} mm 超过已确认最大外高 ${standard.heightRules.maxOuterHeight} mm。` }

  const selected = selectGrid(footprint, rules, perLayer, limits)
  if (!selected) return { reason: `${standard.id} ${orientation}° 平面排布不足一件。` }
  const remainingSpace = {
    length: normalizeGeometry(inner.footprint.length - selected.used.length),
    width: normalizeGeometry(inner.footprint.width - selected.used.width),
  }
  const installedPlacements = placements(footprint, rules, orientation, request.product.dimensions.height, installedLayerCount, perLayer, selected.lengthCount, {
    length: remainingSpace.length / 2,
    width: remainingSpace.width / 2,
  })
  const installedFixingDevices = fixingDevices(installedPlacements, footprint)
  const partitions = partitionInstances(inner.footprint, footprint, rules, request.product.dimensions.height, installedPlacements, interlayerCount)
  if (partitions.some((partition) => partition.kind === 'vertical-A' && (!partition.dimensions || partition.dimensions.width <= 0))
    || partitions.some((partition) => partition.kind === 'vertical-B' && (!partition.dimensions || partition.dimensions.length <= 0))) {
    return { reason: `${standard.id} 竖向隔板安装间隙超过可安装跨度。` }
  }
  const vertical = verticalBoards(partitions, inner.footprint, request.product.dimensions.height, rules)
  const verticalInstalled = vertical.some((board) => board.quantity > 0)
  const horizontalState: BoardBoxCheckState = rules.horizontalBoardThickness > 0 && Boolean(rules.horizontalBoardMaterial) ? 'pass' : 'pending'
  const checks: BoardBoxCheck[] = [
    check('geometry', '平面几何', 'pass'),
    check('height', '外高与层数', 'pass'),
    outerHeight > standard.heightRules.maxOuterHeight ? check('outer-height-confirmation', '围板箱外高', 'pending', `推荐外高 ${outerHeight} mm 超过临时上限 ${standard.heightRules.maxOuterHeight} mm，待工程确认。`) : check('outer-height-confirmation', '围板箱外高', 'pass'),
    check('inner-footprint', '内净尺寸来源', inner.state, inner.warning),
  ]
  const payload = request.product.weightKg === undefined
    ? check('payload', '承载校核', 'pending', '未输入单件重量。')
    : standard.payloadLimit.status === 'not-recorded'
      ? check('payload', '承载校核', 'pending', '规格库明确标记为未记录最大载荷。')
      : request.product.weightKg * quantity <= standard.payloadLimit.maximumKg
        ? check('payload', '承载校核', 'pass')
        : check('payload', '承载校核', 'fail', '实际总重量超过规格载荷上限。')
  if (payload.state === 'fail') return { reason: `${standard.id} 实际总重量超过规格载荷上限。` }
  checks.push(payload)
  if (interlayerCount > 0) {
    const structureReady = rules.horizontalBoardThickness > 0 && rules.interlayerSupportHeight > 0
    checks.push(check('interlayer-structure', '层间隔板与支撑结构', structureReady ? 'pass' : 'pending', structureReady ? undefined : '多层装载缺少已定义的隔板厚度或层间支撑高度。'))
    checks.push(check('horizontal-board', '水平隔板材料/厚度', horizontalState, horizontalState === 'pending' ? '厚度为零或材料未知。' : undefined))
    checks.push(check('interlayer-bearing', '层间承载批准', rules.interlayerBearingApproved ? 'pass' : 'pending', rules.interlayerBearingApproved ? undefined : '多层层间承载方案尚未批准。'))
  }
  if (verticalInstalled) checks.push(check('vertical-board', '竖向隔板材料/厚度', vertical.every((board) => board.thicknessState === 'pass') ? 'pass' : 'pending', '隔板材料、厚度或安装需工程确认。'))
  checks.push(check('lid-fixation', '顶盖与固定方式', rules.lidFixationApproved ? 'pass' : 'pending', rules.lidFixationApproved ? undefined : '顶盖与捆扎固定方式尚未批准。'))
  checks.push(check('special-protection', '特殊部件防护', rules.specialPartProtectionApproved ? 'pass' : 'pending', rules.specialPartProtectionApproved ? undefined : '特殊部件及突出物防护尚未批准。'))
  if (hasDemoProvenance(request)) checks.push(check('demo-provenance', '演示参数来源', 'pending', '演示假设不能作为工程批准依据。'))

  const horizontalBoard = {
    length: inner.footprint.length,
    width: inner.footprint.width,
    quantity: interlayerCount,
    thickness: rules.horizontalBoardThickness,
    material: rules.horizontalBoardMaterial,
    thicknessState: interlayerCount === 0 ? 'pass' as const : horizontalState,
  }
  const allPass = checks.every((item) => item.state === 'pass')
  return {
    candidate: {
      id: `${standard.id}-${orientation}deg-${installedLayerCount}installedL-${quantity}Q`, standard,
      outerDimensions: { ...standard.outerFootprint, height: outerHeight },
      innerDimensions: undefined, resolvedInnerFootprint: { ...inner.footprint }, innerDimensionsState: inner.state,
      quantity, capacity: selected.lengthCount * selected.widthCount * installedLayerCount, singleBoxCapacity: maxPerLayer * maximumLayerCount(standard, rules), perLayer, grid: { lengthCount: selected.lengthCount, widthCount: selected.widthCount },
      installedLayerCount, orientation, palletBaseHeight: rules.palletBaseHeight, theoreticalOuterHeight,
      remainingSpace,
      usedSpace: { ...selected.used, height: normalizeGeometry(stackHeight) },
      remainingSpacePosition: { length: normalizeGeometry(selected.used.length + remainingSpace.length / 2), width: normalizeGeometry(selected.used.width + remainingSpace.width / 2), height: 0 },
      actualGaps: { length: selected.lengthCount > 1 ? footprint.lengthEnd + footprint.lengthStart + footprint.partitionThickness : 0, width: selected.widthCount > 1 ? footprint.widthEnd + footprint.widthStart + footprint.partitionThickness : 0 },
      placements: installedPlacements,
      fixingDevices: installedFixingDevices,
      partitions,
      horizontalBoard, verticalBoards: vertical, bom: bom(installedLayerCount, interlayerCount, vertical, installedFixingDevices.length),
      checks, warnings: inner.warning ? [inner.warning] : [], engineeringStatus: allPass ? '工程验证通过' : '几何预选，工程待验证',
    },
  }
}

function sortCandidates(candidates: BoardBoxCandidate[], request: SupportedRequest): void {
  candidates.sort((left, right) => {
    const leftVolume = left.outerDimensions.length * left.outerDimensions.width * left.outerDimensions.height / left.quantity
    const rightVolume = right.outerDimensions.length * right.outerDimensions.width * right.outerDimensions.height / right.quantity
    return right.quantity - left.quantity || leftVolume - rightVolume || left.outerDimensions.height - right.outerDimensions.height
      || (left.standard.id === request.advanced?.preferredStandardId ? -1 : 0) || (right.standard.id === request.advanced?.preferredStandardId ? 1 : 0)
  })
}

function splitAdviceFor(request: SupportedRequest, standards: readonly BoardBoxStandard[], rules: NormalizedRules): BoardBoxResult['splitAdvice'] {
  if (request.selectionMode !== 'specified-standard') return undefined
  const largestBox = (limit: number) => {
    let largest = 0
    for (const standard of standards) {
      const maxLayers = maximumLayerCount(standard, rules)
      for (const orientation of [0, 90] as const) for (let layers = 1; layers <= maxLayers; layers += 1) {
        const { candidate } = evaluate(standard, orientation, layers, request, rules, limit)
        if (candidate) largest = Math.max(largest, candidate.quantity)
      }
    }
    return largest
  }
  const totalQuantity = request.specifiedQuantity!
  const perBoxCapacity = largestBox(Infinity)
  if (!perBoxCapacity) return undefined
  const boxQuantities: number[] = []
  let remaining = totalQuantity
  while (remaining > 0) {
    const quantity = remaining >= perBoxCapacity ? perBoxCapacity : largestBox(remaining)
    if (!quantity) return undefined
    const fullBoxes = Math.floor(remaining / quantity)
    for (let box = 0; box < fullBoxes; box += 1) boxQuantities.push(quantity)
    remaining %= quantity
  }
  return { required: true, totalQuantity, perBoxCapacity, boxQuantities }
}

/** Pure V2 board-box candidate search; it does not mutate catalog or request data. */
export function calculateBoardBox(request: SupportedRequest): BoardBoxResult {
  const catalog = request.catalog ?? activeBoardBoxStandards
  const validationErrors = validate(request, catalog)
  if (validationErrors.length) return {
    request: request as BoardBoxRequest, recommendedCandidate: undefined, candidates: [],
    checks: validationErrors.map((error) => check('validation', '输入校验', 'fail', error)), calculationState: 'fail', validationErrors, rejectedReasons: [],
  }
  const rules = normalizeRules(request.rules)
  if (!rules) return {
    request: request as BoardBoxRequest, recommendedCandidate: undefined, candidates: [],
    checks: [check('validation', '输入校验', 'fail', '包装规则必须为 V2 规则对象。')], calculationState: 'fail', validationErrors: ['包装规则必须为 V2 规则对象。'], rejectedReasons: [],
  }
  const allowedIds = request.advanced?.allowedStandardIds
  const standards = catalog.filter((item) => item.active)
    .filter((item) => !allowedIds || allowedIds.includes(item.id))
    .filter((item) => request.advanced?.allowEstimatedInnerFootprints !== false || item.innerFootprintStatus === 'measured')
  const candidates: BoardBoxCandidate[] = []
  const rejectedReasons: string[] = []
  for (const standard of standards) {
    const maxLayers = maximumLayerCount(standard, rules)
    for (const orientation of [0, 90] as const) for (let layers = 1; layers <= maxLayers; layers += 1) {
      const evaluation = evaluate(standard, orientation, layers, request, rules)
      if (evaluation.candidate) candidates.push(evaluation.candidate)
      if (evaluation.reason) rejectedReasons.push(evaluation.reason)
    }
  }
  const unique = [...new Map(candidates.map((candidate) => [candidate.id, candidate])).values()]
  sortCandidates(unique, request)
  const recommendedCandidate = unique[0]
  const splitAdvice = recommendedCandidate ? undefined : splitAdviceFor(request, standards, rules)
  return {
    request: request as BoardBoxRequest, recommendedCandidate, candidates: unique,
    checks: recommendedCandidate?.checks ?? [check('feasibility', '候选可行性', 'fail', '没有符合硬约束的候选。')],
    calculationState: recommendedCandidate ? (recommendedCandidate.engineeringStatus === '工程验证通过' ? 'pass' : 'pending') : 'fail',
    validationErrors: [], rejectedReasons, splitAdvice,
  }
}
