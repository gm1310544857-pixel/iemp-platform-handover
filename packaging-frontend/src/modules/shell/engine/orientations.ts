import type { Orientation, ProductDimensionAxis, ProductInput } from '../domain/types'

const ids: Orientation['id'][] = ['LWH+', 'LHW+', 'WLH+', 'WHL+', 'HLW+', 'HWL+']
const axes: Orientation['forwardAxis'][] = ['x', 'x', 'y', 'z', 'y', 'z']
const verticalProductAxes: ProductDimensionAxis[] = ['height', 'width', 'height', 'length', 'width', 'length']

export function keepsLongestEdgeHorizontal(orientation: Orientation, product: ProductInput) {
  const longest = Math.max(product.length, product.width, product.height)
  return product[orientation.verticalProductAxis] < longest
}

export function generateOrientations(product: ProductInput): Orientation[] {
  const values: [number, number, number][] = [
    [product.length, product.width, product.height], [product.length, product.height, product.width],
    [product.width, product.length, product.height], [product.width, product.height, product.length],
    [product.height, product.length, product.width], [product.height, product.width, product.length],
  ]
  return values.map(([sizeX, sizeY, sizeZ], index) => ({
    id: ids[index], sizeX, sizeY, sizeZ, geometryKey: [sizeX, sizeY, sizeZ].join('×'), forwardAxis: axes[index],
    verticalProductAxis: verticalProductAxes[index],
  }))
}
