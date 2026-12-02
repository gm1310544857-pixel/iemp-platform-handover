import type { AssemblyCartonConfig, AssemblyGaps } from './types'
import { sixDirectionClearanceLabels } from '../../clearanceLabels'

export const assemblyClearanceLabels = {
  frontGap: sixDirectionClearanceLabels.front,
  rearGap: sixDirectionClearanceLabels.back,
  leftGap: sixDirectionClearanceLabels.left,
  rightGap: sixDirectionClearanceLabels.right,
  topGap: sixDirectionClearanceLabels.top,
  bottomGap: sixDirectionClearanceLabels.bottom,
} satisfies Record<keyof AssemblyGaps, string>

/**
 * V1.0 Tank ASSY-only configuration. Keep it separate from shell gaps and
 * carton-body structure rules: this module models a closed slotted carton.
 */
export const defaultAssemblyCartonConfig: AssemblyCartonConfig = {
  // The MIA project recorded only three total clearances.  These equal splits
  // are a configurable software reference, not verified product positioning.
  gaps: { frontGap: 3.5, rearGap: 3.5, leftGap: 3, rightGap: 3, bottomGap: 5.5, topGap: 5.5 },
  cartonStructure: {
    structure: '标准开槽箱',
    material: '7层瓦楞',
    boardLayerCount: 7,
    boardThickness: 7.5,
  },
  quantityPerCarton: 1,
}

export function createAssemblyCartonConfig(): AssemblyCartonConfig {
  return {
    ...defaultAssemblyCartonConfig,
    gaps: { ...defaultAssemblyCartonConfig.gaps },
    cartonStructure: { ...defaultAssemblyCartonConfig.cartonStructure },
  }
}
