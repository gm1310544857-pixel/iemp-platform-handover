export type AssemblyDimensions = { length: number; width: number; height: number }

export type AssemblyProductInput = AssemblyDimensions & { weight?: number }

/** Product-to-carton inner-wall clearances. Front/rear map to length, left/right to width, bottom/top to height. */
export type AssemblyGaps = {
  frontGap: number
  rearGap: number
  leftGap: number
  rightGap: number
  bottomGap: number
  topGap: number
}

export type AssemblyGapScheme = 'mia-reference' | 'custom'

export type AssemblyCarton = {
  id: string
  name: string
  structure: string
  material: string
  boardLayerCount: number
  innerDimensions: AssemblyDimensions
  outerDimensions: AssemblyDimensions
  source: 'reference-calculation'
}

export type AssemblyCartonConfig = {
  gaps: AssemblyGaps
  cartonStructure: {
    structure: string
    material: string
    boardLayerCount: number
    boardThickness: number
  }
  quantityPerCarton: 1
}

export type AssemblyConstraintChecks = {
  length: boolean
  width: boolean
  height: boolean
  gaps: boolean
  outerDimensions: boolean
  dataComplete: boolean
}

export type AssemblyCartonPlan = {
  type: 'new'
  orientation: 'LWH+'
  product: AssemblyProductInput
  quantityPerCarton: 1
  gaps: AssemblyGaps
  clearances: AssemblyDimensions
  zeroGapDirections: string[]
  cartonStructure: AssemblyCartonConfig['cartonStructure']
  requiredInnerDimensions: AssemblyDimensions
  carton: AssemblyCarton
  actualRemainingSpace: AssemblyDimensions
  extraSpaceBeyondRequirement: AssemblyDimensions
  constraintChecks: AssemblyConstraintChecks
  status: string
  protectionStatus: '未验证'
}

export type AssemblyCalculationResult = {
  validationErrors: string[]
  plan?: AssemblyCartonPlan
}
