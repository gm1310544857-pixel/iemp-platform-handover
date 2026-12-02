import type { ResultCheck } from '../components/ResultDetails'
import type { PresentationDimensions, PresentationSpec } from '../modules/presentation/presentationSpec'
import type { PalletSettings } from '../modules/pallet/calculatePallet'
import type { OpenPlan, PackagingModule } from '../plans/planApi'

export type ReportBox = PresentationDimensions & { x: number; y: number; z: number; layerIndex: number }

export type ReportGeometry = {
  products: readonly ReportBox[]
  dividers?: PresentationSpec['dividers']
  verticalDividers?: readonly ReportBox[]
  baseHeight?: number
  aggregated?: boolean
}

export type ReportFact = { label: string; value: string; note?: string }

export type WordReportDetails = {
  product: PresentationDimensions & { name?: string; weight?: number }
  structure: readonly ReportFact[]
  innerNote?: string
  outerNote?: string
  orientation: string
  checks: readonly ResultCheck<string>[]
  engineeringStatus: string
  geometry: () => ReportGeometry
}

export type WordReport = WordReportDetails & {
  module: PackagingModule
  title: string
  candidate: { id: string; name: string }
  inner: string
  outer: PresentationDimensions
  quantity: number
  layerQuantities: readonly number[]
  stale?: boolean
  engineeringNotes: readonly string[]
  palletSettings: PalletSettings
}

export type ReportRecord = { displayed: OpenPlan['displayed']; modified: boolean }

export function cartonReportGeometry(spec: PresentationSpec, baseHeight = spec.palletBaseHeight): ReportGeometry {
  return {
    products: spec.placements,
    dividers: spec.dividers,
    verticalDividers: spec.verticalDividers,
    baseHeight,
  }
}
