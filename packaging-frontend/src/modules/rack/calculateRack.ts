import { automaticRackLimitsMessage, dimensionLabels, gapLabels, limitLabels, structureLabels, type RackDimensions, type RackRequest } from './rackRequest'
import { packagingDimensionStep } from '../measurementMath'

type RackCheck = { label: string; state: 'pass' | 'pending'; detail: string }

export type RackPlan = {
  id: string
  inner: RackDimensions
  outer: RackDimensions
  product: RackDimensions
  structure: Record<keyof RackRequest['structure'], number>
  orientation: 0 | 90
  columns: number
  rows: number
  layers: { quantity: number; y: number }[]
  quantity: number
  totalWeight?: number
  layout: { x: number; z: number; stepX: number; stepZ: number }
  checks: RackCheck[]
}

type RackResult = { plan?: RackPlan; candidates: RackPlan[]; errors: string[] }
type Axis = { product: bigint; step: bigint; reserve: bigint; frame: bigint; increment: bigint; limit?: bigint; count: bigint }
type Candidate = {
  length: Axis; width: Axis; outerLength: bigint; outerWidth: bigint; outerHeight: bigint
  columns: bigint; rows: bigint; layerCount: number; quantity: bigint; orientation: 0 | 90
}

const ceiling = (numerator: bigint, denominator: bigint) => (numerator + denominator - 1n) / denominator
const roundUp = (value: bigint, increment: bigint) => ceiling(value, increment) * increment
const min = (a: bigint, b: bigint) => a < b ? a : b

// Keep dimension arithmetic exact at inclusive decimal boundaries.
function decimalParts(value: number) {
  const [mantissa, exponent = '0'] = String(value).split('e')
  const [whole, fraction = ''] = mantissa.split('.')
  return { digits: BigInt(whole + fraction), places: fraction.length - Number(exponent) }
}

function decimalUnits(values: number[]) {
  const places = Math.max(0, ...values.map(value => decimalParts(value).places))
  return {
    from(value = 0) {
      const part = decimalParts(value)
      return part.digits * 10n ** BigInt(places - part.places)
    },
    to: (value: bigint) => Number(`${value}e-${places}`),
  }
}

function makeAxis(product: bigint, gap: bigint, reserve: bigint, frame: bigint, limit: bigint | undefined, needed: bigint, increment: bigint): Axis {
  const step = product + gap
  const roundedFrame = roundUp(frame, increment)
  const axis = { product, step, reserve, frame: roundedFrame, increment, limit }
  if (limit === undefined) return { ...axis, count: needed }
  // Both reported dimensions are multiples of the increment. The frame needs
  // a whole increment for any remainder once the inner span has been rounded.
  const available = (limit / increment) * increment - reserve - roundedFrame
  return { ...axis, count: available >= product ? (available + gap) / step : 0n }
}

function outerSpan(axis: Axis, count: bigint) {
  const innerSpan = axis.reserve + axis.product + (count - 1n) * axis.step
  return roundUp(innerSpan, axis.increment) + axis.frame
}

function bestFootprint(length: Axis, width: Axis, needed: bigint) {
  const swapped = width.count < length.count
  const [first, second] = swapped ? [width, length] : [length, width]
  let best: { columns: bigint; rows: bigint; area: bigint } | undefined
  for (let count = ceiling(needed, second.count); count <= min(first.count, needed);) {
    const other = ceiling(needed, count)
    const area = outerSpan(first, count) * outerSpan(second, other)
    if (!best || area < best.area) best = { columns: swapped ? other : count, rows: swapped ? count : other, area }
    if (other === 1n) break
    // Skip larger counts that still require the same number along the other axis.
    count = (needed - 1n) / (other - 1n) + 1n
  }
  return best!
}

function ranks(candidate: Candidate, specified: boolean) {
  const area = candidate.outerLength * candidate.outerWidth
  const volume = area * candidate.outerHeight
  return specified ? [BigInt(candidate.layerCount), volume] : [-candidate.quantity, volume, candidate.outerHeight, area]
}

function compareCandidates(a: Candidate, b: Candidate, specified: boolean) {
  const aRanks = ranks(a, specified)
  const bRanks = ranks(b, specified)
  for (let index = 0; index < aRanks.length; index++) {
    if (aRanks[index] !== bRanks[index]) return aRanks[index] < bRanks[index] ? -1 : 1
  }
  return 0
}

function automaticFootprints(columns: bigint, rows: bigint) {
  const grids = [{ columns, rows }]
  if (columns > 1n) grids.push({ columns: columns - 1n, rows })
  if (rows > 1n) grids.push({ columns, rows: rows - 1n })
  return grids
}

function validate(request: RackRequest) {
  const errors: string[] = []
  function checkMeasurements(labels: Record<string, string>, values: Record<string, number | undefined>, positive: boolean, required = false) {
    for (const [key, label] of Object.entries(labels)) {
      const value = values[key]
      const invalid = value === undefined ? required : !Number.isFinite(value) || (positive ? value <= 0 : value < 0)
      if (invalid) {
        errors.push(`${label}须${positive ? '填写大于 0 的数值（mm）' : '大于等于 0 mm'}。`)
      }
    }
  }
  checkMeasurements(dimensionLabels, request.product, true, true)
  checkMeasurements(limitLabels, request.limits, true)
  checkMeasurements(gapLabels, request.gaps, false)
  checkMeasurements(structureLabels, request.structure, false)
  const { weight } = request.product
  if (weight !== undefined && (!Number.isFinite(weight) || weight < 0)) errors.push('单件重量须大于等于 0 kg。')
  if (request.mode === 'specified') {
    const { target, layerCount } = request
    if (target === undefined || !Number.isSafeInteger(target) || target < 2) errors.push('指定数量须为整数，至少 2 件。')
    if (layerCount !== undefined && ![2, 3, 4].includes(layerCount)) errors.push('料架必须使用 2～4 层。')
    else if (target !== undefined && target >= 2 && layerCount !== undefined && target < layerCount) errors.push('指定数量少于指定层数，会出现空层。')
    else if (target !== undefined && Number.isSafeInteger(target) && target >= 2 && layerCount !== undefined && target % layerCount !== 0) {
      errors.push('指定数量无法按指定层数均分，请调整数量或层数。')
    }
  } else if (request.limits.length === undefined || request.limits.width === undefined) {
    errors.push(automaticRackLimitsMessage)
  }
  return errors
}

export function calculateRack(request: RackRequest): RackResult {
  const errors = validate(request)
  if (errors.length) return { errors, candidates: [] }

  const { product, limits, gaps, structure } = request
  const gapValues = (Object.keys(gapLabels) as (keyof RackRequest['gaps'])[]).map(key => gaps[key])
  const values = [...Object.values(product), ...Object.values(limits), ...Object.values(structure), ...gapValues]
    .filter((value): value is number => value !== undefined)
  const { from: u, to: mm } = decimalUnits(values)
  const increment = u(packagingDimensionStep)
  const height = u(product.height)
  const interlayer = u(gaps.betweenLayers) + u(structure.shelf)
  const firstY = u(structure.base) + u(gaps.bottom)
  const verticalFrame = roundUp(u(structure.base) + u(structure.top), increment)
  const outerHeightFor = (count: number) => {
    const innerHeight = u(gaps.bottom) + BigInt(count) * height + BigInt(count - 1) * interlayer
    return roundUp(innerHeight, increment) + verticalFrame
  }
  const orientations: (0 | 90)[] = request.orientation === 'original' ? [0] : request.orientation === 'rotated' ? [90] : product.length === product.width ? [0] : [0, 90]
  const specified = request.mode === 'specified'
  const target = specified ? BigInt(request.target!) : 0n
  const requestedLayers = specified && request.layerCount !== undefined ? [request.layerCount] : [2, 3, 4]
  const layerCounts = requestedLayers.filter(count => !specified || target % BigInt(count) === 0n)
  if (!layerCounts.length) {
    return { errors: ['指定数量无法按 2～4 层均分，请调整数量或拆分装载。'], candidates: [] }
  }
  const heightLimit = limits.height === undefined ? undefined : u(limits.height)
  const feasibleLayers = layerCounts.filter(count => heightLimit === undefined || outerHeightFor(count) <= heightLimit)
  // The fewest valid layers need the most positions per layer. An unlimited axis needs no more than that.
  const needed = target / BigInt(layerCounts[0])
  const lengthLimit = limits.length === undefined ? undefined : u(limits.length)
  const widthLimit = limits.width === undefined ? undefined : u(limits.width)
  const lengthAxis = (size: number | undefined) => makeAxis(u(size), u(gaps.alongLength), u(gaps.front) + u(gaps.back), u(structure.front) + u(structure.back), lengthLimit, needed, increment)
  const widthAxis = (size: number | undefined) => makeAxis(u(size), u(gaps.alongWidth), u(gaps.left) + u(gaps.right), u(structure.left) + u(structure.right), widthLimit, needed, increment)
  const rejectedFootprints: string[] = []
  const candidates: Candidate[] = []
  let maximum = 0n

  for (const orientation of orientations) {
    const length = lengthAxis(orientation === 0 ? product.length : product.width)
    const width = widthAxis(orientation === 0 ? product.width : product.length)
    const violations = ([[length, '长'], [width, '宽']] as const).flatMap(([axis, name]) =>
      axis.limit !== undefined && axis.count === 0n
        ? [`至少需要 ${mm(outerSpan(axis, 1n))} mm 外${name}，超过外${name}上限 ${mm(axis.limit)} mm`]
        : [])
    if (violations.length) {
      rejectedFootprints.push(`${orientation === 0 ? '原始方向' : '水平旋转 90°'}${violations.join('，')}。`)
      continue
    }
    for (const layerCount of feasibleLayers) {
      const capacity = length.count * width.count * BigInt(layerCount)
      if (capacity > maximum) maximum = capacity
      if (specified && target > capacity) continue
      const grids = specified ? [bestFootprint(length, width, target / BigInt(layerCount))] : automaticFootprints(length.count, width.count)
      for (const { columns, rows } of grids) {
        candidates.push({
          columns, rows, length, width, layerCount, orientation,
          quantity: specified ? target : columns * rows * BigInt(layerCount),
          outerLength: outerSpan(length, columns), outerWidth: outerSpan(width, rows), outerHeight: outerHeightFor(layerCount),
        })
      }
    }
  }

  if (!candidates.length) {
    if (!feasibleLayers.length) {
      const count = layerCounts[0]
      errors.push(`${count} 层至少需要 ${mm(outerHeightFor(count))} mm 外高，超过外高上限 ${limits.height} mm。`)
    }
    if (rejectedFootprints.length === orientations.length) errors.push(...rejectedFootprints)
    if (!errors.length) errors.push(`按当前尺寸、间隙、朝向和层数，最多可装 ${maximum} 件，无法装载指定的 ${target} 件。`)
    return { errors, candidates: [] }
  }

  candidates.sort((a, b) => compareCandidates(a, b, specified))
  const best = candidates[0]
  if (best.quantity > BigInt(Number.MAX_SAFE_INTEGER)) return { errors: ['装载数量超出可精确显示的范围，请检查产品尺寸及单位。'], candidates: [] }
  const weight = product.weight === undefined ? undefined : u(product.weight)
  if (weight !== undefined && !Number.isFinite(mm(weight * best.quantity))) {
    return { errors: ['产品总重量超出可显示的范围，请检查单件重量及单位。'], candidates: [] }
  }

  const missingStructure = Object.entries(structureLabels).filter(([field]) => !structure[field as keyof typeof structure]).map(([, label]) => label)
  const plans = candidates.map((candidate): RackPlan => {
    const { layerCount, length, width, columns, rows, quantity, orientation, outerLength, outerWidth, outerHeight } = candidate
    const unitsPerLayer = quantity / BigInt(layerCount)
    const layers = Array.from({ length: layerCount }, (_, index) => ({
      quantity: Number(unitsPerLayer),
      y: mm(firstY + BigInt(index) * (height + interlayer)),
    }))
    const dimensionChecks: RackCheck[] = ([
      ['length', '外部长度', outerLength], ['width', '外部宽度', outerWidth], ['height', '外部高度', outerHeight],
    ] as const).flatMap(([key, label, size]) => {
      const limit = limits[key]
      return limit === undefined ? [] : [{ label, state: 'pass', detail: `${mm(size)} / ${limit} mm` }]
    })
    const checks: RackCheck[] = [
      ...dimensionChecks,
      { label: '装载层数', state: 'pass', detail: `${layerCount} 层，每层 ${unitsPerLayer} 件` },
      { label: '产品几何重叠', state: 'pass', detail: '行列及层间步距覆盖产品包络，排列无重叠' },
      { label: '内部有效空间', state: 'pass', detail: '各层产品包络均在有效空间内' },
      missingStructure.length ? { label: '结构参数', state: 'pending', detail: `待工程确认，零值或未填项包括${missingStructure.join('、')}` }
        : { label: '结构参数', state: 'pass', detail: '已录入全部结构占用' },
    ]
    return {
      id: `${orientation}-${layerCount}-${columns}-${rows}`,
      inner: { length: mm(outerLength - length.frame), width: mm(outerWidth - width.frame), height: mm(outerHeight - verticalFrame) },
      outer: { length: mm(outerLength), width: mm(outerWidth), height: mm(outerHeight) },
      product: { length: mm(length.product), width: mm(width.product), height: mm(height) },
      structure: { front: structure.front ?? 0, back: structure.back ?? 0, left: structure.left ?? 0, right: structure.right ?? 0, base: structure.base ?? 0, shelf: structure.shelf ?? 0, top: structure.top ?? 0 },
      layout: { x: mm(u(structure.front) + u(gaps.front)), z: mm(u(structure.left) + u(gaps.left)), stepX: mm(length.step), stepZ: mm(width.step) },
      orientation, columns: Number(columns), rows: Number(rows), layers, quantity: Number(quantity), totalWeight: weight === undefined ? undefined : mm(weight * quantity), checks,
    }
  })
  return { errors, plan: plans[0], candidates: plans }
}

export function rackPlacement(plan: RackPlan, layer: number, index: number) {
  return {
    x: plan.layout.x + index % plan.columns * plan.layout.stepX,
    y: plan.layers[layer].y,
    z: plan.layout.z + Math.floor(index / plan.columns) * plan.layout.stepZ,
  }
}
