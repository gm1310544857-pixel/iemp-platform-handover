import { Box3, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { calculateRack } from './calculateRack'
import { createX248Demo } from './rackRequest'
import { fitRackTank, rackDimensionGuides, rackFrameLayout } from './rackSceneGeometry'

describe('料架三维尺寸', () => {
  it.each([0, 90] as const)('油箱外廓在 %i° 朝向等于计算包络且底部为摆放标高', orientation => {
    const source = new Box3(new Vector3(-80, -10, -30), new Vector3(90, 50, 65))
    const expected = orientation === 0 ? [795, 305, 940] : [940, 305, 795]
    const result = source.clone().applyMatrix4(fitRackTank(source, expected as [number, number, number], orientation))
    result.getSize(new Vector3()).toArray().forEach((value, axis) => expect(value).toBeCloseTo(expected[axis], 10))
    expect(result.min.y).toBeCloseTo(0, 10)
    expect(result.getCenter(new Vector3()).x).toBeCloseTo(0, 10)
    expect(result.getCenter(new Vector3()).z).toBeCloseTo(0, 10)
  })

  it('结构占用按输入值绘制，且层架顶面与下一层油箱底面一致', () => {
    const request = createX248Demo()
    request.structure.front = 160
    request.limits.length = 2100
    const plan = calculateRack(request).plan!
    const frame = rackFrameLayout(plan)
    expect(frame.ends).toEqual([{ offset: 0, thickness: 160 }, { offset: plan.outer.length - 50, thickness: 50 }])
    expect(frame.sides).toEqual([{ offset: 0, thickness: 55 }, { offset: plan.outer.width - 55, thickness: 55 }])
    expect(frame.platforms.slice(1, -1)).toEqual(plan.layers.slice(1).map(layer => ({ bottom: layer.y - 30, top: layer.y })))
    expect(frame.platforms[0].top).toBe(130)
    expect(frame.platforms[frame.platforms.length - 1].top).toBe(plan.outer.height)
  })

  it.each(['outer', 'inner', 'tank'] as const)('%s 标注的端点对应计算尺寸', scope => {
    const plan = calculateRack(createX248Demo()).plan!
    const guides = rackDimensionGuides(plan, scope)
    const expected = scope === 'tank' ? plan.product : plan[scope]
    expect(guides.map(guide => guide.value)).toEqual([expected.length, expected.width, expected.height])
    const origin = { outer: [0, 0, 0], inner: [50, 130, 55], tank: [70, 130, 85] }
    expect(guides[1].anchorStart).toEqual(origin[scope])
    for (const guide of guides) {
      const length = new Vector3(...guide.end).distanceTo(new Vector3(...guide.start))
      expect(length).toBeCloseTo(guide.value, 10)
      expect(new Vector3(...guide.anchorEnd).distanceTo(new Vector3(...guide.anchorStart))).toBeCloseTo(guide.value, 10)
    }
  })
})
