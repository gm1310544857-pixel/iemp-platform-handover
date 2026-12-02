export type Point = readonly [length: number, width: number, height: number]
export type Footprint = { front: number; back: number; left: number; right: number }

export const tankFaces = { front: '#b6cfe0', side: '#8dacbf', top: '#e3f0f8', edge: '#40647b' }
export const deckFaces = { front: '#a7b8c4', side: '#8198a8', top: '#dee7ed', edge: '#697e8c' }

export function project([length, width, height]: Point) {
  return [83 + 0.96 * length + 1.08 * width, 350 - 0.41 * length + 0.29 * width - 1.12 * height]
}

export function polygon(...points: Point[]) {
  return points.map(point => project(point).join(',')).join(' ')
}

export function ClearanceBlock({ footprint, bottom, top, faces }: {
  footprint: Footprint; bottom: number; top: number; faces: typeof tankFaces
}) {
  const { front, back, left, right } = footprint
  return <g stroke={faces.edge} strokeWidth="1.3" strokeLinejoin="round">
    <polygon fill={faces.front} points={polygon([front, left, bottom], [front, right, bottom], [front, right, top], [front, left, top])} />
    <polygon fill={faces.side} points={polygon([front, right, bottom], [back, right, bottom], [back, right, top], [front, right, top])} />
    <polygon fill={faces.top} points={polygon([front, left, top], [front, right, top], [back, right, top], [back, left, top])} />
  </g>
}
