import { describe, expect, it } from 'vitest'
import { buildCandidateGoals, displayDimensions, layerQuantities } from '../domain/presentation'
import type { PackingCandidate } from '../domain/types'

const candidate = (id: string, overrides: Partial<PackingCandidate> = {}): PackingCandidate => ({
  id,
  quantity: 5,
  orientation: { id: 'LWH+', sizeX: 400, sizeY: 300, sizeZ: 200, geometryKey: '400-300-200', forwardAxis: 'x', verticalProductAxis: 'height' },
  placements: [
    { productIndex: 0, positionX: 0, positionY: 0, positionZ: 0, orientationId: 'LWH+', layerIndex: 0, sizeX: 400, sizeY: 300, sizeZ: 200 },
    { productIndex: 1, positionX: 410, positionY: 0, positionZ: 0, orientationId: 'LWH+', layerIndex: 0, sizeX: 400, sizeY: 300, sizeZ: 200 },
    { productIndex: 2, positionX: 0, positionY: 320, positionZ: 0, orientationId: 'LWH+', layerIndex: 0, sizeX: 400, sizeY: 300, sizeZ: 200 },
    { productIndex: 3, positionX: 410, positionY: 320, positionZ: 0, orientationId: 'LWH+', layerIndex: 1, sizeX: 400, sizeY: 300, sizeZ: 200 },
    { productIndex: 4, positionX: 0, positionY: 0, positionZ: 210, orientationId: 'LWH+', layerIndex: 1, sizeX: 400, sizeY: 300, sizeZ: 200 },
  ],
  layerCount: 2, grid: { columns: 2, rows: 2, layers: 2 },
  innerDimensions: { length: 820, width: 640, height: 430 }, outerDimensions: { length: 840, width: 660, height: 460 },
  utilization: 75, unitOuterVolume: 0.05, gaps: { front: 5, back: 5, left: 15, right: 15, top: 30, bottom: 20 },
  constraintResults: { longSide: true, shortSide: true, height: true, layers: true, sameOrientation: true, quantity: true, longestEdgeHorizontal: true },
  needsInterlayerSupport: false, warnings: [], engineeringStatus: '几何可行，工程待验证', evaluationScore: 1, recommendationReason: '测试推荐依据',
  ...overrides,
})

describe('result presentation helpers', () => {
  it('formats displayed dimensions as horizontal long side, short side, then height without changing source dimensions', () => {
    const dimensions = { length: 300, width: 700, height: 200 }

    expect(displayDimensions(dimensions)).toEqual({ length: 700, width: 300, height: 200 })
    expect(dimensions).toEqual({ length: 300, width: 700, height: 200 })
  })

  it('counts only actual products in every occupied layer', () => {
    expect(layerQuantities(candidate('five-piece').placements)).toEqual([3, 2])
  })

  it('builds automatic goals from real candidates only and merges duplicate targets', () => {
    const recommended = candidate('recommended', { evaluationScore: 0.9, unitOuterVolume: 0.08, outerDimensions: { length: 900, width: 700, height: 600 } })
    const compact = candidate('compact', { evaluationScore: 0.7, unitOuterVolume: 0.04, outerDimensions: { length: 840, width: 660, height: 500 } })
    const singleLayer = candidate('single-layer', { layerCount: 1, placements: candidate('single-layer-base').placements.slice(0, 4).map((placement) => ({ ...placement, layerIndex: 0 })), unitOuterVolume: 0.05, outerDimensions: { length: 850, width: 650, height: 450 } })

    const goals = buildCandidateGoals('automatic', [recommended, compact, singleLayer], recommended)

    expect(goals.map((goal) => goal.candidate)).toEqual(expect.arrayContaining([recommended, compact, singleLayer]))
    expect(goals.every((goal) => [recommended, compact, singleLayer].includes(goal.candidate))).toBe(true)
    expect(goals.find((goal) => goal.candidate === compact)?.labels).toEqual(expect.arrayContaining(['最小外部体积']))
    expect(goals.find((goal) => goal.candidate === singleLayer)?.labels).toEqual(expect.arrayContaining(['较低箱体', '最少层数']))
  })

  it('keeps every feasible specified candidate rather than manufacturing display targets', () => {
    const first = candidate('S0001')
    const second = candidate('S0002', { unitOuterVolume: 0.06 })

    expect(buildCandidateGoals('specified', [first, second], first).map((goal) => goal.candidate)).toEqual([first, second])
  })
})
