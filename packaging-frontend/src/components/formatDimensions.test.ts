import { expect, it } from 'vitest'
import { formatDimensions } from './formatDimensions'

it('orders horizontal edges without moving the height or mutating the source', () => {
  const source = { length: 1095, width: 1514, height: 598.1 }
  expect(formatDimensions(source)).toBe('1514 × 1095 × 598.1 mm')
  expect(source).toEqual({ length: 1095, width: 1514, height: 598.1 })
  expect(formatDimensions({ length: 800, width: 800, height: 1200 })).toBe('800 × 800 × 1200 mm')
})

it('preserves unavailable dimensions as placeholders', () => {
  expect(formatDimensions({ length: 900, width: 1100 })).toBe('1100 × 900 × - mm')
  expect(formatDimensions({ length: 900, height: 500 })).toBe('900 × - × 500 mm')
  expect(formatDimensions()).toBe('-')
})
