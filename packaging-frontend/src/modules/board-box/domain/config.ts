import type {
  BoardBoxDemoRequest,
  BoardBoxDemoRuleAssumption,
  BoardBoxDeepReadonly,
  BoardBoxProduct,
  BoardBoxRequest,
  BoardBoxRules,
  BoardBoxStandard,
} from './types'

const standardHeightRules = {
  baseHeight: 120,
  lidHeightDelta: 30,
  minOuterHeight: 400,
  maxOuterHeight: 1400,
  // This is a planning datum, not a released engineering limit. Candidates above it remain pending.
  maxOuterHeightStatus: 'temporary',
  heightIncrement: 50,
  maxLayers: 3,
} as const

const payloadLimitNotRecorded = { status: 'not-recorded' } as const

function freezeStandard(standard: BoardBoxStandard): BoardBoxDeepReadonly<BoardBoxStandard> {
  return Object.freeze({
    ...standard,
    outerFootprint: Object.freeze({ ...standard.outerFootprint }),
    innerFootprint: standard.innerFootprint ? Object.freeze({ ...standard.innerFootprint }) : undefined,
    heightRules: Object.freeze({ ...standard.heightRules }),
    payloadLimit: Object.freeze({ ...standard.payloadLimit }),
  }) as BoardBoxDeepReadonly<BoardBoxStandard>
}

/** The currently active catalog; only WB-05 has a measured inner footprint. */
const boardBoxCatalog: BoardBoxStandard[] = [
  { id: 'WB-01', name: 'WB-01', cartonStyle: 'CS8', outerFootprint: { length: 1200, width: 800 }, innerFootprintStatus: 'estimated', heightRules: standardHeightRules, payloadLimit: payloadLimitNotRecorded, active: true },
  { id: 'WB-02', name: 'WB-02', cartonStyle: 'CS10', outerFootprint: { length: 1180, width: 980 }, innerFootprintStatus: 'estimated', heightRules: standardHeightRules, payloadLimit: payloadLimitNotRecorded, active: true },
  { id: 'WB-03', name: 'WB-03', cartonStyle: 'C12', outerFootprint: { length: 1220, width: 1140 }, innerFootprintStatus: 'estimated', heightRules: standardHeightRules, payloadLimit: payloadLimitNotRecorded, active: true },
  { id: 'WB-04', name: 'WB-04', cartonStyle: 'C13', outerFootprint: { length: 1350, width: 1140 }, innerFootprintStatus: 'estimated', heightRules: standardHeightRules, payloadLimit: payloadLimitNotRecorded, active: true },
  { id: 'WB-05', name: 'WB-05', cartonStyle: 'C13', outerFootprint: { length: 1350, width: 1150 }, innerFootprint: { length: 1290, width: 1090 }, innerFootprintStatus: 'measured', heightRules: standardHeightRules, payloadLimit: payloadLimitNotRecorded, active: true },
  { id: 'WB-06', name: 'WB-06', cartonStyle: 'C15', outerFootprint: { length: 1460, width: 1140 }, innerFootprintStatus: 'estimated', heightRules: standardHeightRules, payloadLimit: payloadLimitNotRecorded, active: true },
  { id: 'WB-07', name: 'WB-07', cartonStyle: 'C15', outerFootprint: { length: 1470, width: 1140 }, innerFootprintStatus: 'estimated', heightRules: standardHeightRules, payloadLimit: payloadLimitNotRecorded, active: true },
  { id: 'WB-08', name: 'WB-08', cartonStyle: 'C16', outerFootprint: { length: 1610, width: 1140 }, innerFootprintStatus: 'estimated', heightRules: standardHeightRules, payloadLimit: payloadLimitNotRecorded, active: true },
]

/** Frozen so consumers cannot mutate shared catalog geometry or defaults. */
export const activeBoardBoxStandards: readonly BoardBoxDeepReadonly<BoardBoxStandard>[] = Object.freeze(boardBoxCatalog.map(freezeStandard))

export const defaultBoardBoxRules: BoardBoxRules = {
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
}

/**
 * KO11 dimensions are a demo assumption for configuration and UI work only,
 * not a measured production specification.
 */
export const ko11DemoProduct: BoardBoxProduct = {
  id: 'KO11-demo',
  name: 'KO11 演示产品',
  dimensions: { length: 976, width: 525, height: 426 },
  source: 'demo-assumption',
  sourceNote: '仅用于演示的 KO11 尺寸假设，非实测生产数据。',
}

const ko11DemoRule = <T>(value: T, label: string): BoardBoxDemoRuleAssumption<T> => ({
  value,
  source: 'demo-assumption',
  label,
})

/**
 * KO11 rule values are demonstration assumptions. They are intentionally
 * separate from the neutral default rules and must not be treated as approved
 * production engineering parameters.
 */
export const ko11DemoRequest: BoardBoxDemoRequest = {
  source: 'demo-assumption',
  label: 'KO11 演示配置假设',
  selectionMode: 'automatic',
  heightMode: 'automatic',
  product: ko11DemoProduct,
  rules: {
    fixingLengthStart: ko11DemoRule(20, 'KO11 演示长度起点固定余量'),
    fixingLengthEnd: ko11DemoRule(20, 'KO11 演示长度终点固定余量'),
    fixingWidthStart: ko11DemoRule(20, 'KO11 演示宽度起点固定余量'),
    fixingWidthEnd: ko11DemoRule(20, 'KO11 演示宽度终点固定余量'),
    wallInstallMarginLength: ko11DemoRule(0, 'KO11 演示长度方向围板安装余量'),
    wallInstallMarginWidth: ko11DemoRule(0, 'KO11 演示宽度方向围板安装余量'),
    verticalPartitionsEnabled: ko11DemoRule(true, 'KO11 演示启用竖向隔板'),
    verticalBoardThickness: ko11DemoRule(5, 'KO11 演示竖向隔板厚度'),
    verticalInstallationGap: ko11DemoRule(5, 'KO11 演示竖向隔板安装间隙'),
    verticalExtraHeight: ko11DemoRule(0, 'KO11 演示竖向隔板附加高度'),
    palletBaseHeight: ko11DemoRule(120, 'KO11 演示托盘底座高度'),
    horizontalBoardThickness: ko11DemoRule(0, 'KO11 演示水平隔板厚度'),
    interlayerSupportHeight: ko11DemoRule(0, 'KO11 演示层间支撑高度'),
    topCushion: ko11DemoRule(0, 'KO11 演示顶部缓冲'),
    topClearance: ko11DemoRule(0, 'KO11 演示顶部净空'),
    lidStructureHeight: ko11DemoRule(0, 'KO11 演示顶盖结构高度'),
    interlayerBearingApproved: ko11DemoRule(false, 'KO11 演示层间承载批准状态'),
    lidFixationApproved: ko11DemoRule(false, 'KO11 演示顶盖固定批准状态'),
    specialPartProtectionApproved: ko11DemoRule(false, 'KO11 演示特殊部件防护批准状态'),
  },
}

export const defaultBoardBoxRequest: BoardBoxRequest = {
  selectionMode: 'automatic',
  heightMode: 'automatic',
  product: {
    id: 'board-box-product-input',
    name: '待输入产品',
    dimensions: { length: 0, width: 0, height: 0 },
    source: 'user-input',
  },
  rules: defaultBoardBoxRules,
}
