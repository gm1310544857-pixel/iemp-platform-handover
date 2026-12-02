import { Matrix4, Vector3, type Box3 } from 'three'
import { rackPlacement, type RackPlan } from './calculateRack'

export type RackPoint = [number, number, number]
export type DimensionScope = 'outer' | 'inner' | 'tank'

export function fitRackTank(bounds: Box3, [length, height, width]: RackPoint, orientation: RackPlan['orientation']) {
  const center = bounds.getCenter(new Vector3())
  const size = bounds.getSize(new Vector3())
  const rotated = orientation === 90
  return new Matrix4().makeRotationY(rotated ? -Math.PI / 2 : 0)
    .scale(new Vector3((rotated ? width : length) / size.x, height / size.y, (rotated ? length : width) / size.z))
    .multiply(new Matrix4().makeTranslation(-center.x, -bounds.min.y, -center.z))
}

export function rackFrameLayout({ outer, structure, layers }: RackPlan) {
  return {
    ends: [{ offset: 0, thickness: structure.front }, { offset: outer.length - structure.back, thickness: structure.back }],
    sides: [{ offset: 0, thickness: structure.left }, { offset: outer.width - structure.right, thickness: structure.right }],
    platforms: [
      { bottom: structure.base * 0.66, top: structure.base },
      ...layers.slice(1).map(layer => ({ bottom: layer.y - structure.shelf, top: layer.y })),
      { bottom: outer.height - structure.top, top: outer.height },
    ],
  }
}

const dimensionLabels = {
  outer: ['外长', '外宽', '外高'],
  inner: ['内长', '内宽', '内高'],
  tank: ['沿架长', '沿架宽', '油箱高'],
}

export function rackDimensionGuides(plan: RackPlan, scope: DimensionScope) {
  const lastRowStart = Math.floor((plan.layers[0].quantity - 1) / plan.columns) * plan.columns
  const { x, y, z } = scope === 'tank' ? rackPlacement(plan, 0, lastRowStart)
    : scope === 'inner' ? { x: plan.structure.front, y: plan.structure.base, z: plan.structure.left }
      : { x: 0, y: 0, z: 0 }
  const { length, width, height } = scope === 'tank' ? plan.product : plan[scope]
  const xEnd = x + length
  const yEnd = y + height
  const zEnd = z + width
  const pad = Math.max(plan.outer.length, plan.outer.width, plan.outer.height) * 0.045
  const spans: { value: number; anchorStart: RackPoint; anchorEnd: RackPoint; offset: RackPoint }[] = [
    { value: length, anchorStart: [x, y, zEnd], anchorEnd: [xEnd, y, zEnd], offset: [0, 0, pad] },
    { value: width, anchorStart: [x, y, z], anchorEnd: [x, y, zEnd], offset: [-pad, 0, 0] },
    { value: height, anchorStart: [xEnd, y, zEnd], anchorEnd: [xEnd, yEnd, zEnd], offset: [pad, 0, pad] },
  ]
  return spans.map(({ offset, ...span }, index) => {
    const shifted = ([x, y, z]: RackPoint): RackPoint => [x + offset[0], y + offset[1], z + offset[2]]
    return { ...span, label: dimensionLabels[scope][index], start: shifted(span.anchorStart), end: shifted(span.anchorEnd) }
  })
}
