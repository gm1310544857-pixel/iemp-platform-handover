import type { Dimensions, PackingCandidate, PackingMode, ProductPlacement } from './types'

export type CandidateGoal = { candidate: PackingCandidate; labels: string[] }

/** Display only: preserves candidate and placement coordinate data unchanged. */
export function displayDimensions(dimensions: Dimensions): Dimensions {
  const [length, width] = [dimensions.length, dimensions.width].sort((left, right) => right - left)
  return { length, width, height: dimensions.height }
}

export function layerQuantities(placements: ProductPlacement[]): number[] {
  const countByLayer = new Map<number, number>()
  for (const placement of placements) countByLayer.set(placement.layerIndex, (countByLayer.get(placement.layerIndex) ?? 0) + 1)
  return [...countByLayer.entries()].sort(([left], [right]) => left - right).map(([, count]) => count)
}

function lowestBy<T>(items: T[], value: (item: T) => number): T | undefined {
  return [...items].sort((left, right) => value(left) - value(right))[0]
}

/**
 * Reduce automatic results to named, genuinely computed candidates.  A goal
 * always references an original candidate; coincident goals share one row.
 */
export function buildCandidateGoals(mode: PackingMode, candidates: PackingCandidate[], recommended?: PackingCandidate): CandidateGoal[] {
  if (mode === 'specified') return candidates.map((candidate) => ({ candidate, labels: [] }))

  const actualRecommended = recommended && candidates.find((candidate) => candidate.id === recommended.id)
  const targets: Array<[string, PackingCandidate | undefined]> = [
    ['综合推荐', actualRecommended],
    ['最小外部体积', lowestBy(candidates, (candidate) => candidate.unitOuterVolume)],
    ['较低箱体', lowestBy(candidates, (candidate) => candidate.outerDimensions.height)],
    ['最少层数', lowestBy(candidates, (candidate) => candidate.layerCount)],
  ]
  const goals = new Map<string, CandidateGoal>()
  for (const [label, candidate] of targets) {
    if (!candidate) continue
    const existing = goals.get(candidate.id)
    if (existing) existing.labels.push(label)
    else goals.set(candidate.id, { candidate, labels: [label] })
  }
  return [...goals.values()]
}
