import type { Dimensions, EvaluationWeights, PackingCandidate, PackingRequest, PackingResult } from '../domain/types'
import { resolveCartonStructureDelta } from '../domain/cartonStructure'
import { defaultPackingRequest } from '../domain/defaults'
import { normalizeEvaluationWeights, validatePackingRequest } from '../domain/validation'
import { createGridLayout, type Grid } from './layout'
import { generateOrientations, keepsLongestEdgeHorizontal } from './orientations'
import { checkLayerSupport } from './support'
import { decimalScale, roundUpPackagingDimension } from '../../measurementMath'

const round = (value: number) => Math.round(value * 1000) / 1000
const volume = (size: Dimensions) => size.length * size.width * size.height

function dimensionsFromLayout(layout: ReturnType<typeof createGridLayout>, request: PackingRequest): Dimensions {
  const { gaps } = request
  return {
    length: roundUpPackagingDimension(round(layout.usedDimensions.length + gaps.front + gaps.back)),
    width: roundUpPackagingDimension(round(layout.usedDimensions.width + gaps.left + gaps.right)),
    height: roundUpPackagingDimension(round(layout.usedDimensions.height + gaps.bottom + gaps.top)),
  }
}

function outerDimensions(inner: Dimensions, structuralDelta: Dimensions): Dimensions {
  return {
    length: roundUpPackagingDimension(inner.length + structuralDelta.length),
    width: roundUpPackagingDimension(inner.width + structuralDelta.width),
    height: roundUpPackagingDimension(inner.height + structuralDelta.height),
  }
}

function constraintResults(outer: Dimensions, layers: number, request: PackingRequest) {
  const horizontal = [outer.length, outer.width].sort((a, b) => b - a)
  return {
    longSide: horizontal[0] < request.constraints.maxLongSide,
    shortSide: horizontal[1] < request.constraints.maxShortSide,
    height: outer.height <= request.constraints.maxHeight,
    layers: layers <= request.constraints.maxLayers,
    sameOrientation: true,
    quantity: true,
    longestEdgeHorizontal: true,
  }
}

function isFeasible(results: PackingCandidate['constraintResults']) {
  return Object.values(results).every(Boolean)
}

function maxCount(limit: number, wallStart: number, wallEnd: number, delta: number, item: number) {
  const scale = decimalScale(limit, wallStart, wallEnd, delta, item)
  const scaled = (value: number) => Math.round(value * scale)
  return Math.max(1, Math.floor((scaled(limit) - scaled(delta) - scaled(wallStart) - scaled(wallEnd)) / scaled(item)))
}

function warningsFor(candidate: Omit<PackingCandidate, 'warnings' | 'evaluationScore' | 'recommendationReason'>): string[] {
  const warnings = ['当前尺寸为无盖纸箱箱身初步设计结果；箱盖、完整包装外尺寸及实际包装强度均需人工确认。', '材料强度、限位防护、搬运与运输验证尚未完成。']
  if (candidate.needsInterlayerSupport) warnings.push('上层产品需要隔层支撑，不能仅据矩形外包络认定承载安全。')
  if (candidate.outerDimensions.height > 1000) warnings.push('外高超过 1000 mm，请评估作业与堆码操作。')
  if (Math.max(candidate.outerDimensions.length, candidate.outerDimensions.width) > 1500) warnings.push('纸箱平面尺寸较大，请评估人工搬运与物流操作。')
  if (candidate.productNetWeight !== undefined && candidate.productNetWeight >= 50) warnings.push('单箱产品净重较高，请结合项目搬运条件评估。')
  if (candidate.productNetWeight === undefined) warnings.push('未提供产品重量，未生成承载或重量结论。')
  return warnings
}

function makeCandidate(
  id: string,
  request: PackingRequest,
  orientation: PackingCandidate['orientation'],
  perLayer: number,
  grid: Grid,
  structuralDelta: Dimensions,
  cartonStructureStatus: NonNullable<PackingCandidate['cartonStructureStatus']>,
): PackingCandidate {
  const layout = createGridLayout(orientation, perLayer, grid, request.gaps)
  const quantity = layout.placements.length
  const innerDimensions = dimensionsFromLayout(layout, request)
  const outer = outerDimensions(innerDimensions, structuralDelta)
  const constraint = constraintResults(outer, layout.layerCount, request)
  const support = checkLayerSupport(layout.placements)
  const productVolume = orientation.sizeX * orientation.sizeY * orientation.sizeZ * quantity
  const productNetWeight = request.product.weight === undefined ? undefined : round(request.product.weight * quantity)
  const base = {
    id, quantity, orientation, placements: layout.placements, layerCount: layout.layerCount, grid,
    innerDimensions, outerDimensions: outer,
    utilization: round(productVolume / volume(innerDimensions) * 100),
    unitOuterVolume: round(volume(outer) / quantity / 1_000_000_000), productNetWeight, gaps: request.gaps,
    constraintResults: constraint, needsInterlayerSupport: support.needsInterlayerSupport,
    cartonStructureStatus,
    engineeringStatus: '几何可行，工程待验证',
  }
  return { ...base, warnings: warningsFor(base), evaluationScore: 0, recommendationReason: '' }
}

export function deduplicateCandidates(candidates: PackingCandidate[]): PackingCandidate[] {
  const unique = new Map<string, PackingCandidate>()
  for (const candidate of candidates) {
    const key = JSON.stringify({
      quantity: candidate.quantity, orientation: candidate.orientation.id, placements: candidate.placements,
      layerCount: candidate.layerCount, inner: candidate.innerDimensions, outer: candidate.outerDimensions, gaps: candidate.gaps,
    })
    if (!unique.has(key)) unique.set(key, candidate)
  }
  return [...unique.values()]
}

const normalized = (value: number, min: number, max: number) => max === min ? 1 : (value - min) / (max - min)

export function rankCandidates(
  candidates: PackingCandidate[],
  weights: EvaluationWeights = { quantity: 0.4, utilization: 0.3, unitVolume: 0.3 },
  preferredHeight?: number,
): PackingCandidate[] {
  if (!candidates.length) return []
  const normalizedWeights = normalizeEvaluationWeights(weights) ?? { quantity: 0, utilization: 0, unitVolume: 0 }
  const quantities = candidates.map((item) => item.quantity)
  const utilizations = candidates.map((item) => item.utilization)
  const unitVolumes = candidates.map((item) => item.unitOuterVolume)
  const minQuantity = Math.min(...quantities); const maxQuantity = Math.max(...quantities)
  const minUtilization = Math.min(...utilizations); const maxUtilization = Math.max(...utilizations)
  const minUnitVolume = Math.min(...unitVolumes); const maxUnitVolume = Math.max(...unitVolumes)
  const activeWeights = {
    quantity: minQuantity === maxQuantity ? 0 : normalizedWeights.quantity,
    utilization: minUtilization === maxUtilization ? 0 : normalizedWeights.utilization,
    unitVolume: minUnitVolume === maxUnitVolume ? 0 : normalizedWeights.unitVolume,
  }
  const activeWeightTotal = activeWeights.quantity + activeWeights.utilization + activeWeights.unitVolume
  const scoreWeights = activeWeightTotal === 0
    ? activeWeights
    : {
      quantity: activeWeights.quantity / activeWeightTotal,
      utilization: activeWeights.utilization / activeWeightTotal,
      unitVolume: activeWeights.unitVolume / activeWeightTotal,
    }
  for (const candidate of candidates) {
    candidate.evaluationScore = round(
      normalized(candidate.quantity, minQuantity, maxQuantity) * scoreWeights.quantity
      + normalized(candidate.utilization, minUtilization, maxUtilization) * scoreWeights.utilization
      + (1 - normalized(candidate.unitOuterVolume, minUnitVolume, maxUnitVolume)) * scoreWeights.unitVolume,
    )
    candidate.recommendationReason = `装箱数量 ${candidate.quantity} 件、理论矩形包络利用率 ${candidate.utilization.toFixed(1)}%、单件箱身体积（不含盖）${candidate.unitOuterVolume.toFixed(3)} m³。`
  }
  return [...candidates].sort((a, b) => b.evaluationScore - a.evaluationScore
    || a.unitOuterVolume - b.unitOuterVolume || b.utilization - a.utilization
    || (preferredHeight === undefined ? 0 : Math.abs(a.outerDimensions.height - preferredHeight) - Math.abs(b.outerDimensions.height - preferredHeight))
    || a.outerDimensions.height - b.outerDimensions.height || a.id.localeCompare(b.id))
}

function dominates(left: PackingCandidate, right: PackingCandidate) {
  const noWorse = left.quantity >= right.quantity
    && left.utilization >= right.utilization
    && left.unitOuterVolume <= right.unitOuterVolume
  const strictlyBetter = left.quantity > right.quantity
    || left.utilization > right.utilization
    || left.unitOuterVolume < right.unitOuterVolume
  return noWorse && strictlyBetter
}

/**
 * Keep the Pareto front, then add the highest-ranked candidate for every
 * quantity. This avoids hiding a practical lower-count alternative when a
 * high-count candidate happens to score best overall.
 */
export function selectRepresentativeCandidates(ranked: PackingCandidate[]): PackingCandidate[] {
  const paretoIds = new Set(ranked.filter((candidate) => !ranked.some((other) => other.id !== candidate.id && dominates(other, candidate))).map((candidate) => candidate.id))
  const perQuantity = new Map<number, PackingCandidate>()
  for (const candidate of ranked) if (!perQuantity.has(candidate.quantity)) perQuantity.set(candidate.quantity, candidate)
  const includedIds = new Set([...paretoIds, ...[...perQuantity.values()].map((candidate) => candidate.id)])
  return ranked.filter((candidate) => includedIds.has(candidate.id))
}

export function calculatePacking(input: PackingRequest): PackingResult {
  const request = input.product.id?.trim()
    ? input
    : { ...input, product: { ...input.product, id: defaultPackingRequest.product.id } }
  const validationErrors = validatePackingRequest(request)
  if (validationErrors.length) {
    return {
      recommendedCandidate: undefined, otherCandidates: [], representativeCandidates: [],
      rejectedSummary: validationErrors,
      searchComplete: true, searchedCandidates: 0, feasibleCandidates: 0,
      calculationTimestamp: new Date().toISOString(), inputSnapshot: request,
    }
  }
  const candidates: PackingCandidate[] = []
  const rejected = new Set<string>()
  let searchedCandidates = 0
  let truncated = false
  let identifier = 1
  const cartonStructureStatus = resolveCartonStructureDelta(request.cartonStructure)
  const structuralDelta = cartonStructureStatus.delta
  const orientations = generateOrientations(request.product)
  const allowedOrientations = orientations.filter((orientation) => keepsLongestEdgeHorizontal(orientation, request.product))
  if (allowedOrientations.length !== orientations.length) {
    rejected.add(`最长边必须水平摆放，已排除 ${orientations.length - allowedOrientations.length} 个朝向。`)
  }
  outer: for (const orientation of allowedOrientations) {
    const maxColumns = maxCount(request.constraints.maxLongSide, request.gaps.front, request.gaps.back, structuralDelta.length, orientation.sizeX)
    const maxRows = maxCount(request.constraints.maxLongSide, request.gaps.left, request.gaps.right, structuralDelta.width, orientation.sizeY)
    const geometricMaxLayers = Math.min(request.constraints.maxLayers, maxCount(request.constraints.maxHeight, request.gaps.bottom, request.gaps.top, structuralDelta.height, orientation.sizeZ))
    const maxLayers = orientation.verticalProductAxis === 'height' ? 1 : geometricMaxLayers
    if (maxLayers < geometricMaxLayers) rejected.add('平放壳体仅允许单层装载。')
    for (let columns = 1; columns <= maxColumns; columns += 1) for (let rows = 1; rows <= maxRows; rows += 1) for (let layers = 1; layers <= maxLayers; layers += 1) {
      const minPerLayer = Math.max(columns, (rows - 1) * columns + 1)
      const maxPerLayer = columns * rows
      const targetPerLayer = request.packingMode === 'specified' ? request.specifiedQuantity! / layers : undefined
      if (targetPerLayer !== undefined && (!Number.isInteger(targetPerLayer) || targetPerLayer < minPerLayer || targetPerLayer > maxPerLayer)) continue
      for (let perLayer = targetPerLayer ?? minPerLayer; perLayer <= (targetPerLayer ?? maxPerLayer); perLayer += 1) {
        const candidate = makeCandidate(`S${String(identifier++).padStart(4, '0')}`, request, orientation, perLayer, { columns, rows, layers }, structuralDelta, cartonStructureStatus)
        if (!isFeasible(candidate.constraintResults)) {
          rejected.add('存在候选方案超过外部长边、短边或高度限制。')
          continue
        }
        if (searchedCandidates >= request.searchBudget) { truncated = true; break outer }
        searchedCandidates += 1
        candidates.push(candidate)
      }
    }
  }
  const uniqueCandidates = deduplicateCandidates(candidates)
  const ranked = rankCandidates(uniqueCandidates, request.evaluationWeights, request.constraints.preferredHeight)
  const representatives = selectRepresentativeCandidates(ranked)
  if (!representatives.length && request.packingMode === 'specified') {
    rejected.add('指定件数无法在当前约束下等量分层装箱，请调整数量或拆分装箱。')
  }
  const completed = !truncated
  for (const candidate of ranked) if (!completed) candidate.recommendationReason = `已搜索范围内的推荐方案；${candidate.recommendationReason}`
  return {
    recommendedCandidate: representatives[0], otherCandidates: ranked, representativeCandidates: representatives, rejectedSummary: [...rejected], searchComplete: completed,
    searchedCandidates, feasibleCandidates: uniqueCandidates.length, searchLimitReason: truncated ? `搜索达到 ${request.searchBudget} 个候选的预算上限。` : undefined,
    calculationTimestamp: new Date().toISOString(), inputSnapshot: request,
  }
}
