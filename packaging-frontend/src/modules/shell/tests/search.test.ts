import { describe, expect, it } from 'vitest'
import { defaultPackingRequest } from '../domain/defaults'
import { calculatePacking, deduplicateCandidates, rankCandidates, selectRepresentativeCandidates } from '../engine/search'

const request = {
  ...defaultPackingRequest,
  product: { id: 'original shell', length: 1085, width: 548.1, height: 296.8 },
  packingMode: 'specified' as const,
  specifiedQuantity: 2,
}

describe('packing search and ranking', () => {
  it('counts an exact fractional height fit as three layers', () => {
    const result = calculatePacking({
      ...request,
      product: { id: 'fractional side-standing height', length: 100, width: 1.25, height: 60 },
      specifiedQuantity: 3,
      gaps: { front: 0, back: 0, left: 0, right: 0, top: 1.25, bottom: 0 },
      constraints: { ...request.constraints, maxHeight: 5, maxLayers: 3 },
      cartonStructure: { ...request.cartonStructure, boardThickness: 0 },
    })

    expect(result.otherCandidates.some((candidate) => candidate.layerCount === 3 && candidate.outerDimensions.height === 5)).toBe(true)
  })

  it('generates a two-piece LWH candidate with directional wall reserves only', () => {
    const result = calculatePacking(request)
    const candidate = result.otherCandidates.find((item) => item.orientation.id === 'LWH+' && item.grid.columns === 1 && item.grid.rows === 2 && item.grid.layers === 1)

    expect(candidate?.innerDimensions).toEqual({ length: 1095, width: 1130, height: 350 })
    expect(candidate?.outerDimensions).toEqual({ length: 1110, width: 1145, height: 360 })
  })

  it('rounds the six-piece LHW carton body up to 5 mm while retaining bottom thickness', () => {
    const candidate = calculatePacking({ ...request, specifiedQuantity: 6 }).otherCandidates.find((item) =>
      item.orientation.id === 'LHW+' && item.grid.columns === 1 && item.grid.rows === 6 && item.grid.layers === 1)

    expect(candidate?.innerDimensions).toEqual({ length: 1095, width: 1815, height: 600 })
    expect(candidate?.outerDimensions).toEqual({ length: 1110, width: 1830, height: 610 })

    const limited = calculatePacking({
      ...request, specifiedQuantity: 6, constraints: { ...request.constraints, maxHeight: 609.9 },
    })
    expect(limited.otherCandidates.some((item) =>
      item.orientation.id === 'LHW+' && item.grid.columns === 1 && item.grid.rows === 6 && item.grid.layers === 1)).toBe(false)
  })

  it('adds only the bottom effective thickness to the carton-body height', () => {
    const base = calculatePacking(request).otherCandidates.find((item) => item.orientation.id === 'LWH+' && item.grid.columns === 1 && item.grid.rows === 2 && item.grid.layers === 1)
    const thicker = calculatePacking({ ...request, cartonStructure: { ...request.cartonStructure, boardThickness: 15 } }).otherCandidates.find((item) => item.orientation.id === 'LWH+' && item.grid.columns === 1 && item.grid.rows === 2 && item.grid.layers === 1)

    expect(thicker?.innerDimensions).toEqual(base?.innerDimensions)
    expect(thicker!.outerDimensions.length - thicker!.innerDimensions.length).toBe(30)
    expect(thicker!.outerDimensions.width - thicker!.innerDimensions.width).toBe(30)
    expect(thicker!.outerDimensions.height - thicker!.innerDimensions.height).toBe(15)
  })

  it('creates exactly five placements for a specified five-piece plan', () => {
    const result = calculatePacking({ ...request, specifiedQuantity: 5 })
    expect(result.otherCandidates.length).toBeGreaterThan(0)
    for (const candidate of result.otherCandidates) {
      expect(candidate.placements).toHaveLength(5)
      expect(candidate.layerCount).toBe(1)
    }
  })

  it('repeats the same actual count per layer in automatic search', () => {
    const result = calculatePacking({ ...request, packingMode: 'automatic' })
    expect(result.otherCandidates.some((candidate) => candidate.layerCount > 1)).toBe(true)
    for (const candidate of result.otherCandidates) {
      for (let layer = 0; layer < candidate.layerCount; layer += 1) {
        expect(candidate.placements.filter((placement) => placement.layerIndex === layer)).toHaveLength(candidate.quantity / candidate.layerCount)
      }
    }
  })

  it('never searches an MIA candidate with its original longest edge on carton Z', () => {
    const result = calculatePacking({ ...request, specifiedQuantity: 1 })

    expect(result.otherCandidates.some((candidate) => ['WHL+', 'HWL+'].includes(candidate.orientation.id))).toBe(false)
    expect(result.otherCandidates.every((candidate) => candidate.constraintResults.longestEdgeHorizontal)).toBe(true)
  })

  it.each(['specified', 'automatic'] as const)('excludes directly stacked flat shells in %s search', (packingMode) => {
    const result = calculatePacking({ ...request, packingMode, specifiedQuantity: 6 })

    expect(result.otherCandidates.some((item) => item.quantity === 6 && item.orientation.id === 'LHW+' && item.layerCount === 1)).toBe(true)
    const flatStacks = result.otherCandidates.filter((item) =>
      ['LWH+', 'WLH+'].includes(item.orientation.id) && item.layerCount > 1)
    expect(flatStacks.map((item) => `${item.orientation.id} ${item.layerCount}`)).toEqual([])
  })

  it('explains why no plan fits when the requested count requires stacking flat shells', () => {
    const result = calculatePacking({
      ...request,
      specifiedQuantity: 3,
      constraints: { ...request.constraints, maxLongSide: 1150, maxShortSide: 650, maxHeight: 960 },
    })

    expect(result.otherCandidates).toHaveLength(0)
    expect(result.rejectedSummary).toContain('平放壳体仅允许单层装载。')
  })

  it('reports no candidate when all product dimensions are tied for longest', () => {
    const result = calculatePacking({
      ...request,
      product: { id: 'cube', length: 300, width: 300, height: 300 },
      specifiedQuantity: 1,
    })

    expect(result.otherCandidates).toHaveLength(0)
    expect(result.rejectedSummary.join(' ')).toContain('最长边必须水平摆放')
  })

  it('retains distinct allowed directional identifiers when equal horizontal dimensions share geometry', () => {
    const result = calculatePacking({ ...request, product: { id: 'equal', length: 300, width: 300, height: 200 }, specifiedQuantity: 1 })
    expect(new Set(result.otherCandidates.map((candidate) => candidate.orientation.id))).toEqual(new Set(['LWH+', 'WLH+']))
  })

  it('recalculates carton-coordinate height when top clearance changes', () => {
    const first = calculatePacking(request).otherCandidates.find((candidate) => candidate.orientation.id === 'LHW+' && candidate.grid.columns === 1 && candidate.grid.rows === 2 && candidate.layerCount === 1)
    const changed = calculatePacking({ ...request, gaps: { ...request.gaps, top: 60 } }).otherCandidates.find((candidate) => candidate.orientation.id === 'LHW+' && candidate.grid.columns === 1 && candidate.grid.rows === 2 && candidate.layerCount === 1)
    expect(changed!.innerDimensions.height - first!.innerDimensions.height).toBe(30)
    expect(changed!.outerDimensions.height - first!.outerDimensions.height).toBe(30)
  })

  it('marks multi-layer layouts as engineering pending and detects support needs', () => {
    const result = calculatePacking({ ...request, specifiedQuantity: 6 })
    const layered = result.otherCandidates.find((candidate) => candidate.layerCount === 2)
    expect(layered?.engineeringStatus).toBe('几何可行，工程待验证')
  })

  it('marks every candidate as a carton-body-only preliminary design', () => {
    const candidate = calculatePacking(request).recommendedCandidate
    expect(candidate?.warnings.join(' ')).toContain('无盖纸箱箱身初步设计结果')
  })

  it('rejects outer long and short sides at their strict limits', () => {
    const result = calculatePacking({ ...request, product: { id: 'large', length: 1985, width: 1185, height: 100 }, specifiedQuantity: 1 })
    expect(result.otherCandidates).toHaveLength(0)
  })

  it('accepts an outer height exactly at the inclusive height limit', () => {
    const result = calculatePacking({ ...request, product: { id: 'height-edge', length: 200, width: 150, height: 120 }, specifiedQuantity: 1, constraints: { ...request.constraints, maxHeight: 180 } })
    expect(result.otherCandidates.some((candidate) => candidate.outerDimensions.height === 180)).toBe(true)
  })

  it('does not merge same-size cartons with different placements', () => {
    const result = calculatePacking({ ...request, specifiedQuantity: 2 })
    const first = result.otherCandidates[0]!
    expect(deduplicateCandidates([first, { ...first, placements: [...first.placements].reverse() }])).toHaveLength(2)
  })

  it('never returns NaN and keeps ordering stable when metrics tie', () => {
    const candidates = calculatePacking(request).otherCandidates.slice(0, 2).map((candidate) => ({ ...candidate, utilization: 50, unitOuterVolume: 1, quantity: 2 }))
    const first = rankCandidates(candidates).map((item) => item.id)
    const second = rankCandidates(candidates).map((item) => item.id)
    expect(first).toEqual(second)
    expect(candidates.every((candidate) => Number.isFinite(candidate.evaluationScore))).toBe(true)
  })

  it('uses the configured evaluation weights without producing NaN', () => {
    const candidates = calculatePacking({ ...request, packingMode: 'automatic', specifiedQuantity: undefined }).otherCandidates
    const ranked = rankCandidates(candidates, { quantity: 1, utilization: 0, unitVolume: 0 })
    expect(ranked[0]?.quantity).toBe(Math.max(...candidates.map((candidate) => candidate.quantity)))
    expect(ranked.every((candidate) => Number.isFinite(candidate.evaluationScore))).toBe(true)
  })

  it('does not create a quantity advantage when every specified candidate has the same quantity', () => {
    const candidates = calculatePacking(request).otherCandidates.slice(0, 2).map((candidate, index) => ({
      ...candidate,
      id: `specified-${index}`,
      quantity: 2,
      utilization: index === 0 ? 30 : 80,
      unitOuterVolume: index === 0 ? 0.5 : 0.2,
    }))

    const ranked = rankCandidates(candidates, { quantity: 1, utilization: 0, unitVolume: 0 })
    expect(ranked.every((candidate) => candidate.evaluationScore === 0)).toBe(true)
  })

  it('treats percentage and decimal evaluation weights as the same ranking', () => {
    const candidates = calculatePacking({ ...request, packingMode: 'automatic', specifiedQuantity: undefined }).otherCandidates
    const percentageOrder = rankCandidates(candidates.map((candidate) => ({ ...candidate })), { quantity: 40, utilization: 30, unitVolume: 30 }).map((candidate) => candidate.id)
    const decimalOrder = rankCandidates(candidates.map((candidate) => ({ ...candidate })), { quantity: 4, utilization: 3, unitVolume: 3 }).map((candidate) => candidate.id)

    expect(percentageOrder).toEqual(decimalOrder)
  })

  it('rejects invalid input before starting the search with a Chinese summary', () => {
    const result = calculatePacking({ ...request, product: { id: '', length: 0, width: 0, height: 0 }, specifiedQuantity: 0 })

    expect(result.recommendedCandidate).toBeUndefined()
    expect(result.otherCandidates).toHaveLength(0)
    expect(result.rejectedSummary).toEqual(expect.arrayContaining(['产品长度必须为正数。', '指定装箱数量必须为正整数。']))
    expect(result.searchedCandidates).toBe(0)
  })

  it.each(['', '   '])('generates a shell plan for a legacy request with blank product name %j', (id) => {
    const result = calculatePacking({
      ...request,
      packingMode: 'automatic',
      product: { id, length: 800, width: 600, height: 300 },
    })

    expect(result.recommendedCandidate).toBeDefined()
    expect(result.inputSnapshot.product.id).toBe('油箱壳体')
  })

  it('uses preferred height as a stable tie-breaker', () => {
    const [near, far] = calculatePacking(request).otherCandidates.slice(0, 2).map((candidate, index) => ({
      ...candidate,
      id: index === 0 ? 'near' : 'far',
      quantity: 2,
      utilization: 50,
      unitOuterVolume: 1,
      outerDimensions: { ...candidate.outerDimensions, height: index === 0 ? 900 : 1100 },
    }))
    expect(rankCandidates([far, near], { quantity: 0, utilization: 0, unitVolume: 0 }, 920)[0].id).toBe('near')
  })

  it('reports a partial recommendation when the search budget is exhausted', () => {
    const result = calculatePacking({ ...request, packingMode: 'automatic', specifiedQuantity: undefined, searchBudget: 1 })
    expect(result.searchComplete).toBe(false)
    expect(result.recommendedCandidate?.recommendationReason).toContain('已搜索范围内')
  })

  it('does not spend the search budget on candidates already outside both horizontal limits', () => {
    const result = calculatePacking({
      ...request,
      product: { id: 'budget-pruning', length: 1300, width: 500, height: 100 },
      packingMode: 'automatic', specifiedQuantity: undefined, searchBudget: 4,
      constraints: { ...request.constraints, maxLayers: 1 },
    })
    expect(result.otherCandidates.some((candidate) => candidate.orientation.id === 'LHW+')).toBe(true)
  })

  it('keeps representative automatic candidates across feasible quantities', () => {
    const result = calculatePacking({ ...request, packingMode: 'automatic', specifiedQuantity: undefined })
    const representedQuantities = new Set(result.representativeCandidates.map((candidate) => candidate.quantity))
    expect(representedQuantities.size).toBeGreaterThan(1)
    expect(representedQuantities.has(1)).toBe(true)
  })

  it('removes dominated candidates while retaining a representative for each quantity', () => {
    const base = calculatePacking(request).otherCandidates[0]
    const strong = { ...base, id: 'strong', quantity: 2, utilization: 80, unitOuterVolume: 1 }
    const weak = { ...base, id: 'weak', quantity: 2, utilization: 20, unitOuterVolume: 2 }
    const lowerCount = { ...base, id: 'lower-count', quantity: 1, utilization: 90, unitOuterVolume: 0.8 }
    const selected = selectRepresentativeCandidates(rankCandidates([weak, lowerCount, strong]))
    expect(selected.map((candidate) => candidate.id)).toContain('strong')
    expect(selected.map((candidate) => candidate.id)).toContain('lower-count')
    expect(selected.map((candidate) => candidate.id)).not.toContain('weak')
  })

  it('does not invent a weight conclusion when product weight is missing', () => {
    const result = calculatePacking({ ...request, product: { id: 'no-weight', length: 1085, width: 548.1, height: 296.8 } })
    expect(result.recommendedCandidate?.productNetWeight).toBeUndefined()
    expect(result.recommendedCandidate?.warnings.join(' ')).toContain('未提供产品重量')
  })

  it('does not treat a supplied zero weight as missing data', () => {
    const result = calculatePacking({ ...request, product: { id: 'zero-weight', length: 1085, width: 548.1, height: 296.8, weight: 0 } })
    expect(result.recommendedCandidate?.productNetWeight).toBe(0)
    expect(result.recommendedCandidate?.warnings.join(' ')).not.toContain('未提供产品重量')
  })
})
