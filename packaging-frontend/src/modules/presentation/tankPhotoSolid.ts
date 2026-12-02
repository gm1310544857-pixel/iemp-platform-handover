import { BufferGeometry, Color, Float32BufferAttribute, MathUtils, ShapeUtils, SRGBColorSpace, Vector2 } from 'three'

type Point = [number, number]
type Pixels = Pick<ImageData, 'data' | 'width' | 'height'>
export type TankPhotoBounds = { centerX: number; centerZ: number; spanX: number; spanZ: number }
export type TankPhotoUvPad = { padU: number; padV: number }

function fillBinaryHoles(filled: Uint8Array, width: number, height: number) {
  const outside = new Uint8Array(filled.length)
  const queue = new Int32Array(filled.length)
  let tail = 0
  const enqueue = (x: number, y: number) => {
    const idx = y * width + x
    if (!filled[idx] && !outside[idx]) {
      outside[idx] = 1
      queue[tail++] = idx
    }
  }
  for (let x = 0; x < width; x++) {
    enqueue(x, 0)
    enqueue(x, height - 1)
  }
  for (let y = 1; y < height - 1; y++) {
    enqueue(0, y)
    enqueue(width - 1, y)
  }
  for (let head = 0; head < tail; head++) {
    const idx = queue[head]
    const x = idx % width, y = Math.floor(idx / width)
    if (x > 0) enqueue(x - 1, y)
    if (x < width - 1) enqueue(x + 1, y)
    if (y > 0) enqueue(x, y - 1)
    if (y < height - 1) enqueue(x, y + 1)
  }
  const solid = new Uint8Array(filled.length)
  for (let i = 0; i < filled.length; i++) solid[i] = outside[i] ? 0 : 1
  return solid
}

function shellMask({ data, width, height }: Pixels) {
  const raw = Uint8Array.from({ length: width * height }, (_, i) => Number(data[i * 4 + 3] >= 128))
  const filled = fillBinaryHoles(raw, width, height)
  const core = new Uint8Array(filled.length)
  const rounded = new Uint8Array(filled.length)
  const maxDim = Math.max(width, height)
  // On real full-resolution samples (> 48px), use a 3.8% opening radius to cleanly remove narrow
  // mounting ears, protruding brackets, and thin pipes so they never poke out as sharp spikes.
  const radius = maxDim > 48
    ? Math.max(2, Math.round(maxDim * .038))
    : Math.max(1, Math.round(maxDim * .018))
  const neighbors: Point[] = []
  for (let y = -radius; y <= radius; y++) {
    for (let x = -radius; x <= radius; x++) {
      if (x * x + y * y <= radius * radius) neighbors.push([x, y])
    }
  }
  let hasCore = false
  for (let y = radius; y < height - radius; y++) {
    for (let x = radius; x < width - radius; x++) {
      if (!neighbors.every(([dx, dy]) => filled[(y + dy) * width + x + dx])) continue
      core[y * width + x] = 1
      hasCore = true
    }
  }
  if (!hasCore) return filled
  for (let y = radius; y < height - radius; y++) {
    for (let x = radius; x < width - radius; x++) {
      if (!core[y * width + x]) continue
      for (const [dx, dy] of neighbors) rounded[(y + dy) * width + x + dx] = 1
    }
  }
  return rounded
}

// Felzenszwalb & Huttenlocher O(n) 1D squared Euclidean distance transform.
function edt1d(f: Float32Array, n: number, out: Float32Array, v: Int32Array, z: Float32Array) {
  let k = 0
  v[0] = 0
  z[0] = -Infinity
  z[1] = Infinity
  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
    while (s <= z[k]) {
      k--
      s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
    }
    k++
    v[k] = q
    z[k] = s
    z[k + 1] = Infinity
  }
  k = 0
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++
    const dx = q - v[k]
    out[q] = dx * dx + f[v[k]]
  }
}

function edt2d(mask: Uint8Array, width: number, height: number, targetValue: 0 | 1) {
  const inf = 1e12
  const grid = new Float32Array(width * height)
  for (let i = 0; i < mask.length; i++) grid[i] = mask[i] === targetValue ? 0 : inf
  const maxDim = Math.max(width, height)
  const f = new Float32Array(maxDim)
  const d = new Float32Array(maxDim)
  const v = new Int32Array(maxDim)
  const z = new Float32Array(maxDim + 1)
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) f[y] = grid[y * width + x]
    edt1d(f, height, d, v, z)
    for (let y = 0; y < height; y++) grid[y * width + x] = d[y]
  }
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) f[x] = grid[row + x]
    edt1d(f, width, d, v, z)
    for (let x = 0; x < width; x++) grid[row + x] = Math.sqrt(d[x])
  }
  return grid
}

function buildSignedDistanceField(mask: Uint8Array, width: number, height: number, smoothPasses: number) {
  const pad = 8
  const pw = width + pad * 2
  const ph = height + pad * 2
  const padded = new Uint8Array(pw * ph)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      padded[(y + pad) * pw + (x + pad)] = mask[y * width + x]
    }
  }
  const distToOutside = edt2d(padded, pw, ph, 0)
  const distToInside = edt2d(padded, pw, ph, 1)
  let field = new Float32Array(pw * ph)
  for (let i = 0; i < field.length; i++) {
    field[i] = padded[i] ? distToOutside[i] - 0.5 : -(distToInside[i] - 0.5)
  }
  let next = new Float32Array(field.length)
  for (let pass = 0; pass < smoothPasses; pass++) {
    for (let y = 0; y < ph; y++) {
      const row = y * pw
      for (let x = 0; x < pw; x++) {
        const l = x > 0 ? field[row + x - 1] : field[row + x]
        const r = x < pw - 1 ? field[row + x + 1] : field[row + x]
        next[row + x] = (l + field[row + x] * 2 + r) * .25
      }
    }
    ;[field, next] = [next, field]
    for (let y = 0; y < ph; y++) {
      for (let x = 0; x < pw; x++) {
        const u = y > 0 ? field[(y - 1) * pw + x] : field[y * pw + x]
        const b = y < ph - 1 ? field[(y + 1) * pw + x] : field[y * pw + x]
        next[y * pw + x] = (u + field[y * pw + x] * 2 + b) * .25
      }
    }
    ;[field, next] = [next, field]
  }
  const sample = (x: number, y: number) => {
    const px = MathUtils.clamp(x + pad - .5, 0, pw - 1.001)
    const py = MathUtils.clamp(y + pad - .5, 0, ph - 1.001)
    const x0 = Math.floor(px), y0 = Math.floor(py)
    const fx = px - x0, fy = py - y0
    const i00 = y0 * pw + x0
    const top = field[i00] * (1 - fx) + field[i00 + 1] * fx
    const bot = field[i00 + pw] * (1 - fx) + field[i00 + pw + 1] * fx
    return top * (1 - fy) + bot * fy
  }
  const gradient = (x: number, y: number): [number, number] => {
    const gx = (sample(x + 1, y) - sample(x - 1, y)) * .5
    const gy = (sample(x, y + 1) - sample(x, y - 1)) * .5
    const len = Math.hypot(gx, gy)
    return len > 1e-5 ? [gx / len, gy / len] : [0, 0]
  }
  const smoothedMask = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      smoothedMask[y * width + x] = Number(field[(y + pad) * pw + (x + pad)] >= 0)
    }
  }
  return { sample, gradient, smoothedMask }
}

// Trace cell edges so each closed loop follows the alpha mask, even around concave cuts.
function exteriorOutline(filled: Uint8Array, width: number, height: number): Point[] {
  const stride = width + 1
  const edges = new Uint8Array(stride * (height + 1))
  const increments = [1, stride, -1, -stride]
  const opaque = (x: number, y: number) => x >= 0 && x < width && y >= 0 && y < height && filled[y * width + x]

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!opaque(x, y)) continue
      const vertex = y * stride + x
      if (!opaque(x, y - 1)) edges[vertex] |= 1
      if (!opaque(x + 1, y)) edges[vertex + 1] |= 2
      if (!opaque(x, y + 1)) edges[vertex + stride + 1] |= 4
      if (!opaque(x - 1, y)) edges[vertex + stride] |= 8
    }
  }

  let largest: Point[] = []
  let largestArea = 0
  for (let first = 0; first < edges.length; first++) {
    while (edges[first]) {
      const points: Point[] = []
      let vertex = first
      let direction = [0, 1, 2, 3].find(value => edges[first] & (1 << value))!
      let area = 0
      do {
        const x = vertex % stride, y = Math.floor(vertex / stride)
        points.push([x, y])
        edges[vertex] &= ~(1 << direction)
        const next = vertex + increments[direction]
        area += x * Math.floor(next / stride) - y * (next % stride)
        vertex = next
        if (vertex === first) break
        // Follow the rightmost edge at a corner shared by diagonally adjacent pixels.
        direction = [(direction + 1) % 4, direction, (direction + 3) % 4, (direction + 2) % 4]
          .find(value => edges[vertex] & (1 << value)) ?? -1
      } while (direction >= 0)
      if (vertex === first && area > largestArea) {
        largestArea = area
        largest = points
      }
    }
  }
  return largest
}

function simplify(points: Point[]): Point[] {
  const [first, last] = [points[0], points[points.length - 1]]
  const dx = last[0] - first[0], dy = last[1] - first[1]
  const lengthSquared = dx * dx + dy * dy
  let furthest = 0
  let maxDistance = 0.85 ** 2
  for (let i = 1; i < points.length - 1; i++) {
    const x = points[i][0] - first[0], y = points[i][1] - first[1]
    const projection = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, (x * dx + y * dy) / lengthSquared))
    const distance = (x - dx * projection) ** 2 + (y - dy * projection) ** 2
    if (distance > maxDistance) { furthest = i; maxDistance = distance }
  }
  if (!furthest) return [first, last]
  return simplify(points.slice(0, furthest + 1)).slice(0, -1).concat(simplify(points.slice(furthest)))
}

function resampleLoop(points: Point[], targetCount: number): Point[] {
  if (points.length <= 6 || points.length === targetCount) return points
  const cumLen = [0]
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length]
    cumLen.push(cumLen[i] + Math.hypot(b[0] - a[0], b[1] - a[1]))
  }
  const total = cumLen[points.length]
  if (total < 1e-6) return points
  const out: Point[] = []
  let seg = 0
  for (let k = 0; k < targetCount; k++) {
    const dist = (k / targetCount) * total
    while (seg < points.length - 1 && cumLen[seg + 1] < dist) seg++
    const segLen = cumLen[seg + 1] - cumLen[seg]
    const t = segLen > 1e-6 ? (dist - cumLen[seg]) / segLen : 0
    const a = points[seg], b = points[(seg + 1) % points.length]
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
  }
  return out
}

function smoothContour(points: Point[], iterations = 2): Point[] {
  // Keep simple geometric shapes (<= 6 corners) crisp; smooth real organic tank outlines with Chaikin cuts.
  if (points.length <= 6) return points
  let current = points
  for (let iter = 0; iter < iterations; iter++) {
    const next: Point[] = []
    for (let i = 0; i < current.length; i++) {
      const a = current[i]
      const b = current[(i + 1) % current.length]
      next.push([a[0] * .75 + b[0] * .25, a[1] * .75 + b[1] * .25])
      next.push([a[0] * .25 + b[0] * .75, a[1] * .25 + b[1] * .75])
    }
    current = next
    if (current.length > 160) break
  }
  return resampleLoop(current, Math.min(128, Math.max(64, current.length)))
}

export function tankPhotoColor({ data }: Pixels) {
  let opaque = 0
  let dark = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 224) continue
    opaque++
    if (Math.max(data[i], data[i + 1], data[i + 2]) < 52) dark++
  }
  const isDarkTank = opaque > 0 && dark / opaque >= 0.2
  const groups = new Map<number, { weight: number; red: number; green: number; blue: number }>()
  let dominant: { weight: number; red: number; green: number; blue: number } | undefined
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 224) continue
    const red = data[i], green = data[i + 1], blue = data[i + 2]
    const max = Math.max(red, green, blue)
    const min = Math.min(red, green, blue)
    const sat = max > 0 ? (max - min) / max : 0
    const val = max / 255
    // Downweight specular highlights, white cutouts, and (for non-black tanks) dark wireframe lines
    // so both bright colored shells and black HDPE tanks extract their true body color.
    let weight = isDarkTank ? 1 : 1 + 0.8 * sat
    if (val > 0.94 && sat < 0.25) weight = 0.04
    else if (val > 0.95) weight = 0.16
    else if (!isDarkTank && val < 0.16) weight = 0.15
    const key = (red >> 5) * 64 + (green >> 5) * 8 + (blue >> 5)
    const group = groups.get(key) ?? { weight: 0, red: 0, green: 0, blue: 0 }
    group.weight += weight
    group.red += red * weight
    group.green += green * weight
    group.blue += blue * weight
    groups.set(key, group)
    if (!dominant || group.weight > dominant.weight) dominant = group
  }
  if (!dominant) return '#8b9296'
  const { weight, red, green, blue } = dominant
  return `rgb(${[red, green, blue].map(value => Math.round(value / weight)).join(', ')})`
}

function outlineColor(pixels: Pixels, x: number, y: number, fallback: Color, preserveDark: boolean) {
  const left = Math.floor(x - .5), top = Math.floor(y - .5)
  const fx = x - .5 - left, fy = y - .5 - top
  const mixed = new Color(0, 0, 0)
  const pixel = new Color()
  for (let dy = 0; dy < 2; dy++) {
    for (let dx = 0; dx < 2; dx++) {
      const col = MathUtils.clamp(left + dx, 0, pixels.width - 1)
      const row = MathUtils.clamp(top + dy, 0, pixels.height - 1)
      const i = (row * pixels.width + col) * 4
      const { data } = pixels
      const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3] / 255
      const max = Math.max(r, g, b), min = Math.min(r, g, b)
      const sat = max > 0 ? (max - min) / max : 0
      const val = max / 255
      // Ignore anti-aliased white fringes and (for lighter shells) dark outlines near the edge.
      const cleanAlpha = (val > 0.94 && sat < 0.25) || (!preserveDark && val < 0.12) ? a * 0.15 : a
      const weight = (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy)
      pixel.setRGB(r / 255, g / 255, b / 255, SRGBColorSpace).lerp(fallback, 1 - cleanAlpha)
      mixed.add(pixel.multiplyScalar(weight))
    }
  }
  return mixed
}

function addWallColors(
  geometry: BufferGeometry,
  footprint: Point[],
  pixels: Pixels,
  color: string,
  ringVertexCount: number,
  solidOverride: boolean,
) {
  const theme = new Color(color)
  const themeHsl = { h: 0, s: 0, l: 0 }
  theme.getHSL(themeHsl)
  const isDarkBody = themeHsl.l < 0.12
  let body = theme.clone()
  let shoulders: Color[] | undefined

  if (!solidOverride) {
    const depth = Math.max(2.2, Math.min(pixels.width, pixels.height) * .06)
    const rawShoulders = footprint.map(([x, y], i) => {
      const [px, py] = footprint[(i + footprint.length - 1) % footprint.length]
      const [nx, ny] = footprint[(i + 1) % footprint.length]
      const inward = new Vector2(py - y, x - px).normalize()
        .add(new Vector2(y - ny, nx - x).normalize())
      if (inward.lengthSq() < 1e-6) inward.set(py - y, x - px)
      inward.normalize()
      const sample = (distance: number) => outlineColor(pixels, x + inward.x * distance, y + inward.y * distance, theme, isDarkBody)
      return sample(depth).lerp(sample(depth * 1.85), .5)
    })
    // Smooth shoulder colors around the perimeter to prevent isolated brackets/clips from streaking the wall.
    shoulders = rawShoulders.map((_, i) => {
      const prev = rawShoulders[(i + rawShoulders.length - 1) % rawShoulders.length]
      const curr = rawShoulders[i]
      const next = rawShoulders[(i + 1) % rawShoulders.length]
      return prev.clone().multiplyScalar(.25).add(curr.clone().multiplyScalar(.5)).add(next.clone().multiplyScalar(.25))
    })
    const shoulderMean = shoulders.reduce((sum, sample) => sum.add(sample), new Color(0, 0, 0))
      .multiplyScalar(1 / shoulders.length)
    // Keep the extruded wall anchored to the image's dominant theme color.
    body = theme.clone().lerp(shoulderMean, .24)
  }

  // Gently preserve chroma against ACES filmic highlight desaturation and studio environment reflections.
  const hsl = { h: 0, s: 0, l: 0 }
  body.getHSL(hsl)
  if (hsl.s > 0.08) body.setHSL(hsl.h, Math.min(1, hsl.s * 1.14), hsl.l)
  // Keep very dark/black shells rich charcoal with visible curved highlights instead of crushing to flat black.
  if (hsl.l < 0.06) body.setHSL(hsl.h, hsl.s, Math.max(hsl.l, 0.022))
  const darkBoost = 1 - MathUtils.smoothstep(hsl.l, 0.04, 0.24)
  const baseMinAlbedo = MathUtils.lerp(.60, .92, darkBoost)
  const baseMaxAlbedo = MathUtils.lerp(.70, 1.0, darkBoost)
  const colors: number[] = []
  const positions = geometry.getAttribute('position')
  const tone = new Color()
  for (let i = 0; i < positions.count; i++) {
    const edge = (i % ringVertexCount) % footprint.length
    const absY = Math.abs(positions.getY(i))
    const shoulderBlend = MathUtils.smoothstep(absY, .22, .40)
    // Subtle blow-molded parting line shading around y = 0 and calibrated albedo for studio PBR lighting
    // so both bright colored shells and black HDPE tanks match their top photo without washing out or crushing.
    const seamShade = 1 - .07 * Math.exp(-((absY / .055) ** 2))
    const albedo = MathUtils.lerp(baseMinAlbedo, baseMaxAlbedo, shoulderBlend) * seamShade
    tone.copy(body)
    if (shoulders) tone.lerp(shoulders[edge], .16 + .16 * shoulderBlend)
    tone.multiplyScalar(albedo)
    colors.push(tone.r, tone.g, tone.b)
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
}

export function buildTankPhotoSolid(pixels: Pixels, overrideColor?: string, uvPad: TankPhotoUvPad = { padU: 0, padV: 0 }) {
  const { width, height } = pixels
  const baseMask = shellMask(pixels)
  const isRealSample = Math.max(width, height) > 48
  const sdf = buildSignedDistanceField(baseMask, width, height, isRealSample ? 3 : 1)
  const contourMask = isRealSample ? sdf.smoothedMask : baseMask
  const loop = exteriorOutline(contourMask, width, height)
  const trimmed = loop.length ? simplify([...loop, loop[0]]).slice(0, -1) : []
  const rawFootprint: Point[] = trimmed.length >= 3 ? trimmed : [[0, 0], [width, 0], [width, height], [0, height]]
  const footprint = smoothContour(rawFootprint, 2)
  const outline = footprint.map(([x, y]) => new Vector2(x / width - .5, y / height - .5))
  const center = outline.reduce((sum, point) => sum.add(point), new Vector2()).divideScalar(outline.length)
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
  for (const point of outline) {
    if (point.x < minX) minX = point.x
    if (point.x > maxX) maxX = point.x
    if (point.y < minZ) minZ = point.y
    if (point.y > maxZ) maxZ = point.y
  }
  const bounds: TankPhotoBounds = {
    centerX: (minX + maxX) / 2,
    centerZ: (minZ + maxZ) / 2,
    spanX: Math.max(1e-4, maxX - minX),
    spanZ: Math.max(1e-4, maxZ - minZ),
  }
  const count = outline.length
  const minorSpanPx = Math.min(bounds.spanX * width, bounds.spanZ * height)
  const maxFilletPx = Math.max(2, minorSpanPx * .165)

  // Compute smoothed outward normals for seamless sidewall UV bleeding into the padded color margin.
  const rawInward = outline.map((pt, i) => {
    const prev = outline[(i + count - 1) % count]
    const next = outline[(i + 1) % count]
    const n1 = new Vector2(prev.y - pt.y, pt.x - prev.x)
    const n2 = new Vector2(pt.y - next.y, next.x - pt.x)
    if (n1.lengthSq() > 1e-10) n1.normalize()
    if (n2.lengthSq() > 1e-10) n2.normalize()
    const sum = n1.add(n2)
    return sum.lengthSq() > 1e-8 ? sum.normalize() : center.clone().sub(pt).normalize()
  })
  let inwardNormals = rawInward
  for (let pass = 0; pass < 2; pass++) {
    inwardNormals = inwardNormals.map((curr, i) => {
      const prev = inwardNormals[(i + count - 1) % count]
      const next = inwardNormals[(i + 1) % count]
      const blended = prev.clone().multiplyScalar(.25).add(curr.clone().multiplyScalar(.5)).add(next.clone().multiplyScalar(.25))
      return blended.lengthSq() > 1e-8 ? blended.normalize() : curr.clone()
    })
  }

  // C2-continuous blow-molded fuel tank half-height profile (strictly symmetric around y = 0):
  // Smooth convex equator -> gentle drafted belly -> generous automotive R-fillet shoulder -> flat face.
  const half: readonly [number, number][] = [
    [0.000, 0.000],
    [0.080, 0.016],
    [0.165, 0.048],
    [0.245, 0.100],
    [0.315, 0.180], // shoulder fillet boundary (index 4 in half)
    [0.375, 0.305],
    [0.425, 0.475],
    [0.450, 0.595],
    [0.480, 0.790],
    [0.500, 1.000],
  ]
  const shoulderHalfIndex = 4

  // Evolve concentric blow-molded rings inward along the smoothed 2D Euclidean SDF gradient with
  // tangential relaxation so narrow ears and concave corners stay 100% smooth and self-intersection-free.
  const halfRingsPx: Point[][] = [footprint.map(([x, y]): Point => [x, y])]
  for (let r = 1; r < half.length; r++) {
    const targetDist = half[r][1] * maxFilletPx
    let current = halfRingsPx[r - 1].map(([x, y]): Point => [x, y])
    const maxStep = Math.max(.35, maxFilletPx * .18)
    for (let iter = 0; iter < 6; iter++) {
      const moved: Point[] = current.map(([x, y]) => {
        const d = sdf.sample(x, y)
        if (d >= targetDist) return [x, y]
        const [gx, gy] = sdf.gradient(x, y)
        const step = Math.min(targetDist - d, maxStep)
        return [x + gx * step, y + gy * step]
      })
      if (count > 6) {
        // Light Laplacian tangential relaxation prevents vertex bunching or bow-tie folds at high-curvature bends.
        current = moved.map((pt, i) => {
          const prev = moved[(i + count - 1) % count]
          const next = moved[(i + 1) % count]
          return [
            prev[0] * .2 + pt[0] * .6 + next[0] * .2,
            prev[1] * .2 + pt[1] * .6 + next[1] * .2,
          ]
        })
      } else {
        current = moved
      }
    }
    halfRingsPx.push(current)
  }

  const halfRings = halfRingsPx.map(ring => ring.map(([x, y]) => new Vector2(x / width - .5, y / height - .5)))
  const profile: { y: number; points: Vector2[] }[] = [
    ...half.slice(1).reverse().map(([y], idx) => ({ y: -y, points: halfRings[half.length - 1 - idx] })),
    ...half.map(([y], idx) => ({ y, points: halfRings[idx] })),
  ]
  const lowerShoulderRing = (half.length - 1) - shoulderHalfIndex
  const upperShoulderRing = (half.length - 1) + shoulderHalfIndex
  const shoulderPoints = halfRings[shoulderHalfIndex]
  const capPoints = halfRings[half.length - 1]
  const triangles = ShapeUtils.triangulateShape(capPoints, [])

  // Compute exact shoulder bounding box so every top/bottom cap and shoulder vertex uses a single
  // global linear affine projection from (pos.x, pos.y) -> (u, v). This guarantees zero UV warping
  // or shear distortion on internal circular features (e.g. fuel pump rings) across large cap triangles.
  let shMinX = Infinity, shMaxX = -Infinity, shMinZ = Infinity, shMaxZ = -Infinity
  for (const pt of shoulderPoints) {
    if (pt.x < shMinX) shMinX = pt.x
    if (pt.x > shMaxX) shMaxX = pt.x
    if (pt.y < shMinZ) shMinZ = pt.y
    if (pt.y > shMaxZ) shMaxZ = pt.y
  }
  const shSpanX = Math.max(1e-4, shMaxX - shMinX)
  const shSpanZ = Math.max(1e-4, shMaxZ - shMinZ)
  const projectFaceUv0 = (pos: Vector2): [number, number] => {
    const ux = minX + ((pos.x - shMinX) / shSpanX) * bounds.spanX
    const uy = minZ + ((pos.y - shMinZ) / shSpanZ) * bounds.spanZ
    return [ux + .5, .5 - uy]
  }

  const { padU, padV } = uvPad
  const scaleU = 1 - 2 * padU
  const scaleV = 1 - 2 * padV
  const mapToTextureUv = (u0: number, v0: number): [number, number] => [
    MathUtils.clamp(padU + u0 * scaleU, 0.002, 0.998),
    MathUtils.clamp(padV + v0 * scaleV, 0.002, 0.998),
  ]

  // Map points on the top/bottom cap and rounded shoulders via the distortion-free linear projection,
  // while sidewall rings smoothly glide outward from the shoulder UV into the padded seamless color halo.
  const uvForRingPoint = (index: number, y: number, pos: Vector2): [number, number] => {
    const absY = Math.abs(y)
    if (absY >= half[shoulderHalfIndex][0] - 1e-5) {
      const [u0, v0] = projectFaceUv0(pos)
      return mapToTextureUv(u0, v0)
    }
    const [baseU0, baseV0] = projectFaceUv0(shoulderPoints[index])
    const wallProgress = 1 - MathUtils.smoothstep(absY, .08, half[shoulderHalfIndex][0])
    const outward = inwardNormals[index].clone().negate()
    const bleedU = padU > 0 ? padU * .82 / Math.max(scaleU, .1) : 0
    const bleedV = padV > 0 ? padV * .82 / Math.max(scaleV, .1) : 0
    const u0 = baseU0 + outward.x * bleedU * wallProgress
    const v0 = baseV0 - outward.y * bleedV * wallProgress
    return mapToTextureUv(u0, v0)
  }

  const positions: number[] = [], uv: number[] = []
  for (const { y, points } of profile) {
    for (let i = 0; i < count; i++) {
      const pos = points[i]
      positions.push(pos.x, y, pos.y)
      const [u, v] = uvForRingPoint(i, y, pos)
      uv.push(u, v)
    }
  }

  // Dedicated flat cap rings so the top and bottom faces keep crisp uniform normals while
  // the curved shoulder and blow-molded sidewall share smooth continuous normals.
  const bottomCapOffset = profile.length * count
  const topCapOffset = (profile.length + 1) * count
  for (const y of [-.5, .5]) {
    for (let i = 0; i < count; i++) {
      const pos = capPoints[i]
      positions.push(pos.x, y, pos.y)
      const [u, v] = uvForRingPoint(i, y, pos)
      uv.push(u, v)
    }
  }

  const indices: number[] = []
  const pushRingBand = (fromRing: number, toRing: number) => {
    for (let ring = fromRing; ring < toRing; ring++) {
      for (let i = 0; i < count; i++) {
        const a = ring * count + i, b = ring * count + (i + 1) % count
        indices.push(a, a + count, b + count, a, b + count, b)
      }
    }
  }

  const capTriangles: [number, number, number][] = triangles.map(([a, b, c]) => {
    const area = capPoints[b].clone().sub(capPoints[a]).cross(capPoints[c].clone().sub(capPoints[a]))
    return area > 0 ? [a, b, c] : [a, c, b]
  })

  // Group 0 (material 0): bottom textured face + lower R-fillet shoulder
  const lowerStart = indices.length
  for (const [a, b, c] of capTriangles) indices.push(bottomCapOffset + a, bottomCapOffset + b, bottomCapOffset + c)
  pushRingBand(0, lowerShoulderRing)
  const lowerCount = indices.length - lowerStart

  // Group 1 (material 0): top textured face + upper R-fillet shoulder (exact mirror of bottom)
  const upperStart = indices.length
  for (const [a, b, c] of capTriangles) indices.push(topCapOffset + a, topCapOffset + c, topCapOffset + b)
  pushRingBand(upperShoulderRing, profile.length - 1)
  const upperCount = indices.length - upperStart

  // Group 2 (material 1): blow-molded draft wall + parting bead
  const wallStart = indices.length
  pushRingBand(lowerShoulderRing, upperShoulderRing)
  const wallCount = indices.length - wallStart

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.setIndex(indices)
  geometry.addGroup(lowerStart, lowerCount, 0)
  geometry.addGroup(upperStart, upperCount, 0)
  geometry.addGroup(wallStart, wallCount, 1)
  geometry.computeVertexNormals()
  const color = overrideColor ?? tankPhotoColor(pixels)
  addWallColors(geometry, footprint, pixels, color, count, Boolean(overrideColor))
  return { geometry, color, bounds }
}
