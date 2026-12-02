import { useState } from 'react'
import { calculateBoardBox } from '../engine/calculateBoardBox'
import type { BoardBoxCandidate, BoardBoxRequest, BoardBoxResult } from '../domain/types'
import { BoardBoxCandidateTable, boardBoxLayerQuantities, orderBoardBoxCandidates } from './BoardBoxCandidateTable'
import { BoardBoxForm, createDefaultBoardBoxRequest, createKo11DemoRequest } from './BoardBoxForm'
import { BoardBoxRecommendation } from './BoardBoxRecommendation'
import { BoardBoxExportActions } from './BoardBoxExportActions'
import { BoardBoxViews } from '../visualization/BoardBoxViews'
import { BoardBoxScene } from '../visualization/BoardBoxScene'
import { FinalPresentation, PresentationLayout } from '../../presentation/FinalPresentation'
import { fromBoardBoxCandidate } from '../../presentation/presentationSpec'
import { PackagingWorkbench, WorkbenchError } from '../../../components/PackagingWorkbench'
import { formatDimensions } from '../../../components/formatDimensions'
import { ConstraintChecklist } from '../../../components/ResultDetails'
import { cartonReportGeometry } from '../../../exports/wordReportData'

type Props = { onSelectShell: () => void; onSelectAssembly: () => void; onSelectRack?: () => void }
type Snapshot = {
  schemaVersion: 1; request: BoardBoxRequest; result?: BoardBoxResult; selectedId?: string; stale?: boolean; demo?: boolean
}
const createBlank = (): Snapshot => ({ schemaVersion: 1, request: createDefaultBoardBoxRequest() })

export function BoardBoxPackagingPage({ onSelectShell, onSelectAssembly, onSelectRack }: Props) {
  const [request, setRequest] = useState<BoardBoxRequest>(createDefaultBoardBoxRequest)
  const [result, setResult] = useState<BoardBoxResult>()
  const [selected, setSelected] = useState<BoardBoxCandidate>()
  const [stale, setStale] = useState(false)
  const [demoLoaded, setDemoLoaded] = useState(false)
  const update = (next: BoardBoxRequest) => { setRequest(next); setStale(Boolean(result)) }
  const loadDemo = () => { setRequest(createKo11DemoRequest()); setDemoLoaded(true); setStale(Boolean(result)) }
  const generate = () => { const next = calculateBoardBox(request); setResult(next); setSelected(next.recommendedCandidate); setStale(false) }
  const splitAdvice = result?.splitAdvice?.required ? result.splitAdvice : undefined
  const errors = result?.validationErrors.length ? result.validationErrors : result && !result.recommendedCandidate && !splitAdvice ? result.rejectedReasons.slice(0, 3) : []
  const hasValidationErrors = Boolean(result?.validationErrors.length)
  const candidates = orderBoardBoxCandidates(result?.candidates ?? [])
  const presentation = selected ? fromBoardBoxCandidate(selected) : undefined
  const innerHeightMissing = selected && !selected.innerDimensions ? '内高未记录' : undefined
  const load = (snapshot: Snapshot) => {
    const { request: savedRequest, result: savedResult } = snapshot
    setRequest(savedRequest)
    setResult(savedResult)
    setSelected(savedResult && (savedResult.candidates.find(candidate => candidate.id === snapshot.selectedId)
      ?? savedResult.recommendedCandidate))
    setStale(snapshot.stale ?? false)
    setDemoLoaded(snapshot.demo ?? false)
  }
  const splitState = splitAdvice && <section className="split-advice-state" aria-live="polite"><p className="eyebrow">单箱容量说明 · 非工程放行</p><h2>当前指定数量需要拆分装箱</h2><p><strong>建议拆分：{splitAdvice.boxQuantities.join(' + ')} 件/箱</strong></p><p>指定 {splitAdvice.totalQuantity} 件；单箱最大容量 {splitAdvice.perBoxCapacity} 件。当前约束下，单箱无法按每层件数相同的要求装下指定数量。</p><p>该建议仅说明计算容量与拆分数量，不构成工程批准；固定结构、承载与运输仍需工程确认。</p></section>
  const noCandidateState = <section className="tab-empty-state"><h3>{splitAdvice ? '需要拆分装箱' : '暂无候选方案'}</h3><p>{splitAdvice ? `建议拆分：${splitAdvice.boxQuantities.join(' + ')} 件/箱；单箱最大容量 ${splitAdvice.perBoxCapacity} 件，不构成工程批准。` : '当前硬约束未产生可行围板箱候选，请检查尺寸、数量或筛选条件。'}</p></section>
  return <PackagingWorkbench module="board-box"
    productDimensions={result?.request.product.dimensions ?? request.product.dimensions}
    navigation={{ shell: onSelectShell, assembly: onSelectAssembly, rack: onSelectRack }}
    plans={{ createBlank, onLoad: load, snapshot: { schemaVersion: 1, request, result, selectedId: selected?.id,
      stale: stale || undefined, demo: demoLoaded || undefined } }}
    parameters={<BoardBoxForm request={request} errors={errors} demoLoaded={demoLoaded} onChange={update} onLoadDemo={loadDemo} onGenerate={generate} />}
    result={result && {
      overview: selected && {
        title: '围板箱包装推荐结果',
        plan: { id: selected.id, index: candidates.findIndex(candidate => candidate.id === selected.id) },
        subtitle: <>方案概览 · <span>{selected.standard.id}</span></>,
        testId: 'board-box-selected-candidate',
        outer: selected.outerDimensions,
        inner: formatDimensions(selected.innerDimensions ?? selected.resolvedInnerFootprint),
        innerNote: innerHeightMissing,
        quantity: selected.quantity,
        layerQuantities: boardBoxLayerQuantities(selected),
      },
      wordDetails: selected && presentation ? {
        product: { ...result.request.product.dimensions, name: result.request.product.name || result.request.product.id,
          weight: result.request.product.weightKg },
        outerNote: '含托盘底座',
        innerNote: [presentation.innerStatus, innerHeightMissing].filter(Boolean).join('，'),
        structure: [
          { label: '围板箱规格', value: selected.standard.id, note: selected.standard.cartonStyle },
          { label: '托盘底座高度', value: `${selected.palletBaseHeight} mm`, note: '已计入外高' },
          { label: '水平隔板', value: `${selected.horizontalBoard.quantity} 件`, note: selected.horizontalBoard.quantity
            ? (selected.horizontalBoard.thicknessState === 'pass' ? '材料及厚度已录入' : '材料或厚度待确认') : undefined },
          { label: '竖向隔板', value: `${selected.verticalBoards.reduce((total, board) => total + board.quantity, 0)} 件` },
        ],
        orientation: selected.orientation === 0 ? '原始方向（0°）' : '水平旋转 90°',
        checks: selected.checks,
        engineeringStatus: selected.engineeringStatus,
        geometry: () => cartonReportGeometry(presentation),
      } : undefined,
      engineeringNotes: selected && presentation ? [
        ...presentation.pending,
        ...selected.warnings.filter(warning => !selected.checks.some(check => check.detail === warning)),
      ] : undefined,
      stale: Boolean(selected && stale),
      feedback: splitState || (!selected && <WorkbenchError><p>请检查尺寸、数量或筛选条件。</p></WorkbenchError>),
      preview: selected && presentation && <FinalPresentation spec={presentation} previewOnly scene={<BoardBoxScene candidate={selected} />} />,
      details: {
        dimensions: splitAdvice ? <p>拆分数量和非工程批准说明见上方容量说明。</p> : <BoardBoxRecommendation result={result} candidate={selected} stale={stale} />,
        layout: selected && presentation ? <>
          <PresentationLayout spec={presentation} />
          <details className="technical-drawings"><summary>查看围板箱二维工程图</summary><BoardBoxViews candidate={selected} /></details>
        </> : noCandidateState,
        constraints: selected ? <ConstraintChecklist checks={selected.checks} /> : noCandidateState,
        candidates: !hasValidationErrors && candidates.length
          ? <BoardBoxCandidateTable candidates={candidates} rejectedReasons={result.rejectedReasons} measuredInnerOnly={result.request.advanced?.allowEstimatedInnerFootprints === false} selectedId={selected?.id} onSelect={setSelected} />
          : noCandidateState,
      },
      actions: <BoardBoxExportActions result={result} candidate={selected} />,
    }}
  />
}
