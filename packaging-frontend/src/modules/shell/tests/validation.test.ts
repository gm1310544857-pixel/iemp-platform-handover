import { describe, expect, it } from 'vitest'
import { defaultPackingRequest } from '../domain/defaults'
import { validatePackingRequest } from '../domain/validation'

describe('packing request validation', () => {
  it('keeps the initial request as an empty product that cannot be calculated', () => {
    expect(defaultPackingRequest.product).toEqual({ id: '油箱壳体', length: 0, width: 0, height: 0 })
    expect(defaultPackingRequest.specifiedQuantity).toBeUndefined()
    expect(defaultPackingRequest.packingMode).toBe('automatic')
    expect(validatePackingRequest(defaultPackingRequest)).toEqual(expect.arrayContaining([
      '产品长度必须为正数。',
      '产品宽度必须为正数。',
      '产品高度必须为正数。',
    ]))
  })

  it('returns Chinese errors for invalid dimensions, weight, gaps and specified quantity', () => {
    const errors = validatePackingRequest({
      ...defaultPackingRequest,
      packingMode: 'specified',
      product: { id: '测试壳体', length: -1, width: 10, height: 10, weight: -0.1 },
      specifiedQuantity: 1.5,
      gaps: { ...defaultPackingRequest.gaps, top: -1 },
    })

    expect(errors).toEqual(expect.arrayContaining([
      '产品长度必须为正数。',
      '单件重量必须为非负数。',
      '所有间隙必须为非负数。',
      '指定装箱数量必须为正整数。',
    ]))
  })

  it('rejects an all-zero evaluation weight set', () => {
    expect(validatePackingRequest({
      ...defaultPackingRequest,
      product: { id: '测试壳体', length: 1, width: 1, height: 1 },
      specifiedQuantity: 1,
      evaluationWeights: { quantity: 0, utilization: 0, unitVolume: 0 },
    })).toContain('至少设置一项大于 0 的评分权重。')
  })

  it('accepts fractional measurements while rejecting fractional counts', () => {
    const valid = {
      ...defaultPackingRequest,
      product: { id: '测试壳体', length: 1085.125, width: 548.25, height: 296.8, weight: 13.875 },
      gaps: { ...defaultPackingRequest.gaps, front: 10.125 },
      constraints: { ...defaultPackingRequest.constraints, maxLongSide: 1999.5, maxHeight: 1199.25 },
      cartonStructure: { ...defaultPackingRequest.cartonStructure, boardThickness: 7.25 },
    }
    expect(validatePackingRequest(valid)).toEqual([])
    expect(validatePackingRequest({ ...valid, constraints: { ...valid.constraints, maxLayers: 1.5 }, searchBudget: 2.5 }))
      .toEqual(expect.arrayContaining(['最大层数必须为正整数。', '搜索预算必须为正整数。']))
    expect(validatePackingRequest({ ...valid, constraints: { ...valid.constraints, maxHeight: 0 }, cartonStructure: { ...valid.cartonStructure, boardThickness: -0.5 } }))
      .toEqual(expect.arrayContaining(['外高上限必须为正数。', '纸板厚度必须为非负数。']))
  })
})
