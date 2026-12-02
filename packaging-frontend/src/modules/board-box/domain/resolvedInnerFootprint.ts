import type { BoardBoxCandidate, BoardBoxDimensions2D } from './types'

/** Use measured dimensions when available; otherwise reconstruct the candidate's estimated inner footprint. */
export function resolvedBoardBoxInnerFootprint(candidate: BoardBoxCandidate): BoardBoxDimensions2D {
  if (candidate.resolvedInnerFootprint) return candidate.resolvedInnerFootprint
  if (candidate.standard.innerFootprint) return candidate.standard.innerFootprint
  const layer = candidate.placements.filter((item) => item.layerIndex === 0)
  if (!layer.length) return candidate.standard.outerFootprint
  const minLength = Math.min(...layer.map((item) => item.position.length))
  const minWidth = Math.min(...layer.map((item) => item.position.width))
  const maxLength = Math.max(...layer.map((item) => item.position.length + item.dimensions.length))
  const maxWidth = Math.max(...layer.map((item) => item.position.width + item.dimensions.width))
  return { length: maxLength + minLength + candidate.remainingSpace.length, width: maxWidth + minWidth + candidate.remainingSpace.width }
}
