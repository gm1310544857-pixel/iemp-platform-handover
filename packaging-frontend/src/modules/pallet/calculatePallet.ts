import { decimalScale } from '../measurementMath'

export type PalletDimensions = { length: number; width: number; height: number }

export type PalletSettings = {
  maxLength: number | null
  maxWidth: number | null
  maxHeight: number | null
  rows: number | null
  layers: number | null
  layoutId?: string
  totalProducts?: number
}

export type PalletLayout = PalletDimensions & {
  id: string
  rotation: 0 | 90
  perRow: 1 | 2
  rows: number
  layers: number
  quantity: number
}

export const palletBaseHeight = 150
export const palletLimits = { maxLength: 1800, maxWidth: 1200, maxHeight: 1900 } as const
export const defaultPalletSettings: PalletSettings = { ...palletLimits, rows: null, layers: null }

export function calculatePackingDemand(productsPerPackage: number, packagesPerPallet?: number, totalProducts?: number) {
  const validTotal = totalProducts !== undefined && Number.isSafeInteger(totalProducts) && totalProducts >= 0
  const packages = validTotal && Number.isSafeInteger(productsPerPackage) && productsPerPackage > 0
    ? Math.ceil(totalProducts / productsPerPackage)
    : undefined
  const pallets = packages === 0 ? 0 : packages !== undefined && packagesPerPallet !== undefined
    ? Math.ceil(packages / packagesPerPallet)
    : undefined
  return { validTotal, packages, pallets }
}

type PalletResult = {
  layouts: PalletLayout[]
  maxLayers: number
  issue?: 'package' | 'limits' | 'rows' | 'layers' | 'height' | 'footprint'
}

export function calculatePallet(load: PalletDimensions, settings: PalletSettings): PalletResult {
  const { maxLength, maxWidth, maxHeight, rows, layers: requestedLayers } = settings
  const empty: PalletResult = { layouts: [], maxLayers: 0 }
  if (![load.length, load.width, load.height].every(value => Number.isFinite(value) && value > 0)) {
    return { ...empty, issue: 'package' }
  }
  if (!(maxLength !== null && maxLength > 0 && maxLength <= palletLimits.maxLength
    && maxWidth !== null && maxWidth > 0 && maxWidth <= palletLimits.maxWidth
    && maxHeight !== null && maxHeight > palletBaseHeight && maxHeight <= palletLimits.maxHeight)) {
    return { ...empty, issue: 'limits' }
  }
  if (rows !== null && (!Number.isSafeInteger(rows) || rows < 1)) return { ...empty, issue: 'rows' }
  if (requestedLayers !== null && (!Number.isSafeInteger(requestedLayers) || requestedLayers < 1)) return { ...empty, issue: 'layers' }

  const scale = decimalScale(load.length, load.width, load.height, maxLength, maxWidth, maxHeight)
  const units = (mm: number) => Math.round(mm * scale)
  const heightUnits = units(load.height)
  const lengthUnits = units(Math.max(load.length, load.width))
  const widthUnits = units(Math.min(load.length, load.width))
  if (!heightUnits || !lengthUnits || !widthUnits) return { ...empty, issue: 'package' }
  const base = units(palletBaseHeight)
  // Measurements use integer units here, so subtract one unit for a strict limit.
  const maxLayers = Math.max(0, Math.floor((units(maxHeight) - base - 1) / heightUnits))
  const layers = requestedLayers ?? maxLayers
  if (layers < 1 || layers > maxLayers) return { ...empty, maxLayers, issue: 'height' }

  const layouts: PalletLayout[] = []
  const rotations = lengthUnits === widthUnits ? [0] as const : [0, 90] as const
  for (const rotation of rotations) {
    const length = rotation === 0 ? lengthUnits : widthUnits
    const width = rotation === 0 ? widthUnits : lengthUnits
    const rowCapacity = Math.floor((units(maxWidth) - 1) / width)
    const actualRows = rows ?? rowCapacity
    if (actualRows < 1 || actualRows > rowCapacity) continue

    for (const perRow of [1, 2] as const) {
      const occupiedLength = perRow * length
      if (occupiedLength >= units(maxLength)) continue
      const quantity = perRow * actualRows * layers
      if (!Number.isSafeInteger(quantity)) continue
      layouts.push({
        id: `${rotation}-${perRow}`,
        rotation, perRow, rows: actualRows, layers, quantity,
        length: occupiedLength / scale,
        width: (actualRows * width) / scale,
        height: (base + layers * heightUnits) / scale,
      })
    }
  }
  layouts.sort((a, b) => b.quantity - a.quantity || b.perRow - a.perRow || a.rotation - b.rotation)
  return { layouts, maxLayers, issue: layouts.length ? undefined : 'footprint' }
}
