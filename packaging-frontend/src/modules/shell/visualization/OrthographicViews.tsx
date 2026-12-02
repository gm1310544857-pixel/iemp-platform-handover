import { useState } from 'react'
import type { Dimensions, PackingCandidate, PackingGaps, ProductPlacement } from '../domain/types'

type ViewName = 'top' | 'front' | 'side'

type OrthographicViewsProps = {
  candidate: PackingCandidate
  className?: string
}

type ProjectedPlacement = { x: number; y: number; width: number; height: number }

type ViewConfig = {
  title: string
  axes: string
  dimensions: (dimensions: Dimensions) => [number, number]
  project: (placement: ProductPlacement) => ProjectedPlacement
  gapText: (gaps: PackingGaps) => string
}

const VIEW_CONFIG: Record<ViewName, ViewConfig> = {
  top: {
    title: '俯视图（X-Y）', axes: 'X / Y',
    dimensions: (box) => [box.length, box.width],
    project: (placement) => ({ x: placement.positionX, y: placement.positionY, width: placement.sizeX, height: placement.sizeY }),
    gapText: (gaps) => `预留：前/后 ${gaps.front}/${gaps.back}，左/右 ${gaps.left}/${gaps.right} mm`,
  },
  front: {
    title: '正视图（X-Z）', axes: 'X / Z',
    dimensions: (box) => [box.length, box.height],
    project: (placement) => ({ x: placement.positionX, y: placement.positionZ, width: placement.sizeX, height: placement.sizeZ }),
    gapText: (gaps) => `预留：前/后 ${gaps.front}/${gaps.back}，上/下 ${gaps.top}/${gaps.bottom} mm`,
  },
  side: {
    title: '侧视图（Y-Z）', axes: 'Y / Z',
    dimensions: (box) => [box.width, box.height],
    project: (placement) => ({ x: placement.positionY, y: placement.positionZ, width: placement.sizeY, height: placement.sizeZ }),
    gapText: (gaps) => `预留：左/右 ${gaps.left}/${gaps.right}，上/下 ${gaps.top}/${gaps.bottom} mm`,
  },
}

export const projectPlacement = (placement: ProductPlacement, view: ViewName): ProjectedPlacement => VIEW_CONFIG[view].project(placement)

const mmPair = ([first, second]: [number, number]) => `${Number(first.toFixed(3))} × ${Number(second.toFixed(3))} mm`

function OrthographicView({ candidate, view, showDimensions, showGaps }: { candidate: PackingCandidate; view: ViewName; showDimensions: boolean; showGaps: boolean }) {
  const config = VIEW_CONFIG[view]
  const [width, height] = config.dimensions(candidate.innerDimensions)
  const outerDimensions = config.dimensions(candidate.outerDimensions)
  const scale = Math.max(width, height)
  const margin = scale * 0.22 + 10
  const line = Math.max(scale * 0.004, 0.8)
  const font = Math.max(scale * 0.04, 7)
  const dimensionY = height + margin * 0.34
  const dimensionX = width + margin * 0.34
  const gapStart = candidate.placements.length ? config.project(candidate.placements[0]) : undefined

  return <figure className="orthographic-view">
    <figcaption><strong>{config.title}</strong><span>{config.axes} 平面工程图</span></figcaption>
    <svg data-testid={`${view}-view`} role="img" aria-label={`${config.title}，纸箱内外尺寸与产品序号`} viewBox={`${-margin} ${-margin} ${width + margin * 2} ${height + margin * 2}`} preserveAspectRatio="xMidYMid meet">
      <rect data-testid={`${view}-view-carton`} x="0" y="0" width={width} height={height} className="orthographic-carton" strokeWidth={line} />
      {showDimensions && <g data-testid={`${view}-view-dimension-line`} className="orthographic-dimension">
        <line x1="0" y1={height} x2="0" y2={dimensionY} /><line x1={width} y1={height} x2={width} y2={dimensionY} /><line x1="0" y1={dimensionY} x2={width} y2={dimensionY} />
        <line x1={width} y1="0" x2={dimensionX} y2="0" /><line x1={width} y1={height} x2={dimensionX} y2={height} /><line x1={dimensionX} y1="0" x2={dimensionX} y2={height} />
        <text x={width / 2} y={dimensionY - font * 0.25} textAnchor="middle" fontSize={font}>内尺寸 {mmPair([width, height])}</text>
        <text x={dimensionX + font * 0.3} y={height / 2} textAnchor="middle" fontSize={font} transform={`rotate(-90 ${dimensionX + font * 0.3} ${height / 2})`}>{config.axes}</text>
      </g>}
      {showGaps && <g data-testid={`${view}-view-gap-line`} className="orthographic-gap">
        {gapStart && <><line x1="0" y1={gapStart.y} x2={gapStart.x} y2={gapStart.y} /><line x1={gapStart.x} y1="0" x2={gapStart.x} y2={gapStart.y} /></>}
        <text data-testid={`${view}-view-gaps`} x={width / 2} y={-margin * 0.43} textAnchor="middle" fontSize={font * 0.82}>{config.gapText(candidate.gaps)}</text>
      </g>}
      {candidate.placements.map((placement) => {
        const item = config.project(placement)
        return <g key={placement.productIndex} className="orthographic-product">
          <rect data-testid={`${view}-view-product`} x={item.x} y={item.y} width={item.width} height={item.height} strokeWidth={line} />
          <text x={item.x + item.width / 2} y={item.y + item.height / 2} textAnchor="middle" dominantBaseline="middle" fontSize={Math.max(font, Math.min(item.width, item.height) * 0.22)}>产品 {placement.productIndex}</text>
        </g>
      })}
      <text data-testid={`${view}-view-inner-dimensions`} x={width / 2} y={height + margin * 0.73} textAnchor="middle" fontSize={font * 0.86}>内尺寸：{mmPair([width, height])}</text>
      <text data-testid={`${view}-view-outer-dimensions`} x={width / 2} y={height + margin * 1.03} textAnchor="middle" fontSize={font * 0.86}>外尺寸：{mmPair(outerDimensions)}</text>
    </svg>
  </figure>
}

export function OrthographicViews({ candidate, className }: OrthographicViewsProps) {
  const [showDimensions, setShowDimensions] = useState(true)
  const [showGaps, setShowGaps] = useState(true)
  return <section className={`orthographic-views ${className ?? ''}`} data-testid="orthographic-views" aria-label="包装正交图">
    <div className="orthographic-heading"><p>三视图由当前方案 placements 坐标直接投影；仅表达矩形外包络。</p><div className="orthographic-controls no-print" aria-label="正交图显示控制">
      <button type="button" aria-pressed={showDimensions} onClick={() => setShowDimensions((value) => !value)}>尺寸</button>
      <button type="button" aria-pressed={showGaps} onClick={() => setShowGaps((value) => !value)}>预留</button>
    </div></div>
    <div className="orthographic-grid">
      <OrthographicView candidate={candidate} view="top" showDimensions={showDimensions} showGaps={showGaps} />
      <OrthographicView candidate={candidate} view="front" showDimensions={showDimensions} showGaps={showGaps} />
      <OrthographicView candidate={candidate} view="side" showDimensions={showDimensions} showGaps={showGaps} />
    </div>
  </section>
}
