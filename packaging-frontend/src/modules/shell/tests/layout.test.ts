import { describe, expect, it } from 'vitest'
import { createGridLayout } from '../engine/layout'
import { checkLayerSupport } from '../engine/support'
import type { Orientation, PackingGaps, ProductPlacement } from '../domain/types'

const gaps: PackingGaps = { front: 5, back: 5, left: 15, right: 15, top: 30, bottom: 20 }
const orientation: Orientation = { id: 'LWH+', sizeX: 100, sizeY: 50, sizeZ: 25, geometryKey: '100×50×25', forwardAxis: 'x', verticalProductAxis: 'height' }

describe('real-coordinate layout', () => {
  it('repeats a compact three-piece footprint across both layers without filling unused slots', () => {
    const layout = createGridLayout(orientation, 3, { columns: 2, rows: 2, layers: 2 }, gaps)
    expect(layout.placements.map((p) => p.productIndex)).toEqual([1, 2, 3, 4, 5, 6])
    const footprint = (layer: number) => layout.placements.filter((p) => p.layerIndex === layer).map((p) => [p.positionX, p.positionY])
    expect(footprint(0)).toEqual([[5, 15], [105, 15], [5, 65]])
    expect(footprint(1)).toEqual(footprint(0))
  })

  it('uses carton coordinates after product rotation', () => {
    const rotated: Orientation = { ...orientation, id: 'LHW+', sizeX: 100, sizeY: 25, sizeZ: 50 }
    const layout = createGridLayout(rotated, 2, { columns: 2, rows: 1, layers: 1 }, gaps)
    expect(layout.placements[1].positionX - layout.placements[0].positionX).toBeCloseTo(100)
  })

  it('keeps fractional millimeter placement coordinates free of floating point tails', () => {
    const decimalOrientation: Orientation = { ...orientation, sizeX: 296.8 }
    const layout = createGridLayout(decimalOrientation, 4, { columns: 4, rows: 1, layers: 1 }, gaps)

    expect(layout.placements[3].positionX).toBe(895.4)
  })

  it('flags an unsupported upper placement', () => {
    const lower: ProductPlacement = { productIndex: 1, positionX: 0, positionY: 0, positionZ: 0, orientationId: 'LWH+', layerIndex: 0, sizeX: 100, sizeY: 50, sizeZ: 25 }
    const upper: ProductPlacement = { ...lower, productIndex: 2, positionX: 105, positionZ: 35, layerIndex: 1 }
    expect(checkLayerSupport([lower, upper]).needsInterlayerSupport).toBe(true)
  })
})
