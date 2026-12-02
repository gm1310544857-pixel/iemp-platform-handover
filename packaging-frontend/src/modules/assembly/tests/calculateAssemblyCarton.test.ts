import { describe, expect, it } from 'vitest'
import { calculateAssemblyCarton } from '../domain/calculateAssemblyCarton'
import { defaultAssemblyCartonConfig } from '../domain/config'

describe('calculateAssemblyCarton', () => {
  it('rounds the outer height up after allowing for both boards', () => {
    const product = { length: 897, width: 543, height: 305 }
    const config = {
      ...defaultAssemblyCartonConfig,
      gaps: { ...defaultAssemblyCartonConfig.gaps, bottomGap: 20, topGap: 25 },
      cartonStructure: { ...defaultAssemblyCartonConfig.cartonStructure, boardThickness: 8.25 },
    }
    const result = calculateAssemblyCarton(product, config)

    expect(result.plan?.carton.innerDimensions.height).toBe(350)
    expect(result.plan?.carton.outerDimensions.height).toBe(370)
  })
  it('sizes the carton to the current tank and gap inputs instead of reusing the MIA carton', () => {
    const result = calculateAssemblyCarton({ length: 897, width: 543, height: 305 })

    expect(result.plan?.requiredInnerDimensions).toEqual({ length: 904, width: 549, height: 316 })
    expect(result.plan?.carton.innerDimensions).toEqual({ length: 905, width: 550, height: 320 })
    expect(result.plan?.carton.outerDimensions).toEqual({ length: 920, width: 565, height: 335 })
    expect(result.plan?.extraSpaceBeyondRequirement).toEqual({ length: 1, width: 1, height: 4 })
    expect(result.plan?.type).toBe('new')
  })
  it('calculates the MIA reference dimensions from the product, clearances and board thickness', () => {
    const result = calculateAssemblyCarton({ length: 1248, width: 549, height: 309, weight: 13.8 })

    expect(result.validationErrors).toEqual([])
    expect(result.plan?.type).toBe('new')
    expect(result.plan?.requiredInnerDimensions).toEqual({ length: 1255, width: 555, height: 320 })
    expect(result.plan?.carton.outerDimensions).toEqual({ length: 1270, width: 570, height: 335 })
    expect(result.plan?.actualRemainingSpace).toEqual({ length: 7, width: 6, height: 11 })
  })

  it('recommends an unverified carton for a larger product', () => {
    const result = calculateAssemblyCarton({ length: 1400, width: 600, height: 400, weight: 15 })

    expect(result.validationErrors).toEqual([])
    expect(result.plan?.type).toBe('new')
    expect(result.plan?.requiredInnerDimensions).toEqual({ length: 1407, width: 606, height: 411 })
    expect(result.plan?.carton.outerDimensions).toEqual({ length: 1425, width: 625, height: 430 })
    expect(result.plan?.status).toContain('待确认')
  })

  it('updates the required length when the product increases by one millimetre', () => {
    const result = calculateAssemblyCarton({ length: 1249, width: 549, height: 309 })

    expect(result.validationErrors).toEqual([])
    expect(result.plan?.type).toBe('new')
    expect(result.plan?.requiredInnerDimensions.length).toBe(1256)
  })

  it.each([
    [{ length: 0, width: 549, height: 309 }, '产品长度必须为正数。'],
    [{ length: 1248, width: -1, height: 309 }, '产品宽度必须为正数。'],
    [{ length: 1248, width: 549, height: Number.NaN }, '产品高度必须为正数。'],
    [{ length: 1248, width: 549, height: 309, weight: -1 }, '产品重量必须为非负数。'],
  ])('rejects invalid assembly input %o', (input, expectedError) => {
    const result = calculateAssemblyCarton(input)

    expect(result.validationErrors).toContain(expectedError)
    expect(result.plan).toBeUndefined()
  })

  it('allows a missing weight without creating a weight value', () => {
    const result = calculateAssemblyCarton({ length: 1248.5, width: 549.25, height: 309.75 })

    expect(result.validationErrors).toEqual([])
    expect(result.plan?.product.weight).toBeUndefined()
  })

  it('derives MIA-compatible total clearances from six reference direction gaps', () => {
    const result = calculateAssemblyCarton({ length: 1248, width: 549, height: 309, weight: 13.8 })

    expect(result.validationErrors).toEqual([])
    expect(result.plan?.gaps).toEqual({ frontGap: 3.5, rearGap: 3.5, leftGap: 3, rightGap: 3, bottomGap: 5.5, topGap: 5.5 })
    expect(result.plan?.clearances).toEqual({ length: 7, width: 6, height: 11 })
    expect(result.plan?.type).toBe('new')
  })

  it('uses custom asymmetric direction gaps once each without reapplying the former total clearances', () => {
    const result = calculateAssemblyCarton(
      { length: 1248, width: 549, height: 309 },
      {
        ...defaultAssemblyCartonConfig,
        gaps: { frontGap: 10, rearGap: 15, leftGap: 12, rightGap: 12, bottomGap: 20, topGap: 25 },
      },
    )

    expect(result.validationErrors).toEqual([])
    expect(result.plan?.clearances).toEqual({ length: 25, width: 24, height: 45 })
    expect(result.plan?.requiredInnerDimensions).toEqual({ length: 1273, width: 573, height: 354 })
    expect(result.plan?.type).toBe('new')
    expect(result.plan?.carton.outerDimensions).toEqual({ length: 1290, width: 590, height: 370 })
  })

  it('allows zero direction gaps but reports which directions have no reserved packaging space', () => {
    const result = calculateAssemblyCarton(
      { length: 1248, width: 549, height: 309 },
      { ...defaultAssemblyCartonConfig, gaps: { frontGap: 0, rearGap: 0, leftGap: 3, rightGap: 3, bottomGap: 5.5, topGap: 5.5 } },
    )

    expect(result.validationErrors).toEqual([])
    expect(result.plan?.zeroGapDirections).toEqual(['前部', '后部'])
    expect(result.plan?.requiredInnerDimensions).toEqual({ length: 1248, width: 555, height: 320 })
  })

  it.each([
    [{ frontGap: -0.1, rearGap: 3.5, leftGap: 3, rightGap: 3, bottomGap: 5.5, topGap: 5.5 }, '前侧预留距离必须为非负数。'],
    [{ frontGap: Number.NaN, rearGap: 3.5, leftGap: 3, rightGap: 3, bottomGap: 5.5, topGap: 5.5 }, '前侧预留距离必须为非负数。'],
  ])('rejects invalid direction gaps %o', (gaps, expectedError) => {
    const result = calculateAssemblyCarton({ length: 1248, width: 549, height: 309 }, { ...defaultAssemblyCartonConfig, gaps })

    expect(result.validationErrors).toContain(expectedError)
    expect(result.plan).toBeUndefined()
  })

  it('rejects a non-positive board thickness', () => {
    const result = calculateAssemblyCarton(
      { length: 1248, width: 549, height: 309 },
      { ...defaultAssemblyCartonConfig, cartonStructure: { ...defaultAssemblyCartonConfig.cartonStructure, boardThickness: 0 } },
    )

    expect(result.validationErrors).toContain('有效纸板厚度必须为正数。')
    expect(result.plan).toBeUndefined()
  })
})
