import type { PackingRequest } from './types'

export const defaultPackingRequest: PackingRequest = {
  product: { id: '油箱壳体', length: 0, width: 0, height: 0 },
  packingMode: 'automatic', specifiedQuantity: undefined,
  gaps: { front: 5, back: 5, left: 15, right: 15, top: 30, bottom: 20 },
  constraints: { maxLongSide: 2000, maxShortSide: 1200, maxHeight: 1200, preferredHeight: 1000, maxLayers: 3 },
  cartonStructure: {
    structureName: '无盖纸箱箱身（当前案例）',
    boardLayerCount: 7,
    boardThickness: 7.5,
    bottomThicknessMode: 'synchronized',
    isVerified: false,
  },
  evaluationWeights: { quantity: 0.4, utilization: 0.3, unitVolume: 0.3 }, searchBudget: 20000,
}
