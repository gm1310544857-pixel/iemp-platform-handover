import { describe, expect, it } from 'vitest'
import type { PackingCandidate } from '../shell/domain/types'
import { calculateAssemblyCarton } from '../assembly/domain/calculateAssemblyCarton'
import { calculateBoardBox } from '../board-box/engine/calculateBoardBox'
import { ko11DemoRequest } from '../board-box/domain/config'
import { fromAssemblyPlan, fromBoardBoxCandidate, fromShellCandidate } from './presentationSpec'

describe('final presentation adapters', () => {
  it('uses the selected shell placements without changing their coordinates', () => {
    const candidate = {
      id: 'S-2', quantity: 2, layerCount: 1,
      grid: { columns: 2, rows: 1, layers: 1 },
      orientation: { id: 'LWH+' },
      innerDimensions: { length: 240, width: 90, height: 40 },
      outerDimensions: { length: 255, width: 105, height: 70 },
      placements: [
        { productIndex: 1, positionX: 10, positionY: 20, positionZ: 5, sizeX: 100, sizeY: 50, sizeZ: 25, layerIndex: 0 },
        { productIndex: 2, positionX: 120, positionY: 20, positionZ: 5, sizeX: 100, sizeY: 50, sizeZ: 25, layerIndex: 0 },
      ],
      needsInterlayerSupport: false, engineeringStatus: '几何可行，工程待验证', recommendationReason: '测试方案',
    } as PackingCandidate
    const before = structuredClone(candidate.placements)
    const spec = fromShellCandidate(candidate)

    expect(spec.kind).toBe('shell')
    expect(spec.placements).toHaveLength(2)
    expect(spec.placements[1].x - spec.placements[0].x).toBe(110)
    expect(spec.placements[0].y).toBe(35)
    expect(candidate.placements).toEqual(before)
  })

  it('centers one assembly only as a labeled presentation placement', () => {
    const plan = calculateAssemblyCarton({ length: 1248, width: 549, height: 309 }).plan!
    const spec = fromAssemblyPlan(plan)

    expect(spec.kind).toBe('assembly')
    expect(spec.placements).toHaveLength(1)
    expect(spec.placements[0].x).toBe(11)
    expect(spec.placements[0].z).toBe(10.5)
    expect(spec.placements[0].y).toBe(13)
    expect(spec.provenance).toContain('居中摆位示意')
    expect(spec.logic).toContain('每箱 1 件，固定方向')
    expect(spec.logic.join(' ')).not.toContain('缓冲块')
  })

  it('maps the actual board-box layers and horizontal separator', () => {
    const result = calculateBoardBox({
      ...ko11DemoRequest,
      selectionMode: 'specified-standard',
      specifiedQuantity: 4,
      rules: { ...ko11DemoRequest.rules, verticalPartitionsEnabled: { ...ko11DemoRequest.rules.verticalPartitionsEnabled, value: false } },
    })
    const candidate = result.candidates.find((item) => item.standard.id === 'WB-05' && item.orientation === 90 && item.installedLayerCount === 2)!
    const spec = fromBoardBoxCandidate(candidate)

    expect(spec.kind).toBe('board-box')
    expect(spec.placements).toHaveLength(4)
    expect(new Set(spec.placements.map((item) => item.layerIndex)).size).toBe(2)
    expect(spec.dividers).toHaveLength(candidate.partitions.filter((item) => item.kind === 'horizontal-board').length)
    expect(spec.metrics.find((item) => item.label === '外尺寸')?.value).toContain('1350')
    expect(spec.pending).toHaveLength(candidate.checks.filter((item) => item.state !== 'pass').length)
  })

  it('includes the actual per-layer vertical partitions in the directional presentation', () => {
    const result = calculateBoardBox({ ...ko11DemoRequest, selectionMode: 'specified-standard', specifiedQuantity: 4 })
    const candidate = result.candidates.find((item) => item.standard.id === 'WB-05' && item.orientation === 90 && item.installedLayerCount === 2)!
    const spec = fromBoardBoxCandidate(candidate)
    const partitions = candidate.partitions.filter((item) => item.kind === 'vertical-A' || item.kind === 'vertical-B')
    expect(spec.verticalDividers?.map((item) => item.id)).toEqual(partitions.map((item) => item.id))
    expect(spec.verticalDividers?.map((item) => item.layerIndex)).toEqual(partitions.map((item) => item.layerIndex))
    expect(spec.verticalDividers?.every((item) => item.x >= 0 && item.z >= 0 && item.x + item.length <= spec.outerDimensions.length && item.z + item.width <= spec.outerDimensions.width)).toBe(true)
  })

  it('keeps calculated fixing devices out of final-presentation data while carrying the pallet base', () => {
    const result = calculateBoardBox({
      ...ko11DemoRequest,
      selectionMode: 'specified-standard',
      specifiedQuantity: 4,
      rules: { ...ko11DemoRequest.rules, palletBaseHeight: { ...ko11DemoRequest.rules.palletBaseHeight, value: 150 } },
    })
    const candidate = result.candidates.find((item) => item.standard.id === 'WB-05' && item.orientation === 90 && item.installedLayerCount === 2)!
    const spec = fromBoardBoxCandidate(candidate)

    expect(spec.palletBaseHeight).toBe(150)
    expect(spec.placements[0].y).toBe(150)
    expect(candidate.fixingDevices).toHaveLength(16)
    expect(spec.fixingDevices).toEqual([])
  })

  it('keeps three equal two-product layers free of fixing-device presentation data', () => {
    const result = calculateBoardBox({ ...ko11DemoRequest, selectionMode: 'specified-standard', specifiedQuantity: 6 })
    const candidate = result.candidates.find((item) => item.standard.id === 'WB-05' && item.orientation === 90 && item.installedLayerCount === 3)!
    const spec = fromBoardBoxCandidate(candidate)

    expect(spec.placements.map(item => item.layerIndex)).toEqual([0, 0, 1, 1, 2, 2])
    expect(candidate.fixingDevices).toHaveLength(24)
    expect(spec.fixingDevices).toEqual([])
  })
})
