import type { ProductPlacement } from '../domain/types'

const overlap = (aStart: number, aEnd: number, bStart: number, bEnd: number) => Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart))

export function checkLayerSupport(placements: ProductPlacement[]): { needsInterlayerSupport: boolean; unsupportedIndexes: number[] } {
  const unsupportedIndexes: number[] = []
  for (const upper of placements.filter((item) => item.layerIndex > 0)) {
    const hasSupport = placements
      .filter((lower) => lower.layerIndex === upper.layerIndex - 1)
      .some((lower) => overlap(upper.positionX, upper.positionX + upper.sizeX, lower.positionX, lower.positionX + lower.sizeX) > 0
        && overlap(upper.positionY, upper.positionY + upper.sizeY, lower.positionY, lower.positionY + lower.sizeY) > 0)
    if (!hasSupport) unsupportedIndexes.push(upper.productIndex)
  }
  return { needsInterlayerSupport: unsupportedIndexes.length > 0, unsupportedIndexes }
}
