import type { PackingCandidate, ProductPlacement } from '../domain/types'

export type PresentationBox = {
  id: string
  center: [number, number, number]
  size: [number, number, number]
  layerIndex?: number
}

export type PresentationProduct = Omit<PresentationBox, 'layerIndex'> & {
  productIndex: number
  placement: ProductPlacement
  layerIndex: number
}

export type PresentationGeometry = {
  carton: {
    inner: PresentationBox
    outer: PresentationBox
    wallThickness: [number, number, number]
  }
  products: PresentationProduct[]
  interlayerBoards: PresentationBox[]
  foamHints: PresentationBox[]
  pallet: PresentationBox
}

const scaled = (value: number, scale: number) => value * scale

const boxFromDimensions = (id: string, dimensions: { length: number; width: number; height: number }, scale: number): PresentationBox => ({
  id,
  center: [scaled(dimensions.length, scale) / 2, scaled(dimensions.height, scale) / 2, scaled(dimensions.width, scale) / 2],
  size: [scaled(dimensions.length, scale), scaled(dimensions.height, scale), scaled(dimensions.width, scale)],
})

const boundsForLayer = (products: PresentationProduct[], layerIndex: number) => {
  const layerProducts = products.filter((product) => product.layerIndex === layerIndex)
  return {
    minY: Math.min(...layerProducts.map((product) => product.center[1] - product.size[1] / 2)),
    maxY: Math.max(...layerProducts.map((product) => product.center[1] + product.size[1] / 2)),
  }
}

export function derivePresentationGeometry(candidate: PackingCandidate, scale: number): PresentationGeometry {
  const inner = boxFromDimensions('carton-inner', candidate.innerDimensions, scale)
  const outer = boxFromDimensions('carton-outer', candidate.outerDimensions, scale)
  const products: PresentationProduct[] = candidate.placements.map((placement) => ({
    id: `product-${placement.productIndex}`,
    productIndex: placement.productIndex,
    placement,
    layerIndex: placement.layerIndex,
    center: [
      scaled(placement.positionX + placement.sizeX / 2, scale),
      scaled(placement.positionZ + placement.sizeZ / 2, scale),
      scaled(placement.positionY + placement.sizeY / 2, scale),
    ],
    size: [scaled(placement.sizeX, scale), scaled(placement.sizeZ, scale), scaled(placement.sizeY, scale)],
  }))
  const layers = Array.from(new Set(products.map((product) => product.layerIndex))).sort((left, right) => left - right)
  const boardThickness = Math.max(scale * 4, inner.size[1] * 0.014)
  const interlayerBoards: PresentationBox[] = layers.slice(0, -1).map((layerIndex, index): PresentationBox => {
    const nextLayer = layers[index + 1]
    if (nextLayer === undefined) throw new Error('Interlayer board requires an upper product layer.')
    const lower = boundsForLayer(products, layerIndex)
    const upper = boundsForLayer(products, nextLayer)
    return {
      id: `interlayer-${layerIndex}-${nextLayer}`,
      center: [inner.center[0], (lower.maxY + upper.minY) / 2, inner.center[2]],
      size: [inner.size[0] * 0.94, boardThickness, inner.size[2] * 0.94],
      layerIndex,
    }
  })
  const foamSize = Math.max(scale * 18, Math.min(inner.size[0], inner.size[2]) * 0.09)
  const foamHints: PresentationBox[] = layers.flatMap((layerIndex): PresentationBox[] => {
    const layerProducts = products.filter((product) => product.layerIndex === layerIndex)
    if (layerProducts.length === 0) return []
    const minX = Math.min(...layerProducts.map((product) => product.center[0] - product.size[0] / 2))
    const maxX = Math.max(...layerProducts.map((product) => product.center[0] + product.size[0] / 2))
    const minZ = Math.min(...layerProducts.map((product) => product.center[2] - product.size[2] / 2))
    const maxZ = Math.max(...layerProducts.map((product) => product.center[2] + product.size[2] / 2))
    const bounds = boundsForLayer(products, layerIndex)
    const centerY = (bounds.minY + bounds.maxY) / 2
    return [
      { id: `foam-${layerIndex}-front`, center: [minX - foamSize / 2, centerY, minZ - foamSize / 2], size: [foamSize, bounds.maxY - bounds.minY, foamSize], layerIndex },
      { id: `foam-${layerIndex}-back`, center: [maxX + foamSize / 2, centerY, maxZ + foamSize / 2], size: [foamSize, bounds.maxY - bounds.minY, foamSize], layerIndex },
    ]
  })
  const palletHeight = Math.max(scale * 16, outer.size[1] * 0.1)
  return {
    carton: {
      inner,
      outer,
      wallThickness: [Math.max(0, (outer.size[0] - inner.size[0]) / 2), Math.max(0, outer.size[1] - inner.size[1]), Math.max(0, (outer.size[2] - inner.size[2]) / 2)],
    },
    products,
    interlayerBoards,
    foamHints,
    pallet: { id: 'pallet', center: [outer.center[0], -palletHeight / 2, outer.center[2]], size: [outer.size[0] * 1.04, palletHeight, outer.size[2] * 1.04] },
  }
}
