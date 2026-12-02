import { useState } from 'react'
import { palletBaseHeight, type PalletLayout } from './calculatePallet'

type Point3 = [number, number, number]
type Point2 = [number, number]
type Face = [Point3, Point3, Point3, Point3]
type Projection = (point: Point3) => Point2

function makeProjection({ length, width, height }: PalletLayout, direction: number) {
  const angle = (36 + 90 * direction) * Math.PI / 180
  const sine = Math.sin(angle)
  const cosine = Math.cos(angle)
  const raw: Projection = ([x, y, z]) => [x * cosine - y * sine, (x * sine + y * cosine) * 0.5 - z * Math.sqrt(0.75)]
  const corners = [0, length].flatMap(x => [0, width].flatMap(y => [0, height].map(z => raw([x, y, z]))))
  const xs = corners.map(([x]) => x)
  const ys = corners.map(([, y]) => y)
  const centerX = (Math.min(...xs) + Math.max(...xs)) / 2
  const centerY = (Math.min(...ys) + Math.max(...ys)) / 2
  const scale = Math.min(420 / (Math.max(...xs) - Math.min(...xs)), 244 / (Math.max(...ys) - Math.min(...ys)))
  const project: Projection = point => {
    const [x, y] = raw(point)
    return [250 + (x - centerX) * scale, 142 + (y - centerY) * scale]
  }
  return { project, nearX: sine > 0 ? length : 0, nearY: cosine > 0 ? width : 0 }
}

function facePoints(face: Face, project: Projection) {
  return face.map(point => project(point).join(',')).join(' ')
}

function between([x, y]: Point2, [otherX, otherY]: Point2, fraction: number): Point2 {
  return [x + (otherX - x) * fraction, y + (otherY - y) * fraction]
}

function seams(start: Point2, end: Point2, oppositeStart: Point2, oppositeEnd: Point2, count: number) {
  // Constrain very fine subdivisions to the display resolution.
  const divisions = Math.min(count, 80)
  return Array.from({ length: divisions - 1 }, (_, index) => {
    const fraction = Math.floor((index + 1) * count / divisions) / count
    return `M ${between(start, end, fraction).join(' ')} L ${between(oppositeStart, oppositeEnd, fraction).join(' ')}`
  }).join(' ')
}

function PackageFace({ face, along, across, project, color }: {
  face: Face; along: number; across: number; project: Projection; color: string
}) {
  const [first, second, third, fourth] = face.map(project)
  const horizontalGrid = seams(first, second, fourth, third, along)
  const verticalGrid = seams(first, fourth, second, third, across)
  return <g>
    <polygon points={facePoints(face, project)} fill={color} stroke="#315575" strokeWidth="1.15" />
    <path d={`${horizontalGrid} ${verticalGrid}`} fill="none" stroke="#315575" strokeWidth="0.9" />
  </g>
}

function BaseFace({ size, point, project, color }: {
  size: number; point: (along: number, height: number) => Point3; project: Projection; color: string
}) {
  const outline: Face = [point(0, 0), point(size, 0), point(size, palletBaseHeight), point(0, palletBaseHeight)]
  return <g>
    <polygon points={facePoints(outline, project)} fill={color} stroke="#7d572c" strokeWidth="1.05" />
    {[0.13, 0.61].map(start => {
      const left = start * size
      const right = (start + 0.26) * size
      const opening: Face = [point(left, 25), point(right, 25), point(right, 107), point(left, 107)]
      return <polygon key={start} points={facePoints(opening, project)} fill="#674a30" stroke="#835c35" strokeWidth="0.8" />
    })}
  </g>
}

export function PalletPerspective({ layout, title, rotate, baseLabel }: {
  layout: PalletLayout; title: string; rotate: string; baseLabel: string
}) {
  const [direction, setDirection] = useState(0)
  const { length, width, height, perRow, rows, layers } = layout
  const { project, nearX, nearY } = makeProjection(layout, direction)
  const base = palletBaseHeight
  const top: Face = [[0, 0, height], [length, 0, height], [length, width, height], [0, width, height]]
  const lengthSide: Face = [[0, nearY, base], [length, nearY, base], [length, nearY, height], [0, nearY, height]]
  const widthSide: Face = [[nearX, 0, base], [nearX, width, base], [nearX, width, height], [nearX, 0, height]]
  const ground: Face = [[0, 0, 0], [length, 0, 0], [length, width, 0], [0, width, 0]]

  return <figure className="pallet-view pallet-perspective">
    <figcaption className="pallet-perspective-header">
      <span>{title}</span>
      <button type="button" onClick={() => setDirection(value => (value + 1) % 4)}>{rotate}</button>
    </figcaption>
    <svg viewBox="0 0 500 286" role="img" aria-label={title} data-pallet-view={direction}>
      <polygon points={facePoints(ground, project)} transform="translate(4 5)" fill="#cad8e5" opacity="0.7" />
      <BaseFace size={length} point={(x, z) => [x, nearY, z]} project={project} color="#cfaa75" />
      <BaseFace size={width} point={(y, z) => [nearX, y, z]} project={project} color="#b98c52" />
      <PackageFace face={lengthSide} along={perRow} across={layers} project={project} color="#b5d5ee" />
      <PackageFace face={widthSide} along={rows} across={layers} project={project} color="#8ab4d7" />
      <PackageFace face={top} along={perRow} across={rows} project={project} color="#e2f1fc" />
    </svg>
    <div className="pallet-legend"><span aria-hidden="true" />{baseLabel} {palletBaseHeight} mm</div>
  </figure>
}
