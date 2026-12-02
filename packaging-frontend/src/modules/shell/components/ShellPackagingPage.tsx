import { useState } from 'react'
import { defaultPackingRequest } from '../domain/defaults'
import { resolveCartonStructureDelta } from '../domain/cartonStructure'
import type { PackingCandidate, PackingRequest, PackingResult } from '../domain/types'
import { calculatePacking } from '../engine/search'
import { CartonPresentationScene } from '../../presentation/CartonPresentationScene'
import { FinalPresentation, PresentationLayout } from '../../presentation/FinalPresentation'
import { fromShellCandidate } from '../../presentation/presentationSpec'
import { CandidateTable } from './CandidateTable'
import { ExportActions } from './ExportActions'
import { PackingForm } from './PackingForm'
import { PrintableReport } from './PrintableReport'
import { Recommendation } from './Recommendation'
import { buildCandidateGoals, layerQuantities } from '../domain/presentation'
import { PackagingWorkbench, WorkbenchError, WorkbenchMessage } from '../../../components/PackagingWorkbench'
import { formatDimensions } from '../../../components/formatDimensions'
import { ConstraintChecklist, type ResultCheck } from '../../../components/ResultDetails'
import { cartonReportGeometry } from '../../../exports/wordReportData'

const constraintLabels = {
  longSide: '箱身长边',
  shortSide: '箱身短边',
  height: '箱身高度',
  layers: '装载层数',
  sameOrientation: '统一朝向',
  quantity: '装箱数量',
  longestEdgeHorizontal: '产品最长边水平摆放',
} satisfies Record<keyof PackingCandidate['constraintResults'], string>

const cloneRequest = (): PackingRequest => structuredClone(defaultPackingRequest)
type Snapshot = { schemaVersion: 1; request: PackingRequest; result?: PackingResult; selectedId?: string; stale?: boolean }
const createBlank = (): Snapshot => ({ schemaVersion: 1, request: cloneRequest() })

type Props = { onSelectAssembly?: () => void; onSelectBoardBox?: () => void; onSelectRack?: () => void }

export function ShellPackagingPage({ onSelectAssembly, onSelectBoardBox, onSelectRack }: Props) {
  const [request, setRequest] = useState<PackingRequest>(cloneRequest)
  const [result, setResult] = useState<PackingResult>()
  const [selected, setSelected] = useState<PackingCandidate>()
  const [stale, setStale] = useState(false)

  const updateRequest = (next: PackingRequest) => {
    const gapsChanged = (Object.keys(next.gaps) as Array<keyof PackingRequest['gaps']>)
      .some((key) => next.gaps[key] !== request.gaps[key])
    setRequest(next)
    if (!result) return
    if (gapsChanged) {
      const recalculated = calculatePacking(next)
      setResult(recalculated)
      setSelected(recalculated.recommendedCandidate)
      setStale(false)
      return
    }
    setStale(true)
  }
  const generate = () => {
    const nextResult = calculatePacking(request)
    setResult(nextResult)
    setSelected(nextResult.recommendedCandidate)
    setStale(false)
  }
  const candidateGoals = result
    ? buildCandidateGoals(result.inputSnapshot.packingMode, result.otherCandidates, result.recommendedCandidate)
    : []
  const planIndex = candidateGoals.findIndex(({ candidate }) => candidate.id === selected?.id)
  const presentation = selected ? fromShellCandidate(selected) : undefined
  const structure = result?.inputSnapshot.cartonStructure
  const checks: ResultCheck<string>[] = selected && structure ? [
    ...(Object.keys(constraintLabels) as (keyof typeof constraintLabels)[]).map(key => ({
      label: constraintLabels[key],
      state: selected.constraintResults[key] ? 'pass' as const : 'fail' as const,
    })),
    { label: '隔层支撑', state: selected.needsInterlayerSupport ? 'pending' : 'pass', detail: selected.needsInterlayerSupport ? '需要工程确认' : '当前几何未提示' },
    { label: '结构参数工程验证', state: structure.isVerified ? 'pass' : 'pending' },
  ] : []
  const thicknesses = selected?.cartonStructureStatus ?? (structure && resolveCartonStructureDelta(structure))
  const load = (snapshot: Snapshot) => {
    const { request: savedRequest, result: savedResult } = snapshot
    setRequest(savedRequest)
    setResult(savedResult)
    setSelected(savedResult && (savedResult.otherCandidates.find(candidate => candidate.id === snapshot.selectedId)
      ?? savedResult.recommendedCandidate))
    setStale(snapshot.stale ?? false)
  }

  return <PackagingWorkbench module="shell"
    productDimensions={result?.inputSnapshot.product ?? request.product}
    navigation={{ assembly: onSelectAssembly, 'board-box': onSelectBoardBox, rack: onSelectRack }}
    plans={{ createBlank, onLoad: load, snapshot: { schemaVersion: 1, request, result, selectedId: selected?.id, stale: stale || undefined } }}
    parameters={<PackingForm request={request} onChange={updateRequest} onGenerate={generate} />}
    result={result && {
      overview: selected && {
        title: '壳体纸箱包装',
        plan: { id: selected.id, index: planIndex },
        testId: 'selected-candidate-id',
        outer: selected.outerDimensions,
        outerNote: '箱身尺寸（不含盖）',
        inner: formatDimensions(selected.innerDimensions),
        quantity: selected.quantity,
        layerQuantities: layerQuantities(selected.placements),
      },
      stale: Boolean(selected && stale),
      wordDetails: selected && presentation && structure && thicknesses ? {
        product: { ...result.inputSnapshot.product, name: result.inputSnapshot.product.id },
        structure: [
          { label: '箱身结构', value: structure.structureName, note: `${structure.boardLayerCount} 层纸板` },
          { label: '纸板厚度', value: `${thicknesses.boardThickness} mm` },
          { label: '箱底有效厚度', value: `${thicknesses.bottomEffectiveThickness} mm` },
          ...(selected.productNetWeight === undefined ? [] : [{ label: '单箱产品净重', value: `${selected.productNetWeight} kg` }]),
        ],
        orientation: selected.orientation.id,
        checks,
        engineeringStatus: selected.engineeringStatus,
        geometry: () => cartonReportGeometry(presentation, thicknesses.bottomEffectiveThickness),
      } : undefined,
      engineeringNotes: selected && presentation ? [
        ...presentation.pending,
        ...(selected.needsInterlayerSupport ? ['检查状态：需要隔层支撑。'] : []),
        ...selected.warnings,
      ] : undefined,
      feedback: !selected && <WorkbenchError>{result.rejectedSummary.length
        ? <ul>{result.rejectedSummary.map(reason => <li key={reason}>{reason}</li>)}</ul>
        : <p>请检查产品尺寸、六方向预留与纸箱限制。</p>}
      </WorkbenchError>,
      preview: presentation && <FinalPresentation spec={presentation} previewOnly scene={<CartonPresentationScene spec={presentation} />} />,
      details: {
        dimensions: <Recommendation candidate={selected} result={result} stale={stale} planIndex={planIndex} />,
        layout: presentation ? <PresentationLayout spec={presentation} /> : <WorkbenchMessage title="暂无排布">当前没有可查看的装箱排布。</WorkbenchMessage>,
        constraints: selected ? <ConstraintChecklist checks={checks} /> : <WorkbenchMessage title="未找到可行方案">未找到满足当前输入的可行候选，请调整尺寸、预留或约束后重试。</WorkbenchMessage>,
        candidates: candidateGoals.length ? <CandidateTable goals={candidateGoals} selectedId={selected?.id} onSelect={setSelected} />
          : <WorkbenchMessage title="暂无其他候选方案">在当前数量、尺寸和约束下没有可比较的其他可行候选。</WorkbenchMessage>,
      },
      actions: <ExportActions result={result} candidate={selected} />,
      printReport: selected && <div className="print-report"><PrintableReport result={result} candidate={selected} /></div>,
    }}
  />
}
