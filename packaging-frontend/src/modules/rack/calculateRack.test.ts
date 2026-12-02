import { describe, expect, it } from 'vitest'
import { calculateRack, rackPlacement } from './calculateRack'
import { createRackRequest } from './rackRequest'

function request(length = 600, width = 500, height = 400) {
  return {
    ...createRackRequest(), product: { length, width, height },
    mode: 'automatic' as const, limits: { length: 2000, width: 1200, height: 2000 },
  }
}

describe('料架几何初算', () => {
  it('新建料架可在没有外尺寸上限时按指定六件计算，并计入预留间隙', () => {
    const input = createRackRequest()
    expect(input.mode).toBe('specified')
    expect(input.target).toBeUndefined()
    expect(Object.values(input.limits).every(value => value === undefined)).toBe(true)
    const result = calculateRack({
      ...input, product: { length: 1000, width: 780, height: 500 }, target: 6,
      gaps: { front: 50, back: 50, left: 150, right: 150, bottom: 0, alongLength: 100, alongWidth: 100, betweenLayers: 100 },
    })
    expect(result.errors).toEqual([])
    expect(result.plan?.layers.map(layer => layer.quantity)).toEqual([3, 3])
    expect(result.plan?.outer).toEqual({ length: 880, width: 3500, height: 1100 })
    expect(result.plan?.checks.map(check => check.label)).not.toContain('外部长度')
  })

  it('自动推荐需要外长和外宽上限，允许外高不设上限', () => {
    const input = request(1000, 1000, 1000)
    for (const limits of [{}, { length: 2000 }, { width: 1000 }]) {
      const result = calculateRack({ ...input, limits })
      expect(result.errors).toContain('自动推荐数量需填写最大外长度和最大外宽度。')
      expect(result.candidates).toEqual([])
    }
    const result = calculateRack({ ...input, limits: { length: 2000, width: 1000 } })
    expect(result.plan?.quantity).toBe(8)
    expect(result.plan?.outer.height).toBe(4000)
    expect(result.plan?.checks.map(check => check.label)).not.toContain('外部高度')
  })

  it('先将料架内尺寸进到 5 mm，再计入框架并按取整后的外尺寸校验上限', () => {
    const input = {
      ...request(500.2, 400, 300.1), mode: 'specified' as const, target: 2, layerCount: 2,
      orientation: 'original' as const, limits: { length: 510, width: 400, height: 610 },
    }
    const structure = { ...input.structure, front: 2, top: 2 }
    const { plan } = calculateRack({ ...input, structure })
    expect(plan?.inner).toEqual({ length: 505, width: 400, height: 605 })
    expect(plan?.outer).toEqual({ length: 510, width: 400, height: 610 })
    expect(plan?.product).toEqual(input.product)
    expect(calculateRack({ ...input, structure, limits: { ...input.limits, length: 509.9 } }).errors.join()).toContain('外长上限')
    expect(calculateRack({ ...input, structure, limits: { ...input.limits, height: 609.9 } }).errors.join()).toContain('外高上限')
  })

  it('自动返回可比较的层数、朝向和紧凑网格，默认方案仍优先装载量', () => {
    const { plan, candidates } = calculateRack(request(600, 500, 420))
    expect(candidates[0]).toBe(plan)
    expect(plan?.quantity).toBe(32)
    expect(candidates).toHaveLength(18)
    expect(new Set(candidates.map(candidate => candidate.id)).size).toBe(candidates.length)
    expect(candidates.map(candidate => candidate.quantity)).toEqual(candidates.map(candidate => candidate.quantity).sort((a, b) => b - a))
    expect(new Set(candidates.map(candidate => candidate.layers.length))).toEqual(new Set([2, 3, 4]))
    expect(new Set(candidates.map(candidate => candidate.orientation))).toEqual(new Set([0, 90]))
    expect(candidates.filter(candidate => candidate.orientation === 90 && candidate.layers.length === 4).map(candidate =>
      [candidate.columns, candidate.rows])).toEqual([[4, 2], [3, 2], [4, 1]])
    for (const candidate of candidates) {
      expect(candidate.outer.length).toBeLessThanOrEqual(2000)
      expect(candidate.outer.width).toBeLessThanOrEqual(1200)
      expect(candidate.outer.height).toBeLessThanOrEqual(2000)
      expect(candidate.layers.reduce((count, layer) => count + layer.quantity, 0)).toBe(candidate.quantity)
    }
  })

  it('仅返回满足约束的排布，方形包络自动去掉重复朝向', () => {
    const square = request(900, 900, 800)
    const one = calculateRack({ ...square, limits: { length: 1000, width: 1000, height: 1800 } })
    expect(one.candidates.map(plan => [plan.quantity, plan.orientation])).toEqual([[2, 0]])
    expect(calculateRack(request(400, 400, 1200)).candidates).toEqual([])
  })

  it('指定六件时保留两种可行层数与各自的原始和旋转朝向', () => {
    const input = { ...request(), mode: 'specified' as const, target: 6, limits: {} }
    const { plan, candidates, errors } = calculateRack(input)
    expect(errors).toEqual([])
    expect(plan).toBe(candidates[0])
    expect(candidates.map(item => [item.orientation, item.layers.map(layer => layer.quantity)])).toEqual([
      [0, [3, 3]], [90, [3, 3]], [0, [2, 2, 2]], [90, [2, 2, 2]],
    ])
    expect(new Set(candidates.map(item => item.id)).size).toBe(4)
    expect(candidates.every(item => item.quantity === 6)).toBe(true)
  })

  it('指定三层只保留三层候选，并继续按尺寸过滤朝向', () => {
    const input = { ...request(), mode: 'specified' as const, target: 6, layerCount: 3 }
    const candidates = calculateRack(input).candidates
    expect(candidates.map(item => [item.orientation, item.layers.length])).toEqual([[0, 3], [90, 3]])
    const limited = calculateRack({ ...input, limits: { ...input.limits, width: 550 } })
    expect(limited.candidates.map(item => [item.orientation, item.layers.length])).toEqual([[0, 3]])
    const low = calculateRack({ ...input, layerCount: undefined, limits: { ...input.limits, height: 800 } })
    expect(low.candidates.map(item => [item.orientation, item.layers.length])).toEqual([[0, 2], [90, 2]])
  })

  it.each([
    ['length', 2000, 1000], ['width', 1200, 600], ['height', 2000, 900],
  ] as const)('执行 %s 外尺寸边界并计入结构', (axis, limit, productSize) => {
    const input = { ...request(500, 500, 500), mode: 'specified' as const, target: 2, layerCount: 2, orientation: 'original' as const }
    input.product[axis] = productSize
    const occupied = limit - productSize * (axis === 'height' ? 2 : 1)
    const structureField = { length: 'front', width: 'left', height: 'base' }[axis] as 'front' | 'left' | 'base'
    for (const offset of [-5, -1, 0, 1]) {
      const result = calculateRack({
        ...input, limits: { [axis]: limit }, structure: { ...input.structure, [structureField]: occupied + offset },
      })
      if (offset <= 0) {
        expect(result.plan?.outer[axis]).toBe(offset === -5 ? limit - 5 : limit)
        expect(result.plan?.checks.filter(check => check.label.startsWith('外部'))).toHaveLength(1)
      }
      else expect(result.errors.join()).toMatch(/外[长宽高]上限/)
    }
  })

  it.each([1, 2, 3, 4, 5])('只允许 2～4 个实际装载层（%i 层）', (layerCount) => {
    const result = calculateRack({ ...request(), mode: 'specified', target: 12, layerCount })
    if (layerCount >= 2 && layerCount <= 4) expect(result.plan?.layers).toHaveLength(layerCount)
    else expect(result.errors.join()).toContain('2～4 层')
  })

  it.each([[2, 2, [1, 1]], [6, 2, [3, 3]], [8, 4, [2, 2, 2, 2]]] as const)('按指定 %i 件等量分层', (target, layerCount, expected) => {
    const plan = calculateRack({ ...request(), mode: 'specified', target, layerCount }).plan!
    expect(plan.quantity).toBe(target)
    expect(plan.layers.map(({ quantity }) => quantity)).toEqual(expected)
  })

  it('指定数量超过容量或无法填满指定层数时报告原因', () => {
    const input = { ...request(), mode: 'specified' as const }
    expect(calculateRack({ ...input, target: 1 }).errors.join()).toContain('至少 2 件')
    expect(calculateRack({ ...input, target: 2, layerCount: 3 }).errors.join()).toContain('空层')
    expect(calculateRack({ ...input, target: 99 }).errors.join()).toContain('最多可装 24 件')
    expect(calculateRack({ ...input, target: 6, layerCount: 2, limits: { length: 600, width: 500, height: 2000 } }).plan).toBeUndefined()
  })

  it('指定 5 件时拒绝自动层数和指定 2 层', () => {
    const input = { ...request(), mode: 'specified' as const, target: 5 }
    for (const layerCount of [undefined, 2]) {
      const result = calculateRack({ ...input, layerCount })
      expect(result.candidates).toEqual([])
      expect(result.errors.join()).toContain('均分')
    }
  })

  it('自动层数选择满足数量的最少层，并比较不同长宽排列的外体积', () => {
    const input = { ...request(400, 300, 350), mode: 'specified' as const, target: 6, orientation: 'original' as const }
    const plan = calculateRack({ ...input, gaps: { ...input.gaps, alongLength: 25, alongWidth: 60 } }).plan!
    expect(plan.layers).toHaveLength(2)
    expect([plan.columns, plan.rows, plan.outer.length, plan.outer.width]).toEqual([3, 1, 1250, 300])
  })

  it('自动选层时跳过无法均分的较少层数', () => {
    const { plan } = calculateRack({ ...request(), mode: 'specified', target: 3 })
    expect(plan?.layers.map((layer) => layer.quantity)).toEqual([1, 1, 1])
  })

  it('老方案保留层间净空和支撑厚度计算，并忽略单独的旧架顶预留', () => {
    const input = { ...request(500, 300, 400), mode: 'specified' as const, target: 6, layerCount: 2, orientation: 'original' as const }
    const gaps = { front: 10, back: 20, left: 30, right: 40, alongLength: 15, alongWidth: 200, bottom: 8, top: 12, betweenLayers: 40 }
    const structure = { front: 40, back: 45, left: 50, right: 55, base: 60, shelf: 18, top: 25 }
    const plan = calculateRack({ ...input, gaps, structure, limits: { length: 2000, width: 600, height: 1000 } }).plan!
    expect(plan.inner).toEqual({ length: 1560, width: 370, height: 870 })
    expect(plan.outer).toEqual({ length: 1645, width: 475, height: 955 })
    expect(rackPlacement(plan, 0, 2)).toEqual({ x: 1080, y: 68, z: 80 })
    expect(rackPlacement(plan, 1, 1)).toEqual({ x: 565, y: 526, z: 80 })
    expect(plan.checks.every(check => check.state === 'pass')).toBe(true)
  })

  it('自动比较两种水平朝向并保留原始高度', () => {
    const input = request(380, 650, 470)
    const plan = calculateRack(input).plan!
    expect(plan.orientation).toBe(90)
    expect(plan.quantity).toBe(36)
    expect(plan.product.height).toBe(470)
    expect(calculateRack({ ...input, orientation: 'original' }).plan?.quantity).toBe(20)
    expect(calculateRack(request(400, 400, 900)).plan?.orientation).toBe(0)
    expect(calculateRack({ ...request(400, 400, 900), orientation: 'rotated' }).plan?.orientation).toBe(90)
  })

  it('自动优先装载量，容量相同选择外体积较小的朝向', () => {
    const input = request(550, 480, 700)
    const plan = calculateRack({ ...input, limits: { ...input.limits, length: 1900 }, gaps: { ...input.gaps, alongLength: 10, alongWidth: 45 } }).plan!
    expect(plan.quantity).toBe(12)
    expect(plan.orientation).toBe(90)
    expect(plan.layers).toHaveLength(2)
  })

  it('精确计入小数间隙，超过上限的微小量也会被拦截', () => {
    const base = request(1.6, 500, 400)
    const input = { ...base, orientation: 'original' as const, gaps: { ...base.gaps, alongLength: 0.1 } }
    const limits = { length: 5, width: 500, height: 800 }
    expect(calculateRack({ ...input, limits }).plan?.quantity).toBe(6)
    expect(calculateRack({ ...input, limits: { ...limits, length: 4.999999999999 } }).plan).toBeUndefined()
  })

  it('标记空白或零结构、按需输出产品重量', () => {
    const input = request()
    expect(calculateRack(input).plan?.checks.find(check => check.label === '结构参数')?.state).toBe('pending')
    expect(calculateRack(input).plan?.totalWeight).toBeUndefined()
    expect(calculateRack({ ...input, product: { ...input.product, weight: 0 } }).plan?.totalWeight).toBe(0)
    expect(calculateRack({ ...input, product: { ...input.product, weight: 1.1 } }).plan?.totalWeight).toBe(35.2)
    expect(calculateRack({ ...input, structure: { ...input.structure, front: undefined } }).plan).toBeDefined()
  })

  it('输入无效、预留过大或不足两层时，返回具体错误', () => {
    const input = request()
    expect(calculateRack(request(0)).errors.join()).toContain('产品长度')
    expect(calculateRack({ ...input, mode: 'specified', target: 6, limits: { length: 0 } }).errors.join()).toContain('最大外长度')
    expect(calculateRack({ ...input, product: { ...input.product, weight: -1 } }).errors.join()).toContain('单件重量')
    expect(calculateRack({ ...input, gaps: { ...input.gaps, left: 2000 } }).errors.join()).toContain('外宽上限')
    expect(calculateRack(request(400, 400, 1200)).errors.join()).toContain('外高上限')
  })
})
