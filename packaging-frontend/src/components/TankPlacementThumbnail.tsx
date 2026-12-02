export type TankSize = { length: number; width: number; height: number }
export type TankOrientation = 'LWH+' | 'WLH+' | 'LHW+' | 'HLW+' | 'WHL+' | 'HWL+'
export const planarTankOrientation = (orientation: 0 | 90): TankOrientation => orientation === 0 ? 'LWH+' : 'WLH+'
type Point = [number, number, number]
type Pixel = [number, number]

// A chamfered tank envelope in original L/W/H coordinates. The flange marks
// the original top face so a rolled tank is distinguishable from a flat one.
const outline: Pixel[] = [
  [-0.37, -0.48], [0.33, -0.48], [0.49, -0.29], [0.49, 0.32],
  [0.34, 0.47], [-0.35, 0.47], [-0.49, 0.29], [-0.49, -0.31],
]
const axes = { L: 0, W: 1, H: 2 } as const
const projections: Record<TankOrientation, [number, number, number, number]> = {
  'LWH+': [axes.L, axes.W, axes.H, 1],
  'WLH+': [axes.W, axes.L, axes.H, -1],
  'LHW+': [axes.L, axes.H, axes.W, -1],
  'HLW+': [axes.H, axes.L, axes.W, 1],
  'WHL+': [axes.W, axes.H, axes.L, 1],
  'HWL+': [axes.H, axes.W, axes.L, -1],
}

const project = ([x, y, z]: Point): Pixel => [0.86 * (x - y), 0.38 * (x + y) - z]
const signedArea = (points: Pixel[]) => points.reduce((sum, [x, y], index) => {
  const [nextX, nextY] = points[(index + 1) % points.length]
  return sum + x * nextY - nextX * y
}, 0)

export function TankPlacementThumbnail({ orientation, size }: { orientation: TankOrientation; size: TankSize }) {
  const { length, width, height } = size
  if (![length, width, height].every(value => Number.isFinite(value) && value > 0)) return null
  const [xAxis, yAxis, zAxis, widthSign] = projections[orientation]
  const orient = (original: Point): Point => {
    const local = [original[0], original[1] * widthSign, original[2]]
    return [local[xAxis] * length, local[yAxis] * width, local[zAxis] * height]
  }
  const top = outline.map(([x, y]) => orient([x, y, 0.42]))
  const bottom = outline.map(([x, y]) => orient([x, y, -0.49]))
  const floorZ = Math.min(...top.concat(bottom).map(point => point[2]))
  const floor = ([[-0.6, -0.6], [0.6, -0.6], [0.6, 0.6], [-0.6, 0.6]] as Pixel[])
    .map(([x, y]) => project([x * length, y * width, floorZ]))
  const faces = [
    { points: top.map(project), fill: '#657d90' },
    { points: [...bottom].reverse().map(project), fill: '#334b60' },
    ...outline.map((_, index) => {
      const next = (index + 1) % outline.length
      return { points: [bottom[index], bottom[next], top[next], top[index]].map(project), fill: index % 2 ? '#3e596e' : '#516c80' }
    }),
  ]
  const allPoints = [...floor, ...faces.flatMap(face => face.points)]
  const xs = allPoints.map(point => point[0])
  const ys = allPoints.map(point => point[1])
  const minX = Math.min(...xs)
  const minY = Math.min(...ys)
  const spanX = Math.max(...xs) - minX
  const spanY = Math.max(...ys) - minY
  const scale = Math.min(84 / spanX, 48 / spanY)
  const pixels = (points: Pixel[]) => points.map(([x, y]) =>
    `${((x - minX - spanX / 2) * scale + 48).toFixed(2)},${((y - minY - spanY / 2) * scale + 30).toFixed(2)}`,
  ).join(' ')
  const flange = Array.from({ length: 16 }, (_, index) => {
    const angle = index * Math.PI / 8
    return project(orient([0.12 * Math.cos(angle), 0.14 * Math.sin(angle), 0.421]))
  })
  return <svg className="candidate-tank-thumbnail" role="img" aria-label="单件油箱摆放示意"
    viewBox="0 0 96 60" data-orientation={orientation} data-size={`${length}×${width}×${height}`}>
    <polygon points={pixels(floor)} fill="#e2ebf3" stroke="#b5c8d8" strokeDasharray="2 2" />
    {faces.map((face, index) => signedArea(face.points) > 0
      ? <polygon key={index} points={pixels(face.points)} fill={face.fill} stroke="#263e52" strokeLinejoin="round" strokeWidth=".7" />
      : null)}
    {signedArea(faces[0].points) > 0 && <polygon points={pixels(flange)} fill="#203549" stroke="#b7d0e2" strokeWidth=".9" />}
  </svg>
}
