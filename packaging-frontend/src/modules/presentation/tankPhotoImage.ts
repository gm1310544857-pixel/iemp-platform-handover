export type Crop = { x: number; y: number; width: number; height: number }
export type ImagePoint = { x: number; y: number }

export function makeCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

export function wholeImage(image: HTMLCanvasElement): Crop {
  return { x: 0, y: 0, width: image.width, height: image.height }
}

export function copyImage(image: HTMLCanvasElement, crop = wholeImage(image)) {
  const canvas = makeCanvas(crop.width, crop.height)
  canvas.getContext('2d')!.drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height)
  return canvas
}

export async function decodeTankPhoto(src: string) {
  const image = new Image()
  image.src = src
  await image.decode()
  const scale = Math.min(1, 1024 / Math.max(image.naturalWidth, image.naturalHeight))
  const canvas = makeCanvas(Math.max(1, Math.round(image.naturalWidth * scale)), Math.max(1, Math.round(image.naturalHeight * scale)))
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas
}

function isLikelyBackgroundColor(r: number, g: number, b: number) {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const delta = max - min
  const sat = max > 0 ? delta / max : 0
  // Pure/near-white or light neutral gray canvas background
  if (min >= 216 && delta <= 28) return true
  if (delta <= 14 && max >= 165) return true
  // Pure/near-black CAD viewport background
  if (max <= 28 && delta <= 14) return true
  // Chroma-key style saturated green / blue / magenta screen background
  const isGreenKey = g >= 115 && g - Math.max(r, b) >= 45 && sat >= 0.38
  const isBlueKey = b >= 120 && b - Math.max(r, g) >= 55 && sat >= 0.42
  return isGreenKey || isBlueKey
}

function colorClose(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number, tolerance: number) {
  const dr = Math.abs(r1 - r2)
  const dg = Math.abs(g1 - g2)
  const db = Math.abs(b1 - b2)
  return Math.max(dr, dg, db) <= tolerance && (dr * dr + dg * dg + db * db) <= tolerance * tolerance * 1.8
}

export function alphaBoundsPixels(data: Uint8ClampedArray, width: number, height: number): Crop | undefined {
  const total = width * height
  const alphaThreshold = 24
  let rawLeft = width, rawTop = height, rawRight = -1, rawBottom = -1
  let visibleCount = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < alphaThreshold) continue
      visibleCount++
      if (x < rawLeft) rawLeft = x
      if (x > rawRight) rawRight = x
      if (y < rawTop) rawTop = y
      if (y > rawBottom) rawBottom = y
    }
  }
  if (rawRight === -1) return undefined

  // Filter out tiny isolated corner specks/artifacts via connected components on a compact grid
  // so auto-crop tightly frames the real tank body instead of stray leftover pixels.
  const gridScale = Math.min(1, 256 / Math.max(width, height))
  const gw = Math.max(1, Math.round(width * gridScale))
  const gh = Math.max(1, Math.round(height * gridScale))
  const mask = new Uint8Array(gw * gh)
  for (let y = 0; y < height; y++) {
    const gy = Math.min(gh - 1, Math.floor(y * gridScale))
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < alphaThreshold) continue
      const gx = Math.min(gw - 1, Math.floor(x * gridScale))
      mask[gy * gw + gx] = 1
    }
  }
  const compId = new Int32Array(gw * gh)
  const queue = new Int32Array(gw * gh)
  const areas: number[] = [0]
  let maxArea = 0
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || compId[start]) continue
    const id = areas.length
    let tail = 0
    compId[start] = id
    queue[tail++] = start
    for (let head = 0; head < tail; head++) {
      const i = queue[head]
      const x = i % gw, y = Math.floor(i / gw)
      const visit = (ni: number) => {
        if (mask[ni] && !compId[ni]) { compId[ni] = id; queue[tail++] = ni }
      }
      if (x > 0) visit(i - 1)
      if (x < gw - 1) visit(i + 1)
      if (y > 0) visit(i - gw)
      if (y < gh - 1) visit(i + gw)
    }
    areas.push(tail)
    if (tail > maxArea) maxArea = tail
  }

  // Keep the main tank component plus meaningful secondary components (>= 0.4% of main area).
  const minKeepArea = Math.max(3, Math.floor(maxArea * 0.004))
  let left = width, top = height, right = -1, bottom = -1
  if (maxArea >= 6 && visibleCount > 16) {
    for (let y = 0; y < height; y++) {
      const gy = Math.min(gh - 1, Math.floor(y * gridScale))
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3] < alphaThreshold) continue
        const gx = Math.min(gw - 1, Math.floor(x * gridScale))
        if (areas[compId[gy * gw + gx]] < minKeepArea) continue
        if (x < left) left = x
        if (x > right) right = x
        if (y < top) top = y
        if (y > bottom) bottom = y
      }
    }
  }
  if (right === -1) { left = rawLeft; top = rawTop; right = rawRight; bottom = rawBottom }
  const x = Math.max(0, left - 2), y = Math.max(0, top - 2)
  return { x, y, width: Math.min(width, right + 3) - x, height: Math.min(height, bottom + 3) - y }
}

export function alphaBounds(image: HTMLCanvasElement): Crop | undefined {
  const { width, height } = image
  const { data } = image.getContext('2d')!.getImageData(0, 0, width, height)
  return alphaBoundsPixels(data, width, height)
}

export function removeEdgeBackgroundPixels(data: Uint8ClampedArray, width: number, height: number, tolerance: number) {
  const total = width * height
  const border: number[] = []
  for (let x = 0; x < width; x++) {
    border.push(x)
    if (height > 1) border.push((height - 1) * width + x)
  }
  for (let y = 1; y < height - 1; y++) {
    border.push(y * width)
    if (width > 1) border.push(y * width + width - 1)
  }

  let initialTransparentBorder = 0
  for (const idx of border) {
    if (data[idx * 4 + 3] < 32) initialTransparentBorder++
  }
  const hasPreExistingTransparency = initialTransparentBorder > border.length * 0.08

  const extTransparent = new Uint8Array(total)
  const bfsQueue = new Int32Array(total)

  function recomputeExteriorFrontier() {
    extTransparent.fill(0)
    let tail = 0
    for (const idx of border) {
      if (data[idx * 4 + 3] < 32 && !extTransparent[idx]) {
        extTransparent[idx] = 1
        bfsQueue[tail++] = idx
      }
    }
    for (let head = 0; head < tail; head++) {
      const p = bfsQueue[head]
      const x = p % width, y = Math.floor(p / width)
      const push = (np: number) => {
        if (!extTransparent[np] && data[np * 4 + 3] < 32) {
          extTransparent[np] = 1
          bfsQueue[tail++] = np
        }
      }
      if (x > 0) push(p - 1)
      if (x < width - 1) push(p + 1)
      if (y > 0) push(p - width)
      if (y < height - 1) push(p + width)
    }
    // Collect all opaque pixels touching the outer frame or any exterior transparent region.
    const frontier: number[] = []
    for (let y = 0; y < height; y++) {
      const row = y * width
      const onVertBorder = y === 0 || y === height - 1
      for (let x = 0; x < width; x++) {
        const p = row + x
        if (data[p * 4 + 3] < 32) continue
        if (onVertBorder || x === 0 || x === width - 1
            || extTransparent[p - 1] || extTransparent[p + 1]
            || extTransparent[p - width] || extTransparent[p + width]) {
          frontier.push(p)
        }
      }
    }
    return frontier
  }

  const removedColors: [number, number, number][] = []
  let removedAny = false

  // Up to 3 layered passes handle multi-layer backgrounds such as:
  // transparent margin -> green-screen backdrop -> white inner rectangle -> tank body.
  for (let pass = 0; pass < 3; pass++) {
    const frontier = recomputeExteriorFrontier()
    if (!frontier.length) break

    const buckets = new Map<number, { count: number; r: number; g: number; b: number }>()
    let dominant: { count: number; r: number; g: number; b: number } | undefined
    for (const p of frontier) {
      const i = p * 4
      const r = data[i], g = data[i + 1], b = data[i + 2]
      const key = (r >> 4) * 256 + (g >> 4) * 16 + (b >> 4)
      const bucket = buckets.get(key) ?? { count: 0, r: 0, g: 0, b: 0 }
      bucket.count++
      bucket.r += r
      bucket.g += g
      bucket.b += b
      buckets.set(key, bucket)
      if (!dominant || bucket.count > dominant.count) dominant = bucket
    }
    if (!dominant) break

    const ratio = dominant.count / frontier.length
    const red = Math.round(dominant.r / dominant.count)
    const green = Math.round(dominant.g / dominant.count)
    const blue = Math.round(dominant.b / dominant.count)

    // Pass 0 on an opaque-bordered image allows any uniform border color (>= 24% coverage).
    // Subsequent passes (or images already having outer transparency) only strip unmistakable
    // background layers (white, light gray, black, green/blue screen) so the tank shell stays intact.
    const requireBackgroundHeuristic = pass > 0 || hasPreExistingTransparency
    if (requireBackgroundHeuristic) {
      if (ratio < 0.22 || !isLikelyBackgroundColor(red, green, blue)) break
    } else if (ratio < 0.24) {
      return { changed: false, uncertain: true }
    }

    let remainingOpaque = 0
    for (let i = 3; i < data.length; i += 4) if (data[i] >= 32) remainingOpaque++

    const visited = new Uint8Array(total)
    const removedIndices: number[] = []
    let end = 0
    const enqueue = (p: number) => {
      if (visited[p]) return
      visited[p] = 1
      const i = p * 4
      if (data[i + 3] < 32 || colorClose(data[i], data[i + 1], data[i + 2], red, green, blue, tolerance)) {
        bfsQueue[end++] = p
        if (data[i + 3] > 0) removedIndices.push(p)
      }
    }
    for (const p of frontier) {
      const i = p * 4
      if (colorClose(data[i], data[i + 1], data[i + 2], red, green, blue, tolerance)) enqueue(p)
    }
    for (let current = 0; current < end; current++) {
      const p = bfsQueue[current]
      const x = p % width, y = Math.floor(p / width)
      if (x > 0) enqueue(p - 1)
      if (x < width - 1) enqueue(p + 1)
      if (y > 0) enqueue(p - width)
      if (y < height - 1) enqueue(p + width)
    }

    if (!removedIndices.length) break
    // Guard against wiping out the entire subject if the tank itself matches the border color.
    if (removedIndices.length > remainingOpaque * 0.94) {
      if (pass === 0 && !hasPreExistingTransparency) return { changed: false, uncertain: true }
      break
    }
    for (const p of removedIndices) data[p * 4 + 3] = 0
    removedColors.push([red, green, blue])
    removedAny = true
  }

  // Light 1px perimeter defringe to clean anti-aliased white/green halos left right next to transparent edges.
  if (removedColors.length > 0) {
    const fringeFrontier = recomputeExteriorFrontier()
    const fringeTol = Math.min(72, Math.round(tolerance * 1.2))
    const toClear: number[] = []
    for (const p of fringeFrontier) {
      const i = p * 4
      const r = data[i], g = data[i + 1], b = data[i + 2]
      if (removedColors.some(([br, bg, bb]) => colorClose(r, g, b, br, bg, bb, fringeTol))) {
        toClear.push(p)
      }
    }
    for (const p of toClear) data[p * 4 + 3] = 0
  }

  return { changed: removedAny, uncertain: false }
}

export function removeEdgeBackground(source: HTMLCanvasElement, tolerance: number) {
  const image = copyImage(source)
  const { width, height } = image
  const context = image.getContext('2d')!
  const pixels = context.getImageData(0, 0, width, height)
  const { changed, uncertain } = removeEdgeBackgroundPixels(pixels.data, width, height, tolerance)
  if (changed) context.putImageData(pixels, 0, 0)
  return { image, uncertain }
}

export function paintTankPhoto(image: HTMLCanvasElement, source: HTMLCanvasElement, from: ImagePoint, to: ImagePoint, radius: number, restore: boolean) {
  const context = image.getContext('2d')!
  context.save()
  context.beginPath()
  const distance = Math.hypot(to.x - from.x, to.y - from.y)
  const steps = Math.max(1, Math.ceil(distance / Math.max(1, radius / 3)))
  for (let step = 0; step <= steps; step++) {
    const x = from.x + (to.x - from.x) * step / steps
    const y = from.y + (to.y - from.y) * step / steps
    context.moveTo(x + radius, y)
    context.arc(x, y, radius, 0, Math.PI * 2)
  }
  if (restore) {
    context.clip()
    context.clearRect(0, 0, image.width, image.height)
    context.drawImage(source, 0, 0)
  } else {
    context.globalCompositeOperation = 'destination-out'
    context.fill()
  }
  context.restore()
}

export function tintTankPhoto(source: HTMLCanvasElement, hexColor: string) {
  const match = hexColor.trim().match(/^#?([0-9a-f]{6})$/i)
  if (!match) return copyImage(source)
  const hex = Number.parseInt(match[1], 16)
  const tr = (hex >> 16) & 255
  const tg = (hex >> 8) & 255
  const tb = hex & 255
  const canvas = copyImage(source)
  const context = canvas.getContext('2d')!
  const imageData = context.getImageData(0, 0, canvas.width, canvas.height)
  const { data } = imageData

  // Build luminance histogram of visible pixels to find the 85th-percentile shell surface brightness.
  const hist = new Uint32Array(256)
  let total = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 16) continue
    const bin = Math.min(255, Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]))
    hist[bin]++
    total++
  }
  if (!total) return canvas

  let acc = 0
  let p85 = 215
  const targetRank = total * 0.85
  for (let b = 0; b < 256; b++) {
    acc += hist[b]
    if (acc >= targetRank) { p85 = b; break }
  }
  const ref = Math.max(0.35, p85 / 255)
  const targetLum = (0.299 * tr + 0.587 * tg + 0.114 * tb) / 255
  const isDarkTarget = targetLum < 0.25

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 16) continue
    const lum = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255
    const rel = lum / ref
    // Preserve crisp line work & surface relief while mapping shell body brightness to the chosen color.
    const shade = rel <= 1
      ? 0.24 + 0.76 * Math.pow(Math.max(0, rel), 1.25)
      : 1 + 0.24 * Math.min(rel - 1, 0.8)
    const lift = isDarkTarget ? Math.max(0, rel - 0.9) : 0
    data[i] = Math.min(255, Math.round(tr * shade + lift * 24))
    data[i + 1] = Math.min(255, Math.round(tg * shade + lift * 26))
    data[i + 2] = Math.min(255, Math.round(tb * shade + lift * 28))
  }
  context.putImageData(imageData, 0, 0)
  return canvas
}

/**
 * Builds a padded seamless texture whose transparent margin smoothly bleeds from the tank's
 * perimeter pixels into the matched shell body color, eliminating any color seam between
 * the top/bottom faces and the blow-molded curved sidewalls.
 */
export function buildSeamlessTankFace(source: HTMLCanvasElement, matchedColor: string, padRatio = 0.12) {
  const padX = Math.max(8, Math.round(source.width * padRatio))
  const padY = Math.max(8, Math.round(source.height * padRatio))
  const fullWidth = source.width + padX * 2
  const fullHeight = source.height + padY * 2
  const canvas = makeCanvas(fullWidth, fullHeight)
  const ctx = canvas.getContext('2d')!

  // 1. Fill full canvas with the exact shell color extracted from the rendered face itself.
  ctx.fillStyle = matchedColor
  ctx.fillRect(0, 0, fullWidth, fullHeight)

  // 2. Softly bleed perimeter colors outward via a downsampled silhouette halo so edges never show hard cuts.
  const haloScale = Math.min(1, 96 / Math.max(fullWidth, fullHeight))
  const haloW = Math.max(4, Math.round(fullWidth * haloScale))
  const haloH = Math.max(4, Math.round(fullHeight * haloScale))
  const halo = makeCanvas(haloW, haloH)
  const hctx = halo.getContext('2d')!
  const hx = padX * haloScale, hy = padY * haloScale
  const hw = source.width * haloScale, hh = source.height * haloScale
  hctx.globalAlpha = 0.55
  for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2], [-1.5, -1.5], [1.5, -1.5], [-1.5, 1.5], [1.5, 1.5]]) {
    hctx.drawImage(source, hx + dx, hy + dy, hw, hh)
  }
  ctx.save()
  ctx.globalAlpha = 0.65
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(halo, 0, 0, fullWidth, fullHeight)
  ctx.restore()

  // 3. Draw the crisp tank photo centered inside the padded seamless canvas.
  ctx.drawImage(source, padX, padY)
  return {
    canvas,
    padU: padX / fullWidth,
    padV: padY / fullHeight,
  }
}
