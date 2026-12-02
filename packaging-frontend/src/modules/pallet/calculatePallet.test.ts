import { describe, expect, it } from 'vitest'
import { calculatePallet, defaultPalletSettings } from './calculatePallet'

describe('pallet arrangements', () => {
  it('compares one- and two-package rows in both horizontal orientations', () => {
    const { layouts } = calculatePallet({ length: 800, width: 550, height: 300 }, defaultPalletSettings)

    expect(layouts[0]).toMatchObject({
      perRow: 2, rows: 2, rotation: 0, quantity: 20, layers: 5,
      length: 1600, width: 1100, height: 1650,
    })
    expect(layouts).toEqual(expect.arrayContaining([
      expect.objectContaining({ perRow: 1, rows: 2, rotation: 0 }),
      expect.objectContaining({ perRow: 2, rows: 1, rotation: 90 }),
    ]))
  })

  it('uses both layers when only one package fits in each row', () => {
    const load = { length: 1530, width: 1110, height: 610 }
    const result = calculatePallet(load, defaultPalletSettings)
    expect(result.maxLayers).toBe(2)
    expect(result.layouts).toEqual([expect.objectContaining({
      perRow: 1, rows: 1, quantity: 2, layers: 2, length: 1530, width: 1110, height: 1370,
    })])
    expect(calculatePallet(load, { ...defaultPalletSettings, maxHeight: 1370 }).layouts[0].layers).toBe(1)
    expect(calculatePallet(load, { ...defaultPalletSettings, maxHeight: 760 }).issue).toBe('height')
  })

  it('adds the 150 mm base once and applies the chosen row and stack counts', () => {
    const settings = { ...defaultPalletSettings, layers: 4, rows: 1 }
    const { layouts } = calculatePallet({ length: 620.25, width: 515, height: 430 }, settings)
    expect(layouts[0]).toMatchObject({ perRow: 2, rows: 1, layers: 4, length: 1240.5, width: 515, height: 1870, quantity: 8 })
  })

  it('rejects equality at the height limit and enforces the length and width limits after rotation', () => {
    const heightResult = calculatePallet({ length: 780, width: 510, height: 875 }, { ...defaultPalletSettings, layers: 2 })
    expect(heightResult).toMatchObject({ issue: 'height', maxLayers: 1, layouts: [] })
    expect(calculatePallet({ length: 1800, width: 440, height: 400 }, defaultPalletSettings).issue).toBe('footprint')
    expect(calculatePallet({ length: 1350, width: 1200, height: 400 }, defaultPalletSettings).issue).toBe('footprint')
  })

  it('accepts dimensions just within the strict limits and respects smaller custom limits', () => {
    const load = { length: 1799.9, width: 1199.9, height: 1749.9 }
    expect(calculatePallet(load, defaultPalletSettings).layouts[0]).toMatchObject({
      length: 1799.9, width: 1199.9, height: 1899.9, quantity: 1,
    })
    expect(calculatePallet(load, { ...defaultPalletSettings, maxLength: 1799.9 }).issue).toBe('footprint')
    expect(calculatePallet(load, { ...defaultPalletSettings, maxLength: 1801 }).issue).toBe('limits')
    expect(calculatePallet(load, { ...defaultPalletSettings, rows: 0 }).issue).toBe('rows')
  })
})
