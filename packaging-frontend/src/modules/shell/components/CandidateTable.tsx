import type { PackingCandidate } from '../domain/types'
import type { CandidateGoal } from '../domain/presentation'
import { layerQuantities } from '../domain/presentation'
import { CandidatePlanTable } from '../../../components/CandidatePlanTable'

type Props = { goals: CandidateGoal[]; selectedId?: string; onSelect: (candidate: PackingCandidate) => void }

export function CandidateTable({ goals, selectedId, onSelect }: Props) {
  return <CandidatePlanTable label="壳体纸箱候选方案" selectedId={selectedId}
    onSelect={id => {
      const goal = goals.find(item => item.candidate.id === id)
      if (goal) onSelect(goal.candidate)
    }}
    rows={goals.map(({ candidate, labels }) => ({
      id: candidate.id,
      note: labels.filter(label => label !== '综合推荐').join(' / '),
      quantity: candidate.quantity,
      layers: layerQuantities(candidate.placements),
      orientation: candidate.orientation.id,
      productSize: { length: candidate.orientation.sizeX, width: candidate.orientation.sizeY, height: candidate.orientation.sizeZ },
      inner: candidate.innerDimensions,
      outer: candidate.outerDimensions,
      evaluation: <><span>利用率 {candidate.utilization.toFixed(1)}%</span><small>评分 {candidate.evaluationScore.toFixed(3)}</small></>,
    }))} />
}
