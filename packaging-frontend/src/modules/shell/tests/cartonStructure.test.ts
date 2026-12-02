import { describe, expect, it } from 'vitest'
import { resolveCartonStructureDelta } from '../domain/cartonStructure'
import { defaultPackingRequest } from '../domain/defaults'

describe('V3 carton-body structure calculation', () => {
  it('keeps the default product generic instead of binding the system to MIA', () => {
    expect(defaultPackingRequest.product.id).not.toBe('MIA')
    expect(defaultPackingRequest.product).not.toMatchObject({ length: 1085, width: 548.1, height: 296.8 })
  })

  it('uses the V3 open-top carton-body formula by default', () => {
    expect(resolveCartonStructureDelta(defaultPackingRequest.cartonStructure)).toEqual({
      delta: { length: 15, width: 15, height: 7.5 },
      boardThickness: 7.5,
      bottomEffectiveThickness: 7.5,
      bottomThicknessMode: 'synchronized',
      calculationStatus: '箱身尺寸已按当前纸板参数计算（不含盖）',
    })
  })

  it('synchronizes the bottom effective thickness when the board thickness changes', () => {
    expect(resolveCartonStructureDelta({ ...defaultPackingRequest.cartonStructure, boardThickness: 10 }).delta)
      .toEqual({ length: 20, width: 20, height: 10 })
  })

  it('keeps an independently confirmed bottom thickness when board thickness changes', () => {
    expect(resolveCartonStructureDelta({
      ...defaultPackingRequest.cartonStructure,
      boardThickness: 10,
      bottomThicknessMode: 'independent',
      bottomEffectiveThickness: 10,
    }).delta).toEqual({ length: 20, width: 20, height: 10 })
  })
})
