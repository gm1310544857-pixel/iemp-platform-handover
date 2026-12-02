import { describe, expect, it } from 'vitest'
import { generateOrientations, keepsLongestEdgeHorizontal } from '../engine/orientations'

describe('orientation generation', () => {
  it('keeps six directional identifiers while reusing duplicate geometries', () => {
    const orientations = generateOrientations({ id: 'tank', length: 100, width: 100, height: 50 })

    expect(orientations).toHaveLength(6)
    expect(new Set(orientations.map((item) => item.id)).size).toBe(6)
    expect(new Set(orientations.map((item) => item.geometryKey)).size).toBe(3)
  })

  it('maps the product length direction to the matching carton axis', () => {
    const axes = Object.fromEntries(generateOrientations({ id: 'tank', length: 100, width: 60, height: 40 }).map((item) => [item.id, item.forwardAxis]))
    expect(axes).toMatchObject({ 'LWH+': 'x', 'LHW+': 'x', 'WLH+': 'y', 'WHL+': 'z', 'HLW+': 'y', 'HWL+': 'z' })
  })

  it('labels the product source axis used as carton Z', () => {
    const orientations = generateOrientations({ id: 'tank', length: 100, width: 60, height: 40 })

    expect(Object.fromEntries(orientations.map((item) => [item.id, item.verticalProductAxis])))
      .toMatchObject({ 'LWH+': 'height', 'LHW+': 'width', 'WLH+': 'height', 'WHL+': 'length', 'HLW+': 'width', 'HWL+': 'length' })
  })

  it('rejects every orientation whose vertical source is tied for the product maximum', () => {
    const product = { id: 'tied', length: 300, width: 300, height: 200 }
    const permittedIds = generateOrientations(product)
      .filter((orientation) => keepsLongestEdgeHorizontal(orientation, product))
      .map((orientation) => orientation.id)

    expect(permittedIds).toEqual(['LWH+', 'WLH+'])
  })
})
