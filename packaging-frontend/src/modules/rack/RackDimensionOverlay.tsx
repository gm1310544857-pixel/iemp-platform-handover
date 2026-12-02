import { useFrame, useThree } from '@react-three/fiber'
import { useLayoutEffect, type RefObject } from 'react'
import { Vector3 } from 'three'
import { rackDimensionGuides, type RackPoint } from './rackSceneGeometry'

type Guides = ReturnType<typeof rackDimensionGuides>
type OverlayProps = { guides: Guides; overlay: RefObject<SVGSVGElement> }

const englishLabels: Readonly<Record<string, string>> = {
  外长: 'Outer length', 外宽: 'Outer width', 外高: 'Outer height',
  内长: 'Inner length', 内宽: 'Inner width', 内高: 'Inner height',
  沿架长: 'Tank along rack length', 沿架宽: 'Tank along rack width', 油箱高: 'Tank height',
}

export function RackDimensionOverlay({ guides, overlay, english }: OverlayProps & { english: boolean }) {
  return <svg ref={overlay} className="rack-dimension-overlay" role="img" aria-label={english ? '3D dimension annotations' : '三维尺寸标注'}>
    {guides.map(guide => <g key={guide.label} visibility="hidden">
      <path /><text textAnchor="middle">{english ? englishLabels[guide.label] : guide.label} {guide.value} mm</text>
    </g>)}
  </svg>
}

export function RackDimensionProjection({ guides, overlay, center, scale }: OverlayProps & {
  center: RackPoint
  scale: (value: number) => number
}) {
  const invalidate = useThree(state => state.invalidate)
  useLayoutEffect(() => invalidate(), [guides, invalidate])

  useFrame(({ camera, size }) => {
    const svg = overlay.current
    if (!svg) return
    camera.updateMatrixWorld()
    const point = new Vector3()
    const project = ([x, y, z]: RackPoint) => {
      point.set(scale(x - center[0]), scale(y - center[1]), scale(z - center[2])).project(camera)
      return { x: (point.x + 1) * size.width / 2, y: (1 - point.y) * size.height / 2, depth: point.z }
    }
    guides.forEach((guide, index) => {
      const group = svg.children.item(index)
      if (!group) return
      const start = project(guide.start)
      const end = project(guide.end)
      const from = project(guide.anchorStart)
      const to = project(guide.anchorEnd)
      const length = Math.hypot(end.x - start.x, end.y - start.y)
      if (length < 18 || [start, end, from, to].some(value => Math.abs(value.depth) > 1)) {
        group.setAttribute('visibility', 'hidden')
        return
      }
      const dx = (end.x - start.x) / length
      const dy = (end.y - start.y) / length
      const arrow = (tip: typeof start, direction: number) => {
        const x = tip.x + dx * 7 * direction
        const y = tip.y + dy * 7 * direction
        return `M ${x - dy * 3} ${y + dx * 3} L ${tip.x} ${tip.y} L ${x + dy * 3} ${y - dx * 3}`
      }
      const path = group.querySelector('path')
      const text = group.querySelector('text')
      path?.setAttribute('d', `M ${from.x} ${from.y} L ${start.x} ${start.y} M ${to.x} ${to.y} L ${end.x} ${end.y} M ${start.x} ${start.y} L ${end.x} ${end.y} ${arrow(start, 1)} ${arrow(end, -1)}`)
      const middleX = (start.x + end.x) / 2
      const middleY = (start.y + end.y) / 2
      const halfText = (text?.getComputedTextLength() ?? 0) / 2 + 5
      const vertical = Math.abs(dy) > 0.85
      const labelX = Math.min(size.width - halfText, Math.max(halfText, middleX + (vertical ? halfText + 5 : 0)))
      const labelY = Math.min(size.height - 5, Math.max(13, middleY + (vertical ? 4 : -9)))
      text?.setAttribute('x', String(labelX))
      text?.setAttribute('y', String(labelY))
      group.setAttribute('visibility', 'visible')
    })
  })
  return null
}
