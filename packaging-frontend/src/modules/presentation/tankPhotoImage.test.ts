import { expect, test } from 'vitest'
import { alphaBoundsPixels, removeEdgeBackgroundPixels } from './tankPhotoImage'

function makeRgba(width: number, height: number, fill: [number, number, number, number]) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) data.set(fill, i * 4)
  return data
}

function paintRect(
  data: Uint8ClampedArray,
  width: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rgba: [number, number, number, number],
) {
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      data.set(rgba, (y * width + x) * 4)
    }
  }
}

test('strips layered transparent + green-screen + white backgrounds while preserving interior white pump cutout', () => {
  const width = 80, height = 60
  // Outer transparent margin
  const data = makeRgba(width, height, [0, 0, 0, 0])
  // Green-screen frame inside the transparent margin
  paintRect(data, width, 4, 6, 76, 54, [24, 178, 52, 255])
  // White inner background rectangle around the tank
  paintRect(data, width, 12, 10, 68, 50, [255, 255, 255, 255])
  // Golden fuel tank body
  paintRect(data, width, 20, 16, 60, 44, [218, 184, 118, 255])
  // Interior enclosed white pump cutout inside the tank body
  paintRect(data, width, 36, 26, 44, 34, [254, 254, 254, 255])

  const { changed, uncertain } = removeEdgeBackgroundPixels(data, width, height, 32)
  expect(changed).toBe(true)
  expect(uncertain).toBe(false)
  // Green outer layer and white inner layer must both be transparent
  expect(data[(8 * width + 6) * 4 + 3]).toBe(0)
  expect(data[(12 * width + 14) * 4 + 3]).toBe(0)
  // Tank shell and enclosed interior white pump must remain opaque
  expect(data[(20 * width + 24) * 4 + 3]).toBe(255)
  expect(data[(30 * width + 40) * 4 + 3]).toBe(255)

  const bounds = alphaBoundsPixels(data, width, height)
  expect(bounds).toEqual({ x: 18, y: 14, width: 44, height: 32 })
})

test('does not erode an already-transparent clean tank cutout', () => {
  const width = 60, height = 40
  const data = makeRgba(width, height, [0, 0, 0, 0])
  paintRect(data, width, 10, 8, 50, 32, [214, 178, 112, 255])

  const { changed } = removeEdgeBackgroundPixels(data, width, height, 32)
  expect(changed).toBe(false)
  expect(data[(15 * width + 25) * 4 + 3]).toBe(255)
})

test('auto-crop ignores tiny isolated corner specks and tightly frames the main tank body', () => {
  const width = 100, height = 80
  const data = makeRgba(width, height, [0, 0, 0, 0])
  // Main tank body at [25..75, 20..60]
  paintRect(data, width, 25, 20, 75, 60, [52, 58, 64, 255])
  // Stray 1px specks at corners
  data.set([200, 200, 200, 255], (2 * width + 2) * 4)
  data.set([200, 200, 200, 255], (77 * width + 97) * 4)

  const bounds = alphaBoundsPixels(data, width, height)
  expect(bounds).toEqual({ x: 23, y: 18, width: 54, height: 44 })
})
