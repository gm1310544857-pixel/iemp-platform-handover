export type Axis = 'x' | 'y' | 'z'

export type ProductDimensionAxis = 'length' | 'width' | 'height'

export type Dimensions = { length: number; width: number; height: number }

export type ProductInput = Dimensions & { id: string; weight?: number }

export type PackingGaps = {
  front: number; back: number; left: number; right: number; top: number; bottom: number
}

export type CartonConstraints = {
  maxLongSide: number; maxShortSide: number; maxHeight: number; preferredHeight: number; maxLayers: number
}

export type BottomThicknessMode = 'synchronized' | 'independent'

export type CartonStructureResolution = {
  delta: Dimensions
  boardThickness: number
  bottomEffectiveThickness: number
  bottomThicknessMode: BottomThicknessMode
  calculationStatus: '箱身尺寸已按当前纸板参数计算（不含盖）'
}

export type CartonStructure = {
  structureName: string
  boardLayerCount: number
  boardThickness: number
  bottomThicknessMode: BottomThicknessMode
  /** Only used after the user explicitly selects an independent effective bottom thickness. */
  bottomEffectiveThickness?: number
  isVerified: boolean
}

export type EvaluationWeights = { quantity: number; utilization: number; unitVolume: number }

export type PackingMode = 'specified' | 'automatic'

export type PackingRequest = {
  product: ProductInput; packingMode: PackingMode; specifiedQuantity?: number; gaps: PackingGaps
  constraints: CartonConstraints; cartonStructure: CartonStructure; evaluationWeights: EvaluationWeights; searchBudget: number
}

export type Orientation = {
  id: 'LWH+' | 'LHW+' | 'WLH+' | 'WHL+' | 'HLW+' | 'HWL+'
  sizeX: number; sizeY: number; sizeZ: number; geometryKey: string; forwardAxis: Axis
  /** The original product dimension axis mapped to carton Z in this orientation. */
  verticalProductAxis: ProductDimensionAxis
}

export type ProductPlacement = {
  productIndex: number; positionX: number; positionY: number; positionZ: number
  orientationId: Orientation['id']; layerIndex: number; sizeX: number; sizeY: number; sizeZ: number
}

export type ConstraintResults = {
  longSide: boolean; shortSide: boolean; height: boolean; layers: boolean; sameOrientation: boolean; quantity: boolean
  longestEdgeHorizontal: boolean
}

export type PackingCandidate = {
  id: string; quantity: number; orientation: Orientation; placements: ProductPlacement[]; layerCount: number
  grid: { columns: number; rows: number; layers: number }; innerDimensions: Dimensions; outerDimensions: Dimensions
  utilization: number; unitOuterVolume: number; productNetWeight?: number; gaps: PackingGaps; constraintResults: ConstraintResults
  cartonStructureStatus?: CartonStructureResolution
  needsInterlayerSupport: boolean; warnings: string[]; engineeringStatus: string; evaluationScore: number; recommendationReason: string
}

export type PackingResult = {
  recommendedCandidate?: PackingCandidate; otherCandidates: PackingCandidate[]; representativeCandidates: PackingCandidate[]; rejectedSummary: string[]
  searchComplete: boolean; searchedCandidates: number; feasibleCandidates: number; searchLimitReason?: string
  calculationTimestamp: string; inputSnapshot: PackingRequest
}
