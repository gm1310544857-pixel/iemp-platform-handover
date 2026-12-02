import { describe, expect, it } from 'vitest'
import { calculateBoardBox } from '../engine/calculateBoardBox'
import { activeBoardBoxStandards, defaultBoardBoxRules, ko11DemoProduct } from '../domain/config'
import type { BoardBoxRequest, BoardBoxRules } from '../domain/types'

const v2Rules = (overrides: Partial<BoardBoxRules> = {}): BoardBoxRules => ({
  ...defaultBoardBoxRules,
  fixingLengthStart: 20,
  fixingLengthEnd: 20,
  fixingWidthStart: 20,
  fixingWidthEnd: 20,
  wallInstallMarginLength: 0,
  wallInstallMarginWidth: 0,
  verticalPartitionsEnabled: true,
  verticalBoardThickness: 5,
  verticalInstallationGap: 5,
  verticalExtraHeight: 0,
  palletBaseHeight: 120,
  horizontalBoardThickness: 0,
  interlayerSupportHeight: 0,
  topCushion: 0,
  topClearance: 0,
  lidStructureHeight: 0,
  interlayerBearingApproved: false,
  lidFixationApproved: false,
  specialPartProtectionApproved: false,
  searchLayerLimit: 3,
  ...overrides,
})

const request = (overrides: Partial<BoardBoxRequest> = {}): BoardBoxRequest => ({
  product: ko11DemoProduct,
  selectionMode: 'specified-standard',
  specifiedQuantity: 1,
  heightMode: 'automatic',
  rules: v2Rules(),
  ...overrides,
})

describe('calculateBoardBox V2 fixed-footprint geometry', () => {
  it('uses V2 fixings and partition thickness for the KO11 WB-05 orientation grids', () => {
    const result = calculateBoardBox(request({ selectionMode: 'automatic', catalog: [activeBoardBoxStandards.find((item) => item.id === 'WB-05')!] }))
    const zero = result.candidates.find((candidate) => candidate.orientation === 0)
    const ninety = result.candidates.find((candidate) => candidate.orientation === 90)

    expect(zero?.perLayer).toBe(1)
    expect(ninety).toMatchObject({
      perLayer: 2,
      grid: { lengthCount: 2, widthCount: 1 },
      usedSpace: { length: 1135, width: 1016 },
      remainingSpace: { length: 155, width: 74 },
      remainingSpacePosition: { length: 1212.5, width: 1053 },
    })
  })

  it('centers KO11 90 degree placements and separators in the residual inner footprint', () => {
    const result = calculateBoardBox(request({
      specifiedQuantity: 2,
      catalog: [activeBoardBoxStandards.find((item) => item.id === 'WB-05')!],
    }))
    const candidate = result.candidates.find((item) => item.orientation === 90 && item.installedLayerCount === 1)

    expect(candidate?.remainingSpace).toEqual({ length: 155, width: 74 })
    expect(candidate?.placements.map((placement) => placement.position)).toEqual([
      { length: 97.5, width: 57, height: 0 },
      { length: 667.5, width: 57, height: 0 },
    ])
    expect(candidate?.partitions.find((partition) => partition.kind === 'vertical-A')?.position).toEqual({ length: 642.5, width: 5, height: 0 })
  })

  it('swaps both product dimensions and fixing pairs when rotated', () => {
    const result = calculateBoardBox(request({
      specifiedQuantity: 2,
      product: { ...ko11DemoProduct, dimensions: { length: 700, width: 300, height: 100 } },
      rules: v2Rules({ fixingLengthStart: 10, fixingLengthEnd: 20, fixingWidthStart: 30, fixingWidthEnd: 40, verticalPartitionsEnabled: false }),
      catalog: [{
        ...activeBoardBoxStandards.find((item) => item.id === 'WB-05')!,
        innerFootprint: { length: 1000, width: 800 },
      }],
    }))
    const ninety = result.candidates.find((candidate) => candidate.orientation === 90)

    expect(ninety).toMatchObject({
      grid: { lengthCount: 2, widthCount: 1 },
      usedSpace: { length: 740, width: 730 },
    })
    expect(ninety?.placements.map((placement) => placement.position)).toEqual([
      { length: 160, width: 45, height: 0 },
      { length: 530, width: 45, height: 0 },
    ])
  })

  it('creates four discrete fixing devices per actual product and no devices for an unfilled grid cell', () => {
    const catalog = [activeBoardBoxStandards.find((item) => item.id === 'WB-05')!]
    const four = calculateBoardBox(request({ specifiedQuantity: 4, catalog }))
      .candidates.find((item) => item.orientation === 90 && item.installedLayerCount === 2)
    const six = calculateBoardBox(request({ specifiedQuantity: 6, catalog }))
      .candidates.find((item) => item.orientation === 90 && item.installedLayerCount === 3)

    expect(four?.fixingDevices).toHaveLength(16)
    expect(four?.fixingDevices.filter((device) => device.productId === 'product-1')).toEqual([
      { id: 'fixing-product-1-length-start', productId: 'product-1', side: 'length-start', position: { length: 77.5, width: 57, height: 0 }, dimensions: { length: 20, width: 976, height: 426 }, state: 'pending' },
      { id: 'fixing-product-1-length-end', productId: 'product-1', side: 'length-end', position: { length: 622.5, width: 57, height: 0 }, dimensions: { length: 20, width: 976, height: 426 }, state: 'pending' },
      { id: 'fixing-product-1-width-start', productId: 'product-1', side: 'width-start', position: { length: 97.5, width: 37, height: 0 }, dimensions: { length: 525, width: 20, height: 426 }, state: 'pending' },
      { id: 'fixing-product-1-width-end', productId: 'product-1', side: 'width-end', position: { length: 97.5, width: 1033, height: 0 }, dimensions: { length: 525, width: 20, height: 426 }, state: 'pending' },
    ])
    expect(four?.bom.find((item) => item.id === 'fixing-devices')).toMatchObject({ name: '四周定位固定装置（概念示意）', quantity: 16, source: 'demo-assumption' })
    expect(four?.bom.find((item) => item.id === 'fixing-devices')?.note).toContain('待工程确认')
    expect(six?.placements).toHaveLength(6)
    expect(six?.fixingDevices).toHaveLength(24)
    expect(six?.fixingDevices.some((device) => device.productId === 'product-7')).toBe(false)
  })

  it('uses the exact V2 layer height and makes missing multilayer structure pending', () => {
    const result = calculateBoardBox(request({ specifiedQuantity: 4, catalog: [activeBoardBoxStandards.find((item) => item.id === 'WB-05')!] }))
    const candidate = result.candidates.find((item) => item.orientation === 90 && item.installedLayerCount === 2)
    const searchLimited = calculateBoardBox(request({
      specifiedQuantity: 4,
      rules: v2Rules({ searchLayerLimit: 2 }),
      catalog: [activeBoardBoxStandards.find((item) => item.id === 'WB-05')!],
    })).candidates.find((item) => item.orientation === 90 && item.installedLayerCount === 2)

    expect(candidate).toMatchObject({ capacity: 4, singleBoxCapacity: 6, theoreticalOuterHeight: 972, outerDimensions: { height: 1000 } })
    expect(searchLimited).toMatchObject({ capacity: 4, singleBoxCapacity: 4 })
    expect(candidate?.checks.find((item) => item.id === 'interlayer-structure')).toMatchObject({ state: 'pending' })
    expect(candidate?.engineeringStatus).toBe('几何预选，工程待验证')
  })

  it('retains the V2 pallet base height used by the candidate height calculation', () => {
    const result = calculateBoardBox(request({
      specifiedQuantity: 2,
      rules: v2Rules({ palletBaseHeight: 150 }),
      catalog: [activeBoardBoxStandards.find((item) => item.id === 'WB-05')!],
    }))
    const candidate = result.candidates.find((item) => item.orientation === 90 && item.installedLayerCount === 1)

    expect(candidate).toMatchObject({ palletBaseHeight: 150, theoreticalOuterHeight: 576, outerDimensions: { height: 600 } })
  })

  it('exposes installedLayerCount as the only V2 layer-count field', () => {
    const result = calculateBoardBox(request({
      specifiedQuantity: 4,
      catalog: [activeBoardBoxStandards.find((item) => item.id === 'WB-05')!],
    }))
    const candidate = result.candidates.find((item) => item.orientation === 90 && item.installedLayerCount === 2)

    expect(candidate?.installedLayerCount).toBe(2)
    expect(candidate).not.toHaveProperty('layerCount')
  })

  it('returns split advice instead of a fabricated fourth layer when KO11 quantity exceeds one WB-05 box capacity', () => {
    const catalog = [activeBoardBoxStandards.find((item) => item.id === 'WB-05')!]
    const nine = calculateBoardBox(request({
      specifiedQuantity: 9,
      catalog,
      advanced: { allowedStandardIds: ['WB-05'] },
    }))
    const six = calculateBoardBox(request({
      specifiedQuantity: 6,
      catalog,
      advanced: { allowedStandardIds: ['WB-05'] },
    }))
    const automatic = calculateBoardBox(request({
      selectionMode: 'automatic',
      catalog,
      advanced: { allowedStandardIds: ['WB-05'] },
    }))

    expect(nine.candidates).toHaveLength(0)
    expect(nine.splitAdvice).toEqual({ required: true, totalQuantity: 9, perBoxCapacity: 6, boxQuantities: [6, 3] })
    expect(nine.rejectedReasons.join('')).toContain('容量不足指定数量')
    expect(six.candidates.find((candidate) => candidate.orientation === 90 && candidate.installedLayerCount === 3)).toMatchObject({
      quantity: 6,
      theoreticalOuterHeight: 1398,
      outerDimensions: { height: 1400 },
    })
    expect(six.splitAdvice).toBeUndefined()
    expect(automatic.splitAdvice).toBeUndefined()
  })

  it('splits five pieces when each box layer holds at most two and there are at most three layers', () => {
    const catalog = [activeBoardBoxStandards.find((item) => item.id === 'WB-05')!]
    const result = calculateBoardBox(request({ specifiedQuantity: 5, catalog }))

    expect(result.candidates).toHaveLength(0)
    expect(result.splitAdvice).toMatchObject({ perBoxCapacity: 6, boxQuantities: [4, 1] })
  })

  it('creates horizontal and actual A/B separator partitions at the KO11 bearing-surface layer heights', () => {
    const result = calculateBoardBox(request({ specifiedQuantity: 4, catalog: [activeBoardBoxStandards.find((item) => item.id === 'WB-05')!] }))
    const candidate = result.candidates.find((item) => item.orientation === 90 && item.installedLayerCount === 2)
    const horizontal = candidate?.partitions.find((item) => item.kind === 'horizontal-board')
    const verticalA = candidate?.partitions.filter((item) => item.kind === 'vertical-A')

    expect(horizontal).toMatchObject({
      position: { length: 0, width: 0, height: 426 },
      dimensions: { length: 1290, width: 1090, height: 0 },
      layerIndex: 0,
    })
    expect(verticalA).toMatchObject([
      { position: { length: 642.5, width: 5, height: 0 }, dimensions: { length: 5, width: 1080, height: 426 }, layerIndex: 0 },
      { position: { length: 642.5, width: 5, height: 426 }, dimensions: { length: 5, width: 1080, height: 426 }, layerIndex: 1 },
    ])
    expect(candidate?.partitions.some((item) => item.kind === 'vertical-B')).toBe(false)
  })

  it('uses three one-piece layers without vertical separators when two layers cannot divide three pieces', () => {
    const result = calculateBoardBox(request({ specifiedQuantity: 3, catalog: [activeBoardBoxStandards.find((item) => item.id === 'WB-05')!] }))
    const candidate = result.candidates.find((item) => item.orientation === 90 && item.installedLayerCount === 3)

    expect(candidate?.placements.map((item) => item.layerIndex)).toEqual([0, 1, 2])
    expect(candidate?.perLayer).toBe(1)
    expect(candidate?.partitions.map((item) => item.kind)).toEqual(['horizontal-board', 'horizontal-board'])
    expect(result.candidates.every((item) => item.installedLayerCount === 3)).toBe(true)
  })

  it('uses vertical installation gaps only at separator span ends, outside product fixing envelopes', () => {
    const result = calculateBoardBox(request({
      specifiedQuantity: 4,
      rules: v2Rules({ verticalInstallationGap: 10 }),
      catalog: [activeBoardBoxStandards.find((item) => item.id === 'WB-05')!],
    }))
    const candidate = result.candidates.find((item) => item.orientation === 90 && item.installedLayerCount === 2)
    const firstVerticalA = candidate?.partitions.find((item) => item.kind === 'vertical-A')
    const firstPair = candidate?.placements.filter((item) => item.layerIndex === 0).sort((left, right) => left.position.length - right.position.length)

    expect(candidate?.usedSpace).toMatchObject({ length: 1135, width: 1016 })
    expect(firstVerticalA).toMatchObject({
      position: { length: 642.5, width: 10, height: 0 },
      dimensions: { length: 5, width: 1070, height: 426 },
      spanLength: 1070,
    })
    expect(firstVerticalA!.position.length).toBeGreaterThanOrEqual(firstPair![0].position.length + firstPair![0].dimensions.length + 20)
    expect(firstVerticalA!.position.length + firstVerticalA!.dimensions!.length).toBeLessThanOrEqual(firstPair![1].position.length - 20)
    expect(candidate?.verticalBoards.find((item) => item.type === 'A')).toMatchObject({ length: 1070, quantity: 2 })

    const bothAxes = calculateBoardBox(request({
      specifiedQuantity: 4,
      product: { ...ko11DemoProduct, dimensions: { length: 500, width: 500, height: 426 } },
      rules: v2Rules({ verticalInstallationGap: 10 }),
      catalog: [activeBoardBoxStandards.find((item) => item.id === 'WB-05')!],
    }))
    const twoByTwo = bothAxes.candidates.find((item) => item.orientation === 0 && item.grid.lengthCount === 2 && item.grid.widthCount === 2)
    const verticalB = twoByTwo?.partitions.find((item) => item.kind === 'vertical-B')
    expect(verticalB).toMatchObject({
      position: { length: 10, width: 542.5, height: 0 },
      dimensions: { length: 1270, width: 5, height: 426 },
      spanLength: 1270,
    })
    expect(twoByTwo?.verticalBoards.find((item) => item.type === 'B')).toMatchObject({ length: 1270, quantity: 1 })
  })

  it('returns validation errors instead of throwing for malformed V2 rules', () => {
    const result = calculateBoardBox({ ...request(), rules: null } as never)

    expect(result.candidates).toHaveLength(0)
    expect(result.validationErrors.join('')).toContain('规则')
  })

  it('accepts zero V2 structures and limits automatic searches to three layers', () => {
    const result = calculateBoardBox(request({
      selectionMode: 'automatic',
      rules: v2Rules({ searchLayerLimit: 99, verticalPartitionsEnabled: false, verticalBoardThickness: 0, horizontalBoardThickness: 0, interlayerSupportHeight: 0, palletBaseHeight: 0 }),
      catalog: [activeBoardBoxStandards.find((item) => item.id === 'WB-05')!],
    }))

    expect(result.validationErrors).toHaveLength(0)
    expect(Math.max(...result.candidates.map((candidate) => candidate.installedLayerCount))).toBe(3)
  })

  it('keeps an exact decimal fixed-footprint edge fit feasible', () => {
    const source = activeBoardBoxStandards.find((item) => item.id === 'WB-05')!
    const result = calculateBoardBox(request({
      specifiedQuantity: 3,
      product: { ...ko11DemoProduct, dimensions: { length: 0.1, width: 1, height: 1 } },
      rules: v2Rules({
        fixingLengthStart: 0, fixingLengthEnd: 0, fixingWidthStart: 0, fixingWidthEnd: 0,
        wallInstallMarginLength: 0, wallInstallMarginWidth: 0, verticalPartitionsEnabled: false,
        palletBaseHeight: 0,
      }),
      catalog: [{ ...source, outerFootprint: { length: 1, width: 1 }, innerFootprint: { length: 0.3, width: 1 } }],
    }))

    expect(result.candidates.find((candidate) => candidate.orientation === 0 && candidate.installedLayerCount === 1)?.grid).toEqual({ lengthCount: 3, widthCount: 1 })
  })

  it('preserves sub-millimetre placement precision without overlapping successive products', () => {
    const source = activeBoardBoxStandards.find((item) => item.id === 'WB-05')!
    const result = calculateBoardBox(request({
      specifiedQuantity: 3,
      product: { ...ko11DemoProduct, dimensions: { length: 0.0004, width: 1, height: 1 } },
      rules: v2Rules({
        fixingLengthStart: 0, fixingLengthEnd: 0, fixingWidthStart: 0, fixingWidthEnd: 0,
        wallInstallMarginLength: 0, wallInstallMarginWidth: 0, verticalPartitionsEnabled: false,
        palletBaseHeight: 0,
      }),
      catalog: [{ ...source, outerFootprint: { length: 0.0012, width: 1 }, innerFootprint: { length: 0.0012, width: 1 } }],
    }))
    const candidate = result.candidates.find((item) => item.orientation === 0)
    const placed = candidate?.placements ?? []

    expect(placed.map((placement) => placement.position.length)).toEqual([0, 0.0004, 0.0008])
    expect(placed[1].position.length).toBeGreaterThanOrEqual(placed[0].position.length + placed[0].dimensions.length)
    expect(placed[2].position.length + placed[2].dimensions.length).toBeLessThanOrEqual(0.0012 + Number.EPSILON)
  })

  it('preserves measured-only filtering and temporary versus confirmed height caps', () => {
    const tallProduct = { ...ko11DemoProduct, dimensions: { ...ko11DemoProduct.dimensions, height: 500 } }
    const temporary = calculateBoardBox(request({ product: tallProduct, specifiedQuantity: 6, catalog: [activeBoardBoxStandards.find((item) => item.id === 'WB-05')!] }))
    const confirmedStandard = activeBoardBoxStandards.find((item) => item.id === 'WB-05')!
    const confirmed = calculateBoardBox(request({
      product: tallProduct,
      specifiedQuantity: 6,
      catalog: [{ ...confirmedStandard, heightRules: { ...confirmedStandard.heightRules, maxOuterHeight: 1400, maxOuterHeightStatus: 'confirmed' } }],
    }))
    const measuredOnly = calculateBoardBox(request({ advanced: { allowEstimatedInnerFootprints: false } }))

    expect(temporary.candidates.some((candidate) => candidate.outerDimensions.height > 1400 && candidate.checks.some((item) => item.id === 'outer-height-confirmation' && item.state === 'pending'))).toBe(true)
    expect(confirmed.candidates).toHaveLength(0)
    expect(confirmed.rejectedReasons.join('')).toContain('超过已确认最大外高')
    expect(measuredOnly.candidates.every((candidate) => candidate.standard.innerFootprintStatus === 'measured')).toBe(true)
  })

  it('preserves manual height rejection below exact theoretical height', () => {
    const result = calculateBoardBox(request({
      specifiedQuantity: 4,
      heightMode: 'manual',
      manualOuterHeight: 950,
      catalog: [activeBoardBoxStandards.find((item) => item.id === 'WB-05')!],
    }))

    expect(result.candidates).toHaveLength(0)
    expect(result.rejectedReasons.join('')).toContain('外高不足')
  })
})
