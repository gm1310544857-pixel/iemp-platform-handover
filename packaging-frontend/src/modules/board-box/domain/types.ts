/** A rectangular footprint measured in millimetres. */
export type BoardBoxDimensions2D = {
  length: number
  width: number
}

/** A rectangular volume measured in millimetres. */
export type BoardBoxDimensions3D = BoardBoxDimensions2D & {
  height: number
}

export type BoardBoxCheckState = 'pass' | 'fail' | 'pending'

export type BoardBoxCheck = {
  id: string
  label: string
  state: BoardBoxCheckState
  detail?: string
}

export type BoardBoxDataSource = 'demo-assumption' | 'measured' | 'recorded-standard' | 'estimated' | 'user-input'

/** Public catalog values are immutable at every object level. */
export type BoardBoxDeepReadonly<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends readonly (infer Item)[]
    ? readonly BoardBoxDeepReadonly<Item>[]
    : T extends object
      ? { readonly [Key in keyof T]: BoardBoxDeepReadonly<T[Key]> }
      : T

export type BoardBoxProduct = {
  id: string
  name: string
  dimensions: BoardBoxDimensions3D
  weightKg?: number
  source: BoardBoxDataSource
  sourceNote?: string
}

export type BoardBoxHeightRules = {
  baseHeight: number
  lidHeightDelta: number
  minOuterHeight: number
  maxOuterHeight: number
  /** A temporary planning cap flags candidates for engineering confirmation; a confirmed cap rejects them. */
  maxOuterHeightStatus: 'temporary' | 'confirmed'
  heightIncrement: number
  maxLayers: number
}

export type BoardBoxInnerFootprintStatus = 'measured' | 'estimated' | 'not-recorded'

export type BoardBoxStandard = {
  id: string
  name: string
  cartonStyle: string
  outerFootprint: BoardBoxDimensions2D
  /** Only supplied where a physical measurement is available. */
  innerFootprint?: BoardBoxDimensions2D
  innerFootprintStatus: BoardBoxInnerFootprintStatus
  heightRules: BoardBoxHeightRules
  /** A limit is never inferred from carton dimensions or history type. */
  payloadLimit: BoardBoxPayloadLimit
  active: boolean
}

export type BoardBoxPayloadLimit =
  | { status: 'not-recorded' }
  | { status: 'confirmed'; maximumKg: number }

export type BoardBoxRules = {
  fixingLengthStart: number
  fixingLengthEnd: number
  fixingWidthStart: number
  fixingWidthEnd: number
  wallInstallMarginLength: number
  wallInstallMarginWidth: number
  verticalPartitionsEnabled: boolean
  verticalBoardThickness: number
  verticalInstallationGap: number
  verticalExtraHeight: number
  verticalBoardMaterial?: string
  palletBaseHeight: number
  horizontalBoardThickness: number
  horizontalBoardMaterial?: string
  interlayerSupportHeight: number
  topCushion: number
  topClearance: number
  lidStructureHeight: number
  interlayerBearingApproved: boolean
  lidFixationApproved: boolean
  specialPartProtectionApproved: boolean
  /** Limits the automatic layer search without changing a standard's hard maximum. */
  searchLayerLimit?: number
}

export type BoardBoxDemoRuleAssumption<T> = {
  value: T
  source: 'demo-assumption'
  label: string
}

/** Demo-only rule values keep provenance adjacent to each configured group. */
export type BoardBoxDemoRules = {
  fixingLengthStart: BoardBoxDemoRuleAssumption<number>
  fixingLengthEnd: BoardBoxDemoRuleAssumption<number>
  fixingWidthStart: BoardBoxDemoRuleAssumption<number>
  fixingWidthEnd: BoardBoxDemoRuleAssumption<number>
  wallInstallMarginLength: BoardBoxDemoRuleAssumption<number>
  wallInstallMarginWidth: BoardBoxDemoRuleAssumption<number>
  verticalPartitionsEnabled: BoardBoxDemoRuleAssumption<boolean>
  verticalBoardThickness: BoardBoxDemoRuleAssumption<number>
  verticalInstallationGap: BoardBoxDemoRuleAssumption<number>
  verticalExtraHeight: BoardBoxDemoRuleAssumption<number>
  verticalBoardMaterial?: BoardBoxDemoRuleAssumption<string>
  palletBaseHeight: BoardBoxDemoRuleAssumption<number>
  horizontalBoardThickness: BoardBoxDemoRuleAssumption<number>
  horizontalBoardMaterial?: BoardBoxDemoRuleAssumption<string>
  interlayerSupportHeight: BoardBoxDemoRuleAssumption<number>
  topCushion: BoardBoxDemoRuleAssumption<number>
  topClearance: BoardBoxDemoRuleAssumption<number>
  lidStructureHeight: BoardBoxDemoRuleAssumption<number>
  interlayerBearingApproved: BoardBoxDemoRuleAssumption<boolean>
  lidFixationApproved: BoardBoxDemoRuleAssumption<boolean>
  specialPartProtectionApproved: BoardBoxDemoRuleAssumption<boolean>
  searchLayerLimit?: BoardBoxDemoRuleAssumption<number>
}

export type BoardBoxSelectionMode = 'automatic' | 'specified-standard'

export type BoardBoxHeightMode = 'automatic' | 'manual'

export type BoardBoxAdvancedRequest = {
  allowedStandardIds?: string[]
  preferredStandardId?: string
  allowEstimatedInnerFootprints?: boolean
}

export type BoardBoxRequest<TRules = BoardBoxRules> = {
  product: BoardBoxProduct
  selectionMode: BoardBoxSelectionMode
  heightMode: BoardBoxHeightMode
  /** Used only when heightMode is manual; the later engine validates its range. */
  manualOuterHeight?: number
  /** Required for the specified-standard mode; never inferred from capacity. */
  specifiedQuantity?: number
  /** Optional immutable catalog injection for deterministic calculation and tests. */
  catalog?: readonly BoardBoxStandard[]
  rules: TRules
  advanced?: BoardBoxAdvancedRequest
}

export type BoardBoxDemoRequest = BoardBoxRequest<BoardBoxDemoRules> & {
  source: 'demo-assumption'
  label: string
}

export type BoardBoxPlacement = {
  id: string
  productIndex: number
  position: BoardBoxDimensions3D
  dimensions: BoardBoxDimensions3D
  /** Horizontal orientation only: 0 = length along box length, 90 = rotated in plane. */
  orientation: 0 | 90
  layerIndex: number
}

export type BoardBoxFixingDevice = {
  id: string
  productId: string
  side: 'length-start' | 'length-end' | 'width-start' | 'width-end'
  position: BoardBoxDimensions3D
  dimensions: BoardBoxDimensions3D
  state: 'pending'
}

export type BoardBoxSplitAdvice = {
  required: boolean
  totalQuantity: number
  perBoxCapacity: number
  boxQuantities: number[]
}

export type BoardBoxPartition = {
  id: string
  kind: 'horizontal-board' | 'vertical-A' | 'vertical-B'
  position: BoardBoxDimensions3D
  /** Undefined when a board's thickness is still unknown; it is never substituted with zero. */
  dimensions?: BoardBoxDimensions3D
  footprint?: BoardBoxDimensions2D
  spanLength?: number
  panelHeight?: number
  layerIndex?: number
  thickness?: number
  thicknessState?: BoardBoxCheckState
  material?: string
}

export type BoardBoxBomItem = {
  id: string
  name: string
  quantity: number
  unit: 'piece' | 'set' | 'sheet'
  source: BoardBoxDataSource
  note?: string
}

export type BoardBoxHorizontalBoard = {
  length: number
  width: number
  quantity: number
  thickness?: number
  material?: string
  thicknessState: BoardBoxCheckState
}

export type BoardBoxVerticalBoard = {
  type: 'A' | 'B'
  length: number
  height: number
  quantity: number
  thickness?: number
  material?: string
  thicknessState: BoardBoxCheckState
  requiresSlotConnectionDesign: boolean
}

export type BoardBoxCandidate = {
  id: string
  standard: BoardBoxStandard
  outerDimensions: BoardBoxDimensions3D
  innerDimensions?: BoardBoxDimensions3D
  /** The footprint used by the engine, retained even when fewer than one full layer of grid cells are occupied. */
  resolvedInnerFootprint?: BoardBoxDimensions2D
  innerDimensionsState: BoardBoxCheckState
  quantity: number
  /** Current installed-layer capacity retained for the candidate's actual layout. */
  capacity: number
  /** Theoretical maximum capacity of one box under the active V2 layer limits. */
  singleBoxCapacity: number
  perLayer: number
  /** Full grid capacity in the current horizontal orientation. */
  grid: { lengthCount: number; widthCount: number }
  /** Layers actually occupied by requested products and used by all physical outputs. */
  installedLayerCount: number
  orientation: 0 | 90
  /** Actual V2 pallet base height included in theoreticalOuterHeight. */
  palletBaseHeight: number
  theoreticalOuterHeight: number
  remainingSpace: BoardBoxDimensions2D
  usedSpace: BoardBoxDimensions3D
  remainingSpacePosition: BoardBoxDimensions3D
  actualGaps: BoardBoxDimensions2D
  placements: BoardBoxPlacement[]
  fixingDevices: BoardBoxFixingDevice[]
  partitions: BoardBoxPartition[]
  horizontalBoard: BoardBoxHorizontalBoard
  verticalBoards: BoardBoxVerticalBoard[]
  bom: BoardBoxBomItem[]
  checks: BoardBoxCheck[]
  warnings: string[]
  engineeringStatus: '几何预选，工程待验证' | '工程验证通过'
}

export type BoardBoxResult = {
  request: BoardBoxRequest
  recommendedCandidate?: BoardBoxCandidate
  candidates: BoardBoxCandidate[]
  checks: BoardBoxCheck[]
  calculationState: BoardBoxCheckState
  validationErrors: string[]
  rejectedReasons: string[]
  splitAdvice?: BoardBoxSplitAdvice
}
