import { expect, test } from 'vitest'
import { Color } from 'three'
import { buildTankPhotoSolid, tankPhotoColor } from './tankPhotoSolid'

test('rounds the sidewalls and mirrors the photographed face around the midplane without stretching a thin bracket', () => {
  const width = 32
  const height = 24
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let y = 4; y < 20; y++) {
    for (let x = 6; x < 26; x++) {
      if (x >= 22 && y < 10) continue
      rgba.set(x === 14 && y === 10 ? [255, 255, 255, 255] : [214, 173, 86, 255], (y * width + x) * 4)
    }
  }
  rgba.set([255, 255, 255, 255], 0)
  for (let x = 25; x < 32; x++) rgba.set([42, 132, 211, 255], (13 * width + x) * 4)
  const { geometry, color } = buildTankPhotoSolid({ data: rgba, width, height })
  expect(color).toBe('rgb(214, 173, 86)')
  geometry.computeBoundingBox()
  expect(geometry.boundingBox?.min.x).toBeCloseTo(6 / 32 - 0.5)
  expect(geometry.boundingBox?.max.x).toBeLessThan(.35)
  expect(geometry.boundingBox?.min.y).toBeCloseTo(-0.5)
  expect(geometry.boundingBox?.max.y).toBeCloseTo(0.5)
  const caps = geometry.groups.filter(group => group.materialIndex === 0)
  expect(caps).toHaveLength(2)
  const position = geometry.getAttribute('position')
  const uv = geometry.getAttribute('uv')
  const index = geometry.getIndex()!
  const face = ({ start, count }: typeof caps[number]) => Array.from({ length: count }, (_, i) => {
    const vertex = index.getX(start + i)
    return [position.getX(vertex), Math.abs(position.getY(vertex)), position.getZ(vertex), uv.getX(vertex), uv.getY(vertex)]
  }).sort()
  expect(face(caps[0])).toEqual(face(caps[1]))
  const edgeAt = (height: number) => Math.max(...Array.from({ length: position.count }, (_, i) =>
    Math.abs(position.getY(i) - height) < 1e-5 ? position.getX(i) : -Infinity))
  expect(edgeAt(0)).toBeGreaterThan(edgeAt(.5) + .05)
  expect(edgeAt(.45)).toBeGreaterThan(edgeAt(.5))
  expect(edgeAt(.45)).toBeCloseTo(edgeAt(-.45))
  const sideColors = geometry.getAttribute('color')
  expect(sideColors?.count).toBe(position.count)
  const solidGold = new Color(color)
  const centerSide = Array.from({ length: position.count }, (_, i) => i)
    .filter(i => Math.abs(position.getY(i)) < 1e-5)
  expect(centerSide.length).toBeGreaterThan(3)
  for (const vertex of centerSide) {
    const [red, green, blue] = [sideColors.getX(vertex), sideColors.getY(vertex), sideColors.getZ(vertex)]
    expect(red).toBeGreaterThan(green)
    expect(green).toBeGreaterThan(blue)
    expect(red).toBeLessThan(solidGold.r)
  }
  geometry.dispose()
})

test('extracts the true shell theme color instead of specular white highlights or cutout holes', () => {
  const width = 40
  const height = 28
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let y = 3; y < 25; y++) {
    for (let x = 4; x < 36; x++) {
      // Simulate large bright specular glare & white pump hole alongside the golden tank shell
      const isWhiteHole = x >= 22 && x <= 30 && y >= 8 && y <= 18
      const isGlare = x >= 8 && x <= 20 && y >= 7 && y <= 20
      const pixel = isWhiteHole ? [252, 252, 246, 255] : isGlare ? [254, 250, 186, 255] : [214, 180, 118, 255]
      rgba.set(pixel, (y * width + x) * 4)
    }
  }
  const color = tankPhotoColor({ data: rgba, width, height })
  const match = color.match(/^rgb\((\d+), (\d+), (\d+)\)$/)
  expect(match).not.toBeNull()
  const [, r, g, b] = match!.map(Number)
  // Should lock onto the golden shell body rather than bright white/glare
  expect(r).toBeGreaterThan(g)
  expect(g).toBeGreaterThan(b + 35)
  expect(r).toBeLessThan(240)
})

test('preserves dark black HDPE tank color without being hijacked by bright fittings or pump cutouts', () => {
  const width = 40
  const height = 28
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let y = 3; y < 25; y++) {
    for (let x = 4; x < 36; x++) {
      const isWhitePump = x >= 23 && x <= 29 && y >= 9 && y <= 17
      const isBlueClip = x >= 8 && x <= 14 && y >= 10 && y <= 16
      const pixel = isWhitePump ? [245, 245, 245, 255] : isBlueClip ? [36, 170, 224, 255] : [26, 30, 35, 255]
      rgba.set(pixel, (y * width + x) * 4)
    }
  }
  const { geometry, color } = buildTankPhotoSolid({ data: rgba, width, height })
  const match = color.match(/^rgb\((\d+), (\d+), (\d+)\)$/)
  expect(match).not.toBeNull()
  const [, r, g, b] = match!.map(Number)
  // Should lock onto dark charcoal black rather than blue clip or white pump cutout
  expect(r).toBeLessThan(60)
  expect(g).toBeLessThan(60)
  expect(b).toBeLessThan(65)
  geometry.dispose()
})

test('supports explicit shell preset color override and reports exact footprint bounds for plan sizing', () => {
  const width = 40
  const height = 20
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let y = 4; y < 16; y++) {
    for (let x = 8; x < 32; x++) {
      rgba.set([242, 244, 246, 255], (y * width + x) * 4)
    }
  }
  const { geometry, color, bounds } = buildTankPhotoSolid({ data: rgba, width, height }, '#363c44')
  expect(color).toBe('#363c44')
  expect(bounds.spanX).toBeCloseTo((32 - 8) / width, 2)
  expect(bounds.spanZ).toBeCloseTo((16 - 4) / height, 2)
  expect(bounds.centerX).toBeCloseTo(0, 2)
  expect(bounds.centerZ).toBeCloseTo(0, 2)
  const sideColors = geometry.getAttribute('color')
  const mid = Array.from({ length: sideColors.count }, (_, i) => i)
    .find(i => Math.abs(geometry.getAttribute('position').getY(i)) < 1e-5)!
  // Override black preset should produce dark charcoal sidewall vertices, not white
  expect(sideColors.getX(mid)).toBeLessThan(0.1)
  expect(sideColors.getY(mid)).toBeLessThan(0.1)
  expect(sideColors.getZ(mid)).toBeLessThan(0.12)
  geometry.dispose()
})

test('top and bottom face UVs follow a single linear projection without local warping', () => {
  const width = 48, height = 32
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let y = 4; y < 28; y++) {
    for (let x = 5; x < 43; x++) {
      // Irregular L/notched tank silhouette to stress non-convex outline normals
      if (x > 30 && y < 12) continue
      if (x < 14 && y > 21) continue
      rgba.set([180, 155, 110, 255], (y * width + x) * 4)
    }
  }
  const { geometry } = buildTankPhotoSolid({ data: rgba, width, height }, '#363c44', { padU: 0.1, padV: 0.1 })
  const pos = geometry.getAttribute('position')
  const uv = geometry.getAttribute('uv')
  const topCapIndices: number[] = []
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(pos.getY(i) - 0.5) < 1e-5) topCapIndices.push(i)
  }
  expect(topCapIndices.length).toBeGreaterThan(6)
  // Fit linear U = a*X + b and V = c*Z + d from extreme points and confirm every cap vertex lies exactly on the line.
  const xs = topCapIndices.map(i => pos.getX(i))
  const zs = topCapIndices.map(i => pos.getZ(i))
  const minXi = topCapIndices[xs.indexOf(Math.min(...xs))]
  const maxXi = topCapIndices[xs.indexOf(Math.max(...xs))]
  const minZi = topCapIndices[zs.indexOf(Math.min(...zs))]
  const maxZi = topCapIndices[zs.indexOf(Math.max(...zs))]
  const slopeU = (uv.getX(maxXi) - uv.getX(minXi)) / (pos.getX(maxXi) - pos.getX(minXi))
  const slopeV = (uv.getY(maxZi) - uv.getY(minZi)) / (pos.getZ(maxZi) - pos.getZ(minZi))
  for (const i of topCapIndices) {
    const expectedU = uv.getX(minXi) + (pos.getX(i) - pos.getX(minXi)) * slopeU
    const expectedV = uv.getY(minZi) + (pos.getZ(i) - pos.getZ(minZi)) * slopeV
    expect(uv.getX(i)).toBeCloseTo(expectedU, 5)
    expect(uv.getY(i)).toBeCloseTo(expectedV, 5)
  }
  geometry.dispose()
})

test('removes narrow mounting tabs and evolves inner rings strictly inside the outer contour without spikes', () => {
  const width = 120, height = 64
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let y = 14; y < 52; y++) {
    for (let x = 14; x < 106; x++) {
      rgba.set([48, 52, 58, 255], (y * width + x) * 4)
    }
  }
  // Add two narrow triangular mounting tabs along the top edge (similar to MIA mounting ears)
  for (let tabX of [30, 88]) {
    for (let dy = 0; dy < 9; dy++) {
      const halfW = Math.max(1, Math.round((9 - dy) * 0.45))
      for (let dx = -halfW; dx <= halfW; dx++) {
        rgba.set([48, 52, 58, 255], ((14 - dy) * width + tabX + dx) * 4)
      }
    }
  }
  const { geometry } = buildTankPhotoSolid({ data: rgba, width, height }, '#363c44', { padU: 0.12, padV: 0.12 })
  geometry.computeBoundingBox()
  const pos = geometry.getAttribute('position')
  // Every ring vertex must stay inside the equator outer bounds (no outward-poking spikes or bow-tie folds)
  let eqMinX = Infinity, eqMaxX = -Infinity, eqMinZ = Infinity, eqMaxZ = -Infinity
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(pos.getY(i)) < 1e-5) {
      eqMinX = Math.min(eqMinX, pos.getX(i))
      eqMaxX = Math.max(eqMaxX, pos.getX(i))
      eqMinZ = Math.min(eqMinZ, pos.getZ(i))
      eqMaxZ = Math.max(eqMaxZ, pos.getZ(i))
    }
  }
  for (let i = 0; i < pos.count; i++) {
    expect(pos.getX(i)).toBeGreaterThanOrEqual(eqMinX - 1e-3)
    expect(pos.getX(i)).toBeLessThanOrEqual(eqMaxX + 1e-3)
    expect(pos.getZ(i)).toBeGreaterThanOrEqual(eqMinZ - 1e-3)
    expect(pos.getZ(i)).toBeLessThanOrEqual(eqMaxZ + 1e-3)
  }
  // Narrow mounting tabs should be cleaned off instead of protruding above y = 14/64 - 0.5
  expect(eqMinZ).toBeGreaterThan(10 / height - 0.5)
  geometry.dispose()
})
