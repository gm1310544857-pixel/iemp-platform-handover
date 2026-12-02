import type { EvaluationWeights, PackingRequest } from './types'

const finite = (value: number | undefined) => typeof value === 'number' && Number.isFinite(value)

/** Converts decimal or percentage-style positive weights to a stable unit sum. */
export function normalizeEvaluationWeights(weights: EvaluationWeights): EvaluationWeights | undefined {
  const values = Object.values(weights)
  if (!values.every(finite) || values.some((value) => value < 0)) return undefined
  const total = weights.quantity + weights.utilization + weights.unitVolume
  if (total <= 0) return undefined
  return {
    quantity: weights.quantity / total,
    utilization: weights.utilization / total,
    unitVolume: weights.unitVolume / total,
  }
}

/** Returns user-facing Chinese validation messages for a packing calculation request. */
export function validatePackingRequest(request: PackingRequest): string[] {
  const errors: string[] = []
  const { product } = request
  if (!finite(product.length) || product.length <= 0) errors.push('产品长度必须为正数。')
  if (!finite(product.width) || product.width <= 0) errors.push('产品宽度必须为正数。')
  if (!finite(product.height) || product.height <= 0) errors.push('产品高度必须为正数。')
  if (product.weight !== undefined && (!finite(product.weight) || product.weight < 0)) errors.push('单件重量必须为非负数。')
  if (Object.values(request.gaps).some((gap) => !finite(gap) || gap < 0)) errors.push('所有间隙必须为非负数。')
  const specifiedQuantity = request.specifiedQuantity
  if (request.packingMode === 'specified' && (!finite(specifiedQuantity) || !Number.isInteger(specifiedQuantity) || (specifiedQuantity ?? 0) <= 0)) {
    errors.push('指定装箱数量必须为正整数。')
  }
  const { constraints, cartonStructure } = request
  for (const [label, value] of [
    ['最长边上限', constraints.maxLongSide], ['短边上限', constraints.maxShortSide],
    ['外高上限', constraints.maxHeight], ['首选外高', constraints.preferredHeight],
  ] as const) if (!finite(value) || value <= 0) errors.push(`${label}必须为正数。`)
  if (!finite(constraints.maxLayers) || !Number.isInteger(constraints.maxLayers) || constraints.maxLayers <= 0) errors.push('最大层数必须为正整数。')
  if (!finite(request.searchBudget) || !Number.isInteger(request.searchBudget) || request.searchBudget <= 0) errors.push('搜索预算必须为正整数。')
  if (!finite(cartonStructure.boardLayerCount) || !Number.isInteger(cartonStructure.boardLayerCount) || cartonStructure.boardLayerCount <= 0) errors.push('纸板层数必须为正整数。')
  if (!finite(cartonStructure.boardThickness) || cartonStructure.boardThickness < 0) errors.push('纸板厚度必须为非负数。')
  if (cartonStructure.bottomThicknessMode === 'independent' && (!finite(cartonStructure.bottomEffectiveThickness) || (cartonStructure.bottomEffectiveThickness ?? -1) < 0)) errors.push('箱底有效厚度必须为非负数。')
  if (!normalizeEvaluationWeights(request.evaluationWeights)) errors.push('至少设置一项大于 0 的评分权重。')
  return errors
}
