import { describe, expect, it } from 'vitest'
import type { PackingCandidate } from '../domain/types'
import { derivePresentationGeometry } from '../visualization/presentationGeometry'

const oneLayerCandidate: PackingCandidate = {
  id: 'scene-one-layer', quantity: 2,
  orientation: { id: 'LWH+', sizeX: 100, sizeY: 50, sizeZ: 25, geometryKey: '100x50x25', forwardAxis: 'x', verticalProductAxis: 'height' },
  placements: [
    { productIndex: 1, positionX: 10, positionY: 20, positionZ: 5, orientationId: 'LWH+', layerIndex: 0, sizeX: 100, sizeY: 50, sizeZ: 25 },
    { productIndex: 2, positionX: 120, positionY: 20, positionZ: 5, orientationId: 'LWH+', layerIndex: 0, sizeX: 100, sizeY: 50, sizeZ: 25 },
  ],
  layerCount: 1, grid: { columns: 2, rows: 1, layers: 1 },
  innerDimensions: { length: 240, width: 90, height: 40 }, outerDimensions: { length: 255, width: 105, height: 70 },
  utilization: 0.58, unitOuterVolume: 0.001, productNetWeight: 12,
  gaps: { front: 10, back: 10, left: 20, right: 20, top: 10, bottom: 5 },
  constraintResults: { longSide: true, shortSide: true, height: true, layers: true, sameOrientation: true, quantity: true, longestEdgeHorizontal: true },
  needsInterlayerSupport: false, warnings: [], engineeringStatus: '几何可行，工程待验证', evaluationScore: 0.9, recommendationReason: 'fixture',
}

const twoLayerCandidate: PackingCandidate = {
  ...oneLayerCandidate,
  id: 'scene-two-layer',
  quantity: 3,
  layerCount: 2,
  grid: { columns: 2, rows: 1, layers: 2 },
  innerDimensions: { length: 240, width: 90, height: 75 },
  outerDimensions: { length: 255, width: 105, height: 105 },
  placements: [...oneLayerCandidate.placements, { productIndex: 3, positionX: 10, positionY: 20, positionZ: 40, orientationId: 'LWH+', layerIndex: 1, sizeX: 100, sizeY: 50, sizeZ: 25 }],
}

describe('derivePresentationGeometry', () => {
  it('uses every actual placement and creates one interlayer board for two layers', () => {
    const geometry = derivePresentationGeometry(twoLayerCandidate, 1)

    expect(geometry.products).toHaveLength(twoLayerCandidate.placements.length)
    expect(geometry.products[0].center).toEqual([60, 17.5, 45])
    expect(geometry.interlayerBoards).toHaveLength(1)
    expect(geometry.interlayerBoards[0].center[1]).toBe(35)
    expect(geometry.foamHints).not.toHaveLength(0)
  })

  it('does not create an interlayer board for one actual layer', () => {
    expect(derivePresentationGeometry(oneLayerCandidate, 1).interlayerBoards).toEqual([])
  })
})
