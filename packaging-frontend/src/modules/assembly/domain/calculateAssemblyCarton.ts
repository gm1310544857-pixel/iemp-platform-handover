import { assemblyClearanceLabels, defaultAssemblyCartonConfig } from './config'
import type { AssemblyCalculationResult, AssemblyCarton, AssemblyCartonConfig, AssemblyDimensions, AssemblyGaps, AssemblyProductInput } from './types'
import { roundUpPackagingDimension } from '../../measurementMath'

const rounded = (value: number) => Math.round(value * 1000) / 1000
const finite = (value: number | undefined) => typeof value === 'number' && Number.isFinite(value)

function totalClearances(gaps: AssemblyGaps): AssemblyDimensions {
  return {
    length: rounded(gaps.frontGap + gaps.rearGap),
    width: rounded(gaps.leftGap + gaps.rightGap),
    height: rounded(gaps.bottomGap + gaps.topGap),
  }
}

function dimensionsWithClearance(product: AssemblyDimensions, clearance: AssemblyDimensions): AssemblyDimensions {
  return {
    length: rounded(product.length + clearance.length),
    width: rounded(product.width + clearance.width),
    height: rounded(product.height + clearance.height),
  }
}

function validationErrors(product: AssemblyProductInput, config: AssemblyCartonConfig): string[] {
  const errors: string[] = []
  if (!finite(product.length) || product.length <= 0) errors.push('产品长度必须为正数。')
  if (!finite(product.width) || product.width <= 0) errors.push('产品宽度必须为正数。')
  if (!finite(product.height) || product.height <= 0) errors.push('产品高度必须为正数。')
  if (product.weight !== undefined && (!finite(product.weight) || product.weight < 0)) errors.push('产品重量必须为非负数。')
  for (const key of Object.keys(assemblyClearanceLabels) as (keyof AssemblyGaps)[]) {
    if (!finite(config.gaps[key]) || config.gaps[key] < 0) errors.push(`${assemblyClearanceLabels[key]}必须为非负数。`)
  }
  if (!finite(config.cartonStructure.boardThickness) || config.cartonStructure.boardThickness <= 0) errors.push('有效纸板厚度必须为正数。')
  if (!Number.isInteger(config.cartonStructure.boardLayerCount) || config.cartonStructure.boardLayerCount <= 0) errors.push('纸板层数必须为正整数。')
  return errors
}

function zeroGapDirections(gaps: AssemblyGaps): string[] {
  const entries: Array<[keyof AssemblyGaps, string]> = [
    ['frontGap', '前部'], ['rearGap', '后部'], ['leftGap', '左侧'], ['rightGap', '右侧'], ['bottomGap', '底部'], ['topGap', '顶部'],
  ]
  return entries.filter(([key]) => gaps[key] === 0).map(([, label]) => label)
}

function newReferenceCarton(required: AssemblyDimensions, config: AssemblyCartonConfig): AssemblyCarton {
  const { cartonStructure } = config
  const opposingBoardThickness = 2 * cartonStructure.boardThickness
  const innerDimensions = {
    length: roundUpPackagingDimension(required.length),
    width: roundUpPackagingDimension(required.width),
    height: roundUpPackagingDimension(required.height),
  }
  return {
    id: 'new-assembly-carton-reference',
    name: '新推荐总成纸箱',
    structure: cartonStructure.structure,
    material: `${cartonStructure.boardLayerCount}层瓦楞`,
    boardLayerCount: cartonStructure.boardLayerCount,
    innerDimensions,
    outerDimensions: {
      length: roundUpPackagingDimension(innerDimensions.length + opposingBoardThickness),
      width: roundUpPackagingDimension(innerDimensions.width + opposingBoardThickness),
      height: roundUpPackagingDimension(innerDimensions.height + opposingBoardThickness),
    },
    source: 'reference-calculation',
  }
}

/** Calculates a fixed-orientation, single-item Tank ASSY sealed-carton plan. */
export function calculateAssemblyCarton(product: AssemblyProductInput, config = defaultAssemblyCartonConfig): AssemblyCalculationResult {
  const errors = validationErrors(product, config)
  if (errors.length > 0) return { validationErrors: errors }

  const clearances = totalClearances(config.gaps)
  const requiredInnerDimensions = dimensionsWithClearance(product, clearances)
  const carton = newReferenceCarton(requiredInnerDimensions, config)
  const actualRemainingSpace = {
    length: rounded(carton.innerDimensions.length - product.length),
    width: rounded(carton.innerDimensions.width - product.width),
    height: rounded(carton.innerDimensions.height - product.height),
  }
  const extraSpaceBeyondRequirement = {
    length: rounded(carton.innerDimensions.length - requiredInnerDimensions.length),
    width: rounded(carton.innerDimensions.width - requiredInnerDimensions.width),
    height: rounded(carton.innerDimensions.height - requiredInnerDimensions.height),
  }
  const outerDimensionsValid = Object.values(carton.outerDimensions).every((value) => finite(value) && value > 0)

  return {
    validationErrors: [],
    plan: {
      type: 'new',
      orientation: 'LWH+',
      product: { ...product },
      quantityPerCarton: config.quantityPerCarton,
      gaps: { ...config.gaps },
      clearances,
      zeroGapDirections: zeroGapDirections(config.gaps),
      cartonStructure: { ...config.cartonStructure },
      requiredInnerDimensions,
      carton,
      actualRemainingSpace,
      extraSpaceBeyondRequirement,
      constraintChecks: {
        length: carton.innerDimensions.length >= requiredInnerDimensions.length,
        width: carton.innerDimensions.width >= requiredInnerDimensions.width,
        height: carton.innerDimensions.height >= requiredInnerDimensions.height,
        gaps: true,
        outerDimensions: outerDimensionsValid,
        dataComplete: true,
      },
      status: '推荐新箱：尺寸已计算，箱型结构待确认。',
      protectionStatus: '未验证',
    },
  }
}
