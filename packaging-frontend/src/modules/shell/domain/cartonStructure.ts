import type { CartonStructure, CartonStructureResolution } from './types'

const nonNegative = (value: number | undefined) => Math.max(0, value ?? 0)

/**
 * V3 carton-body calculation: the package has no automatically calculated
 * lid. Horizontal dimensions receive two board thicknesses, while outside
 * height receives only the effective folded-bottom thickness.
 */
export function resolveCartonStructureDelta(structure: CartonStructure): CartonStructureResolution {
  const boardThickness = nonNegative(structure.boardThickness)
  const bottomEffectiveThickness = structure.bottomThicknessMode === 'independent'
    ? nonNegative(structure.bottomEffectiveThickness)
    : boardThickness

  return {
    delta: { length: boardThickness * 2, width: boardThickness * 2, height: bottomEffectiveThickness },
    boardThickness,
    bottomEffectiveThickness,
    bottomThicknessMode: structure.bottomThicknessMode,
    calculationStatus: '箱身尺寸已按当前纸板参数计算（不含盖）',
  }
}
