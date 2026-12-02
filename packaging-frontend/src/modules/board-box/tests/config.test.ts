import { describe, expect, it } from 'vitest'
import * as boardBoxConfig from '../domain/config'
import {
  activeBoardBoxStandards,
  defaultBoardBoxRequest,
  defaultBoardBoxRules,
  ko11DemoProduct,
} from '../domain/config'

describe('board-box domain configuration', () => {
  it('exposes the fixed active board-box catalog without inventing unmeasured inner dimensions', () => {
    expect(activeBoardBoxStandards).toHaveLength(8)
    expect(activeBoardBoxStandards.map((standard) => ({
      id: standard.id,
      outerFootprint: standard.outerFootprint,
      cartonStyle: standard.cartonStyle,
    }))).toEqual([
      { id: 'WB-01', outerFootprint: { length: 1200, width: 800 }, cartonStyle: 'CS8' },
      { id: 'WB-02', outerFootprint: { length: 1180, width: 980 }, cartonStyle: 'CS10' },
      { id: 'WB-03', outerFootprint: { length: 1220, width: 1140 }, cartonStyle: 'C12' },
      { id: 'WB-04', outerFootprint: { length: 1350, width: 1140 }, cartonStyle: 'C13' },
      { id: 'WB-05', outerFootprint: { length: 1350, width: 1150 }, cartonStyle: 'C13' },
      { id: 'WB-06', outerFootprint: { length: 1460, width: 1140 }, cartonStyle: 'C15' },
      { id: 'WB-07', outerFootprint: { length: 1470, width: 1140 }, cartonStyle: 'C15' },
      { id: 'WB-08', outerFootprint: { length: 1610, width: 1140 }, cartonStyle: 'C16' },
    ])

    for (const standard of activeBoardBoxStandards) {
      expect(standard.active).toBe(true)
      expect(standard.heightRules).toEqual({
        baseHeight: 120,
        lidHeightDelta: 30,
        minOuterHeight: 400,
        maxOuterHeight: 1400,
        maxOuterHeightStatus: 'temporary',
        heightIncrement: 50,
        maxLayers: 3,
      })
    }

    expect(activeBoardBoxStandards.find((standard) => standard.id === 'WB-05')).toMatchObject({
      innerFootprint: { length: 1290, width: 1090 },
      innerFootprintStatus: 'measured',
    })
    expect(activeBoardBoxStandards
      .filter((standard) => standard.id !== 'WB-05')
      .every((standard) => standard.innerFootprint === undefined && standard.innerFootprintStatus === 'estimated'))
      .toBe(true)
  })

  it('documents KO11 as a demo assumption and supplies the V2.0 structural defaults', () => {
    expect(ko11DemoProduct).toMatchObject({
      id: 'KO11-demo',
      dimensions: { length: 976, width: 525, height: 426 },
      source: 'demo-assumption',
    })
    expect(ko11DemoProduct.sourceNote).toContain('演示')
    expect(defaultBoardBoxRules).toEqual({
      fixingLengthStart: 20,
      fixingLengthEnd: 20,
      fixingWidthStart: 20,
      fixingWidthEnd: 20,
      wallInstallMarginLength: 0,
      wallInstallMarginWidth: 0,
      verticalPartitionsEnabled: true,
      verticalBoardThickness: 5,
      verticalInstallationGap: 5,
      verticalExtraHeight: 0,
      palletBaseHeight: 120,
      horizontalBoardThickness: 0,
      interlayerSupportHeight: 0,
      topCushion: 0,
      topClearance: 0,
      lidStructureHeight: 0,
      interlayerBearingApproved: false,
      lidFixationApproved: false,
      specialPartProtectionApproved: false,
    })
    expect(defaultBoardBoxRequest).toMatchObject({
      selectionMode: 'automatic',
      heightMode: 'automatic',
      product: { dimensions: { length: 0, width: 0, height: 0 } },
      rules: defaultBoardBoxRules,
    })
    expect(defaultBoardBoxRequest.manualOuterHeight).toBeUndefined()
    expect(defaultBoardBoxRequest.advanced).toBeUndefined()
  })

  it('keeps KO11 rule values explicitly labelled as separate demo assumptions', () => {
    const ko11DemoRequest = boardBoxConfig.ko11DemoRequest

    expect(ko11DemoRequest).toMatchObject({
      source: 'demo-assumption',
      label: 'KO11 演示配置假设',
      heightMode: 'automatic',
      product: { source: 'demo-assumption' },
    })

    const demoRules = ko11DemoRequest.rules
    const ruleAssumptions = [
      demoRules.fixingLengthStart,
      demoRules.fixingLengthEnd,
      demoRules.fixingWidthStart,
      demoRules.fixingWidthEnd,
      demoRules.wallInstallMarginLength,
      demoRules.wallInstallMarginWidth,
      demoRules.verticalPartitionsEnabled,
      demoRules.verticalBoardThickness,
      demoRules.verticalInstallationGap,
      demoRules.verticalExtraHeight,
      demoRules.palletBaseHeight,
      demoRules.horizontalBoardThickness,
      demoRules.interlayerSupportHeight,
      demoRules.topCushion,
      demoRules.topClearance,
      demoRules.lidStructureHeight,
      demoRules.interlayerBearingApproved,
      demoRules.lidFixationApproved,
      demoRules.specialPartProtectionApproved,
    ]

    expect(ruleAssumptions.map((rule) => rule.value)).toEqual([
      20,
      20,
      20,
      20,
      0,
      0,
      true,
      5,
      5,
      0,
      120,
      0,
      0,
      0,
      0,
      0,
      false,
      false,
      false,
    ])
    expect(ruleAssumptions.every((rule) => rule.source === 'demo-assumption' && rule.label.length > 0)).toBe(true)
    expect(new Set(ruleAssumptions.map((rule) => rule.label)).size).toBe(ruleAssumptions.length)
  })

  it('deep-freezes the active standards and their mutable nested geometry', () => {
    const wb05 = activeBoardBoxStandards.find((standard) => standard.id === 'WB-05')!

    expect(Object.isFrozen(activeBoardBoxStandards)).toBe(true)
    expect(Object.isFrozen(wb05)).toBe(true)
    expect(Object.isFrozen(wb05.outerFootprint)).toBe(true)
    expect(Object.isFrozen(wb05.innerFootprint)).toBe(true)
    expect(Object.isFrozen(wb05.heightRules)).toBe(true)
    expect(Object.isFrozen(wb05.payloadLimit)).toBe(true)
  })
})
