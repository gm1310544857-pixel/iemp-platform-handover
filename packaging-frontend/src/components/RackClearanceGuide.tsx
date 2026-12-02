import { ClearanceBlock, deckFaces, polygon, project, tankFaces, type Point } from './ClearanceDiagramGeometry'

const rack = { front: 0, back: 108, left: 0, right: 169 }
const tanks = [
  { front: 20, back: 88, left: 18, right: 68 },
  { front: 20, back: 88, left: 101, right: 151 },
] as const
const [leftTank, rightTank] = tanks
const layerHeights = [0, 65, 130]
const tankHeight = 38
const shelfThickness = 5
const upperPlane = layerHeights[2] + tankHeight

type Callout = {
  label: string; from: Point; to: Point; text: readonly [number, number]; leader: readonly [number, number]; adjacent?: boolean
}

const callouts: Callout[] = [
  { label: '左预留距离', from: [74, rack.left, upperPlane], to: [74, leftTank.left, upperPlane], text: [93, 103], leader: [104, 112] },
  { label: '后预留距离', from: [rightTank.back, 120, upperPlane], to: [rack.back, 120, upperPlane], text: [329, 104], leader: [322, 113] },
  { label: '前预留距离', from: [rack.front, 42, upperPlane], to: [leftTank.front, 42, upperPlane], text: [65, 195], leader: [113, 185] },
  { label: '右预留距离', from: [66, rightTank.right, upperPlane], to: [66, rack.right, upperPlane], text: [406, 190], leader: [350, 185] },
  { label: '宽度方向相邻间隙', from: [50, leftTank.right, upperPlane], to: [50, rightTank.left, upperPlane], text: [225, 63], leader: [225, 72], adjacent: true },
]

function LengthwiseGapDetail() {
  const frontTank = { front: 0, back: 60, left: 0, right: 43 }
  const rearTank = { ...frontTank, front: 95, back: 155 }
  const height = 24
  const dimensionHeight = height + 36
  const [x1, y1] = project([frontTank.back, frontTank.right, dimensionHeight])
  const [x2, y2] = project([rearTank.front, rearTank.right, dimensionHeight])
  const [, frontEdgeY] = project([frontTank.back, frontTank.right, height])
  const [, rearEdgeY] = project([rearTank.front, rearTank.right, height])
  return <g>
    <line x1="20" y1="452" x2="500" y2="452" stroke="#cddce6" />
    <g transform="translate(-28 276) scale(.82)">
      <ClearanceBlock footprint={rearTank} bottom={0} top={height} faces={tankFaces} />
      <ClearanceBlock footprint={frontTank} bottom={0} top={height} faces={tankFaces} />
      <path d={`M${x1} ${frontEdgeY}V${y1 - 4}M${x2} ${rearEdgeY}V${y2 - 4}`} fill="none" stroke="#8096a5" strokeWidth="1.3" />
      <line data-testid="rack-lengthwise-arrow" x1={x1} y1={y1} x2={x2} y2={y2} stroke="#a45124" strokeWidth="2.1"
        markerStart="url(#rack-spacing-arrow)" markerEnd="url(#rack-spacing-arrow)" />
    </g>
    <text x="226" y="511" fill="#96441e" fontSize="19" fontWeight="650">长度方向相邻间隙</text>
    <text x="226" y="539" fill="#405e72" fontSize="17">油箱沿料架长度排列时</text>
  </g>
}

export function RackClearanceGuide() {
  const title = '料架预留距离三维示意图'
  const [contactX, contactY] = project([rightTank.front, rightTank.right, layerHeights[0]])
  const rulerX = 388
  return <figure className="gap-guide" data-testid="six-direction-clearance-guide" aria-describedby="rack-gap-guide-caption">
    <svg viewBox="0 28 520 558" role="img" aria-label={title}>
      <title>{title}</title>
      <defs>
        <marker id="rack-clearance-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
          <path fill="#225c87" d="M0 0 10 5 0 10z" />
        </marker>
        <marker id="rack-spacing-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
          <path fill="#a45124" d="M0 0 10 5 0 10z" />
        </marker>
      </defs>
      <g fill="none" stroke="#7793a6" strokeWidth="1.3" strokeDasharray="5 5">
        <polygon points={polygon([rack.front, rack.left, upperPlane], [rack.back, rack.left, upperPlane], [rack.back, rack.right, upperPlane], [rack.front, rack.right, upperPlane])} />
        <polyline points={polygon([rack.front, rack.left, 0], [rack.front, rack.left, upperPlane])} />
        <polyline points={polygon([rack.back, rack.right, 0], [rack.back, rack.right, upperPlane])} />
      </g>
      {layerHeights.map((height, index) => <g key={height}>
        <ClearanceBlock footprint={rack} bottom={height - (index === 0 ? 7 : shelfThickness)} top={height} faces={deckFaces} />
        {tanks.map(tank => <ClearanceBlock key={tank.left} footprint={tank} bottom={height} top={height + tankHeight} faces={tankFaces} />)}
      </g>)}
      {callouts.map(({ label, from, to, text, leader, adjacent }) => {
        const [x1, y1] = project(from)
        const [x2, y2] = project(to)
        const color = adjacent ? '#96441e' : '#225c87'
        const marker = adjacent ? 'rack-spacing-arrow' : 'rack-clearance-arrow'
        return <g key={label} fill={color} fontSize="19">
          <line x1={leader[0]} y1={leader[1]} x2={(x1 + x2) / 2} y2={(y1 + y2) / 2} stroke={color} strokeWidth="1.15" />
          <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth="1.7" markerStart={`url(#${marker})`} markerEnd={`url(#${marker})`} />
          <text x={text[0]} y={text[1]} textAnchor="middle">{label}</text>
        </g>
      })}
      {layerHeights.slice(1).map((upperHeight, index) => {
        const [fromX, fromY] = project([rightTank.back, rightTank.right, layerHeights[index] + tankHeight])
        const [toX, toY] = project([rightTank.back, rightTank.right, upperHeight - shelfThickness])
        return <g key={upperHeight}>
          <path d={`M${fromX} ${fromY}H${rulerX + 4}M${toX} ${toY}H${rulerX + 4}`} fill="none" stroke="#8096a5" strokeWidth="1.15" />
          <line data-testid="rack-interlayer-arrow" x1={rulerX} y1={fromY} x2={rulerX} y2={toY} stroke="#a45124" strokeWidth="1.7"
            markerStart="url(#rack-spacing-arrow)" markerEnd="url(#rack-spacing-arrow)" />
          <text x={rulerX + 11} y={(fromY + toY) / 2 + 6} fill="#96441e" fontSize="18" fontWeight="650">上方预留距离</text>
        </g>
      })}
      <path d={`M${contactX} ${contactY}l33 33h22`} fill="none" stroke="#225c87" strokeWidth="1.6" />
      <circle data-testid="rack-bottom-contact" cx={contactX} cy={contactY} r="5" fill="#225c87" stroke="#f8fbfd" />
      <g fill="#225c87" fontSize="19" fontWeight="650">
        <text x="332" y="412">下方预留距离</text>
        <text x="332" y="435">默认 0 mm</text>
      </g>
      <LengthwiseGapDetail />
    </svg>
    <figcaption id="rack-gap-guide-caption">
      上方预留距离是下层油箱顶面到上层支撑底面的净空。
      <br />每两层之间计一次，层间支撑厚度单独计入。
      <br />下方预留默认 0 mm，底层油箱直接贴在底座承托面上。
    </figcaption>
  </figure>
}
