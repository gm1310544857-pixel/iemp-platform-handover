import { BufferAttribute, BufferGeometry, MathUtils, MeshBasicMaterial } from 'three'
import { MarchingCubes } from 'three/examples/jsm/objects/MarchingCubes.js'

type Pixels = Pick<ImageData, 'width' | 'height' | 'data'>
export type TankView = 'top' | 'front' | 'end' | 'bottom'
export type ThreeViewImages = { front: string; end: string; bottom?: string }
type ProjectionImages = Record<Exclude<TankView, 'bottom'>, Pixels> & { bottom?: Pixels }
export type TankThreeViewBounds = {
  centerX: number; centerY: number; centerZ: number
  spanX: number; spanY: number; spanZ: number
}

const grid = 72
const margin = 2
const activeSpan = grid - margin * 2
const plane = grid * grid

function pixel(view: Pixels, u: number, v: number) {
  const x = Math.min(view.width - 1, Math.max(0, Math.floor(u * view.width)))
  const y = Math.min(view.height - 1, Math.max(0, Math.floor(v * view.height)))
  return (y * view.width + x) * 4
}

function fillInteriorHoles(binary: Uint8Array) {
  const outside = new Uint8Array(plane)
  const queue = new Int32Array(plane)
  let tail = 0
  const enqueue = (x: number, y: number) => {
    const idx = y * grid + x
    if (!binary[idx] && !outside[idx]) {
      outside[idx] = 1
      queue[tail++] = idx
    }
  }
  for (let x = 0; x < grid; x++) {
    enqueue(x, 0)
    enqueue(x, grid - 1)
  }
  for (let y = 1; y < grid - 1; y++) {
    enqueue(0, y)
    enqueue(grid - 1, y)
  }
  for (let head = 0; head < tail; head++) {
    const idx = queue[head]
    const x = idx % grid, y = Math.floor(idx / grid)
    if (x > 0) enqueue(x - 1, y)
    if (x < grid - 1) enqueue(x + 1, y)
    if (y > 0) enqueue(x, y - 1)
    if (y < grid - 1) enqueue(x, y + 1)
  }
  const filled = new Uint8Array(plane)
  for (let i = 0; i < plane; i++) filled[i] = outside[i] ? 0 : 1
  return filled
}

function mask(image: Pixels) {
  const original = new Uint8Array(plane)
  for (let y = margin; y < grid - margin; y++) {
    const v = (y - margin) / (activeSpan - 1)
    for (let x = margin; x < grid - margin; x++) {
      const u = (x - margin) / (activeSpan - 1)
      original[y * grid + x] = Number(image.data[pixel(image, u, v) + 3] >= 128)
    }
  }
  // Fill interior wireframe gaps before opening so transparent seams do not punch holes in the tank.
  const solid = fillInteriorHoles(original)
  const read = (data: Uint8Array, x: number, y: number) =>
    x >= 0 && y >= 0 && x < grid && y < grid && Boolean(data[y * grid + x])

  // Morphological opening removes detached marks, thin brackets, and slender protruding pipes.
  const radius = Math.max(image.width, image.height) > 64 ? 2 : 1
  const offsets: [number, number][] = []
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy <= radius * radius) offsets.push([dx, dy])
    }
  }
  const core = new Uint8Array(plane)
  let hasCore = false
  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      if (!offsets.every(([dx, dy]) => read(solid, x + dx, y + dy))) continue
      core[y * grid + x] = 1
      hasCore = true
    }
  }
  if (!hasCore) return solid
  const clean = new Uint8Array(plane)
  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      if (!core[y * grid + x]) continue
      for (const [dx, dy] of offsets) {
        const nx = x + dx, ny = y + dy
        if (nx >= 0 && ny >= 0 && nx < grid && ny < grid) clean[ny * grid + nx] = 1
      }
    }
  }
  return clean
}

// Felzenszwalb & Huttenlocher O(n) 1D Euclidean distance transform for continuous 2D SDFs.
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

function maskToSdf2d(binary: Uint8Array) {
  const pad = 4
  const pw = grid + pad * 2
  const padded = new Uint8Array(pw * pw)
  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      padded[(y + pad) * pw + (x + pad)] = binary[y * grid + x]
    }
  }
  const runEdt = (target: 0 | 1) => {
    const inf = 1e12
    const arr = new Float32Array(pw * pw)
    for (let i = 0; i < padded.length; i++) arr[i] = padded[i] === target ? 0 : inf
    const f = new Float32Array(pw), d = new Float32Array(pw), v = new Int32Array(pw), z = new Float32Array(pw + 1)
    for (let x = 0; x < pw; x++) {
      for (let y = 0; y < pw; y++) f[y] = arr[y * pw + x]
      edt1d(f, pw, d, v, z)
      for (let y = 0; y < pw; y++) arr[y * pw + x] = d[y]
    }
    for (let y = 0; y < pw; y++) {
      const row = y * pw
      for (let x = 0; x < pw; x++) f[x] = arr[row + x]
      edt1d(f, pw, d, v, z)
      for (let x = 0; x < pw; x++) arr[row + x] = Math.sqrt(d[x])
    }
    return arr
  }
  const dOut = runEdt(0)
  const dIn = runEdt(1)
  let field = new Float32Array(pw * pw)
  for (let i = 0; i < field.length; i++) {
    field[i] = padded[i] ? dOut[i] - 0.5 : -(dIn[i] - 0.5)
  }
  // Light 1-pass 2D SDF smoothing removes pixel staircasing while keeping crisp tank steps & contours.
  let next = new Float32Array(field.length)
  for (let pass = 0; pass < 1; pass++) {
    for (let y = 0; y < pw; y++) {
      const row = y * pw
      for (let x = 0; x < pw; x++) {
        const l = x > 0 ? field[row + x - 1] : field[row + x]
        const r = x < pw - 1 ? field[row + x + 1] : field[row + x]
        next[row + x] = (l + field[row + x] * 2 + r) * .25
      }
    }
    ;[field, next] = [next, field]
    for (let y = 0; y < pw; y++) {
      for (let x = 0; x < pw; x++) {
        const u = y > 0 ? field[(y - 1) * pw + x] : field[y * pw + x]
        const b = y < pw - 1 ? field[(y + 1) * pw + x] : field[y * pw + x]
        next[y * pw + x] = (u + field[y * pw + x] * 2 + b) * .25
      }
    }
    ;[field, next] = [next, field]
  }
  const out = new Float32Array(plane)
  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      out[y * grid + x] = field[(y + pad) * pw + (x + pad)]
    }
  }
  return out
}

// Smooth polynomial minimum for CSG intersection: rounds sharp 90° edges between views naturally.
function smoothMin(a: number, b: number, k: number) {
  if (k <= 0) return Math.min(a, b)
  const h = Math.max(k - Math.abs(a - b), 0) / k
  return Math.min(a, b) - h * h * k * 0.25
}

function mainBodyMask(sdfField: Float32Array) {
  const queue = new Int32Array(sdfField.length)
  const used = new Uint8Array(sdfField.length)
  let largest = new Int32Array()
  for (let start = 0; start < sdfField.length; start++) {
    if (sdfField[start] < 0 || used[start]) continue
    let tail = 0
    const enqueue = (i: number) => {
      if (sdfField[i] >= 0 && !used[i]) { used[i] = 1; queue[tail++] = i }
    }
    enqueue(start)
    for (let head = 0; head < tail; head++) {
      const i = queue[head]
      const x = i % grid, y = Math.floor(i / grid) % grid
      if (x > 0) enqueue(i - 1)
      if (x < grid - 1) enqueue(i + 1)
      if (y > 0) enqueue(i - grid)
      if (y < grid - 1) enqueue(i + grid)
      if (i >= plane) enqueue(i - plane)
      if (i + plane < sdfField.length) enqueue(i + plane)
    }
    if (tail > largest.length) largest = queue.slice(0, tail)
  }
  if (largest.length < sdfField.length * .012) throw new Error('Incompatible projection outlines')
  const keep = new Uint8Array(sdfField.length)
  for (const i of largest) keep[i] = 1
  return keep
}

// Weld MarchingCubes triangle soup and apply shrink-free Taubin smoothing so curved tank
// surfaces reflect studio lighting smoothly instead of showing faceted voxel ripples.
function weldAndTaubinSmooth(rawPositions: Float32Array, passes = 3) {
  const vertCount = rawPositions.length / 3
  const map = new Map<string, number>()
  const unique: number[] = []
  const indices = new Uint32Array(vertCount)
  for (let i = 0; i < vertCount; i++) {
    const x = rawPositions[i * 3], y = rawPositions[i * 3 + 1], z = rawPositions[i * 3 + 2]
    const key = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`
    let idx = map.get(key)
    if (idx === undefined) {
      idx = unique.length / 3
      map.set(key, idx)
      unique.push(x, y, z)
    }
    indices[i] = idx
  }
  const uCount = unique.length / 3
  const pos = new Float32Array(unique)
  const neighbors: number[][] = Array.from({ length: uCount }, () => [])
  const addEdge = (a: number, b: number) => {
    if (a === b) return
    if (!neighbors[a].includes(b)) neighbors[a].push(b)
    if (!neighbors[b].includes(a)) neighbors[b].push(a)
  }
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t], b = indices[t + 1], c = indices[t + 2]
    addEdge(a, b); addEdge(b, c); addEdge(c, a)
  }
  const tmp = new Float32Array(pos.length)
  const stepSmooth = (factor: number) => {
    for (let i = 0; i < uCount; i++) {
      const nb = neighbors[i]
      if (!nb.length) {
        tmp[i * 3] = pos[i * 3]; tmp[i * 3 + 1] = pos[i * 3 + 1]; tmp[i * 3 + 2] = pos[i * 3 + 2]
        continue
      }
      let ax = 0, ay = 0, az = 0
      for (const j of nb) { ax += pos[j * 3]; ay += pos[j * 3 + 1]; az += pos[j * 3 + 2] }
      const inv = 1 / nb.length
      tmp[i * 3] = pos[i * 3] + factor * (ax * inv - pos[i * 3])
      tmp[i * 3 + 1] = pos[i * 3 + 1] + factor * (ay * inv - pos[i * 3 + 1])
      tmp[i * 3 + 2] = pos[i * 3 + 2] + factor * (az * inv - pos[i * 3 + 2])
    }
    pos.set(tmp)
  }
  // Taubin lambda/mu alternating passes remove voxel staircase ripples while keeping crisp silhouette edges.
  for (let p = 0; p < passes; p++) {
    stepSmooth(0.36)
    stepSmooth(-0.38)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(pos, 3))
  geometry.setIndex(new BufferAttribute(indices, 1))
  geometry.computeVertexNormals()
  return geometry
}

export function buildTankThreeViews(images: ProjectionImages) {
  const sdfTop = maskToSdf2d(mask(images.top))
  const sdfFront = maskToSdf2d(mask(images.front))
  const sdfEnd = maskToSdf2d(mask(images.end))
  const sdfBottom = images.bottom && maskToSdf2d(mask(images.bottom))

  const sdf3d = new Float32Array(plane * grid).fill(-10)
  const filletK = 1.1
  for (let z = 1; z < grid - 1; z++) {
    for (let x = 1; x < grid - 1; x++) {
      let dPlan = sdfTop[z * grid + x]
      if (sdfBottom) dPlan = smoothMin(dPlan, sdfBottom[(grid - 1 - z) * grid + x], 0.9)
      if (dPlan < -2) continue
      for (let y = 1; y < grid - 1; y++) {
        const row = (grid - 1 - y) * grid
        const dFront = sdfFront[row + x]
        const dEnd = sdfEnd[row + (grid - 1 - z)]
        const dSide = smoothMin(dFront, dEnd, filletK)
        sdf3d[z * plane + y * grid + x] = smoothMin(dPlan, dSide, filletK)
      }
    }
  }

  const keep = mainBodyMask(sdf3d)
  for (let i = 0; i < sdf3d.length; i++) {
    if (!keep[i] && sdf3d[i] > 0) sdf3d[i] = -1
  }

  const material = new MeshBasicMaterial()
  const maxPolyCount = 140000
  const contour = new MarchingCubes(grid, material, false, false, maxPolyCount)
  contour.isolation = 10
  for (let i = 0; i < sdf3d.length; i++) {
    contour.field[i] = MathUtils.clamp(sdf3d[i] + 10, 0, 20)
  }
  // Keep outer voxel shell sealed at 0 so the extracted mesh is always closed and watertight.
  for (let z = 0; z < grid; z++) {
    for (let y = 0; y < grid; y++) {
      for (let x = 0; x < grid; x++) {
        if (x === 0 || y === 0 || z === 0 || x === grid - 1 || y === grid - 1 || z === grid - 1) {
          contour.field[z * plane + y * grid + x] = 0
        }
      }
    }
  }
  contour.update()
  const count = contour.geometry.drawRange.count
  if (!count || count >= maxPolyCount * 3) {
    contour.geometry.dispose()
    material.dispose()
    throw new Error('Unable to build surface from the outlines')
  }
  const rawPositions = new Float32Array(contour.geometry.getAttribute('position').array.slice(0, count * 3))
  contour.geometry.dispose()
  material.dispose()

  const geometry = weldAndTaubinSmooth(rawPositions, 2)
  // Scale active interior voxel indices [margin .. grid - 1 - margin] cleanly onto [-0.5, +0.5].
  const fullScale = 0.5 * ((grid - 1) / (activeSpan - 1))
  geometry.scale(fullScale, fullScale, fullScale)
  geometry.computeVertexNormals()
  geometry.computeBoundingBox()
  return geometry
}
