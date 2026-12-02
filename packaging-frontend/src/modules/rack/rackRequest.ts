import { sixDirectionClearanceLabels } from '../clearanceLabels'

export const dimensionLabels = { length: '产品长度', width: '产品宽度', height: '产品高度' }
export const limitLabels = { length: '最大外长度', width: '最大外宽度', height: '最大外高度' }
export const automaticRackLimitsMessage = '自动推荐数量需填写最大外长度和最大外宽度。'
const { top, bottom, ...horizontalClearanceLabels } = sixDirectionClearanceLabels
export const rackClearanceLabels = { ...horizontalClearanceLabels, betweenLayers: top, bottom }
export const rackSpacingLabels = {
  alongLength: '长度方向相邻间隙', alongWidth: '宽度方向相邻间隙',
}
export const gapLabels = { ...rackClearanceLabels, ...rackSpacingLabels }
export const structureLabels = {
  front: '前侧框架占用', back: '后侧框架占用', left: '左侧框架占用', right: '右侧框架占用',
  base: '底座及脚轮总高度', shelf: '层间支撑结构厚度', top: '顶部框架高度',
}

export type RackDimensions = Record<keyof typeof dimensionLabels, number>
type Measurements<T> = { [Key in keyof T]: number | undefined }

export type RackRequest = {
  product: Measurements<RackDimensions> & { weight?: number }
  limits: Partial<RackDimensions>
  gaps: Measurements<typeof gapLabels>
  structure: Measurements<typeof structureLabels>
  mode: 'automatic' | 'specified'
  target?: number
  layerCount?: number
  orientation: 'both' | 'original' | 'rotated'
}

export function createRackRequest(): RackRequest {
  return {
    product: { length: undefined, width: undefined, height: undefined },
    limits: {},
    gaps: { front: 0, back: 0, left: 0, right: 0, alongLength: 0, alongWidth: 0, bottom: 0, betweenLayers: 0 },
    structure: { front: 0, back: 0, left: 0, right: 0, base: 0, shelf: 0, top: 0 },
    mode: 'specified',
    orientation: 'both',
  }
}

export function createX248Demo(): RackRequest {
  return {
    ...createRackRequest(),
    product: { length: 795, width: 940, height: 305 },
    limits: { length: 1850, width: 1150, height: 1820 },
    gaps: { front: 20, back: 20, left: 30, right: 30, alongLength: 25, alongWidth: 0, bottom: 0, betweenLayers: 62 },
    structure: { front: 50, back: 50, left: 55, right: 55, base: 130, shelf: 30, top: 50 },
    mode: 'specified',
    target: 8,
    layerCount: 4,
  }
}
