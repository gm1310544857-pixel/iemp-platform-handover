import type { Orientation, PackingGaps, ProductPlacement } from '../domain/types'

export type Grid = { columns: number; rows: number; layers: number }

export type Layout = {
  placements: ProductPlacement[]
  usedDimensions: { length: number; width: number; height: number }
  layerCount: number
}

const roundMillimeters = (value: number) => Math.round(value * 1000) / 1000

export function createGridLayout(orientation: Orientation, perLayer: number, grid: Grid, gaps: PackingGaps): Layout {
  const placements = Array.from({ length: perLayer * grid.layers }, (_, index) => {
    const layerIndex = Math.floor(index / perLayer)
    const withinLayer = index % perLayer
    const row = Math.floor(withinLayer / grid.columns)
    const column = withinLayer % grid.columns
    return {
      productIndex: index + 1,
      positionX: roundMillimeters(gaps.front + column * orientation.sizeX),
      positionY: roundMillimeters(gaps.left + row * orientation.sizeY),
      positionZ: roundMillimeters(gaps.bottom + layerIndex * orientation.sizeZ),
      orientationId: orientation.id,
      layerIndex,
      sizeX: orientation.sizeX,
      sizeY: orientation.sizeY,
      sizeZ: orientation.sizeZ,
    }
  })
  const length = placements.length ? Math.max(...placements.map((p) => p.positionX + p.sizeX)) - gaps.front : 0
  const width = placements.length ? Math.max(...placements.map((p) => p.positionY + p.sizeY)) - gaps.left : 0
  const height = placements.length ? Math.max(...placements.map((p) => p.positionZ + p.sizeZ)) - gaps.bottom : 0
  return { placements, usedDimensions: { length, width, height }, layerCount: placements.length ? 1 + Math.max(...placements.map((p) => p.layerIndex)) : 0 }
}
