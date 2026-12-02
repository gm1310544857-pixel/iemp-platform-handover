import { CandidatePlanTable } from '../../../components/CandidatePlanTable'
import { ResultDisclosure } from '../../../components/ResultDetails'
import { planarTankOrientation } from '../../../components/TankPlacementThumbnail'
import { activeBoardBoxStandards } from '../domain/config'
import type { BoardBoxCandidate } from '../domain/types'

type Props = {
  candidates: BoardBoxCandidate[]
  rejectedReasons: string[]
  measuredInnerOnly: boolean
  selectedId?: string
  onSelect: (candidate: BoardBoxCandidate) => void
}

function noCandidateReason(standardId: string, measuredInnerOnly: boolean, rejectedReasons: string[]) {
  const standard = activeBoardBoxStandards.find(item => item.id === standardId)
  if (measuredInnerOnly && standard?.innerFootprintStatus !== 'measured') return '因“仅使用已实测内净尺寸”筛选，未生成候选'
  const reasons = rejectedReasons.filter(reason => reason.startsWith(`${standardId} `))
  const multiLayer = reasons.find(reason => /(?:[2-9]|[1-9]\d+) 层/.test(reason))
  return multiLayer ? `已评估多层：${multiLayer}` : reasons[reasons.length - 1] ?? '没有满足当前硬约束的候选'
}

export function orderBoardBoxCandidates(candidates: BoardBoxCandidate[]) {
  const byStandard = new Map<string, BoardBoxCandidate[]>()
  for (const candidate of candidates) {
    const id = candidate.standard.id
    const group = byStandard.get(id)
    if (group) group.push(candidate)
    else byStandard.set(id, [candidate])
  }
  return activeBoardBoxStandards.flatMap(standard => byStandard.get(standard.id) ?? [])
}

export function boardBoxLayerQuantities(candidate: BoardBoxCandidate) {
  const layers = Array<number>(candidate.installedLayerCount).fill(0)
  for (const placement of candidate.placements) layers[placement.layerIndex] += 1
  return layers
}

export function BoardBoxCandidateTable({ candidates, rejectedReasons, measuredInnerOnly, selectedId, onSelect }: Props) {
  const included = new Set(candidates.map(candidate => candidate.standard.id))
  const excluded = activeBoardBoxStandards.filter(standard => !included.has(standard.id))

  return <section aria-label="围板箱候选结果">
    <CandidatePlanTable label="围板箱候选方案" selectedId={selectedId}
      actionLabel={() => '选择候选'}
      onSelect={id => {
        const candidate = candidates.find(item => item.id === id)
        if (candidate) onSelect(candidate)
      }}
      rows={candidates.map(candidate => {
        return {
          id: candidate.id,
          note: candidate.standard.id,
          quantity: candidate.quantity,
          layers: boardBoxLayerQuantities(candidate),
          orientation: planarTankOrientation(candidate.orientation),
          productSize: candidate.placements[0]?.dimensions,
          inner: candidate.innerDimensions ?? candidate.resolvedInnerFootprint,
          outer: candidate.outerDimensions,
          evaluation: <span>理论利用率 {((candidate.quantity / candidate.singleBoxCapacity) * 100).toFixed(0)}%</span>,
        }
      })} />
    {excluded.length > 0 && <ResultDisclosure label="未入选规格及原因">
      <ul>{excluded.map(({ id }) => <li key={id}><strong>{id}</strong> {noCandidateReason(id, measuredInnerOnly, rejectedReasons)}</li>)}</ul>
    </ResultDisclosure>}
  </section>
}
