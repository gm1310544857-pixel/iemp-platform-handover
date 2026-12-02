import { useState } from 'react'
import { PackagingWorkbench, WorkbenchError, WorkbenchMessage } from '../../components/PackagingWorkbench'
import { formatDimensions } from '../../components/formatDimensions'
import { ConstraintChecklist, DimensionCards } from '../../components/ResultDetails'
import { CandidatePlanTable } from '../../components/CandidatePlanTable'
import { planarTankOrientation } from '../../components/TankPlacementThumbnail'
import { useLanguage } from '../../i18n/LanguageProvider'
import { calculateRack, rackPlacement, type RackPlan } from './calculateRack'
import { createRackRequest, createX248Demo, type RackRequest } from './rackRequest'
import { RackForm } from './RackForm'
import { RackScene } from './RackScene'
import { RackThreeDirectionViews } from './RackThreeDirectionViews'
import type { ReportGeometry, ReportBox } from '../../exports/wordReportData'
import './rack.css'

type Props = { onSelectShell: () => void; onSelectAssembly: () => void; onSelectBoardBox: () => void }
type Submission = { request: RackRequest; result: ReturnType<typeof calculateRack> }
type Snapshot = { schemaVersion: 1; request: RackRequest; result?: Submission; demo?: boolean; selectedId?: string; stale?: boolean }
const createBlank = (): Snapshot => ({ schemaVersion: 1, request: createRackRequest() })

const rackDirection = (plan: RackPlan) => plan.orientation === 0 ? '原始方向' : '水平旋转 90°'

function rackWordGeometry(plan: RackPlan): ReportGeometry {
  const products: ReportBox[] = []
  const aggregated = plan.quantity > 4000
  plan.layers.forEach(({ quantity }, layerIndex) => {
    const addBlock = (first: number, countAcross: number, rowCount: number) => {
      products.push({ ...rackPlacement(plan, layerIndex, first), layerIndex,
        length: (countAcross - 1) * plan.layout.stepX + plan.product.length,
        width: (rowCount - 1) * plan.layout.stepZ + plan.product.width,
        height: plan.product.height,
      })
    }
    if (aggregated) {
      // Keep the extent of each occupied row group legible on dense plans.
      const completeRows = Math.floor(quantity / plan.columns)
      const partialRow = quantity % plan.columns
      if (completeRows) addBlock(0, plan.columns, completeRows)
      if (partialRow) addBlock(completeRows * plan.columns, partialRow, 1)
    } else {
      for (let index = 0; index < quantity; index += 1) addBlock(index, 1, 1)
    }
  })
  return {
    products, aggregated, baseHeight: plan.structure.base,
    dividers: plan.layers.slice(1).map((layer, index) => ({
      id: String(index), y: layer.y, label: '层间支撑位置',
    })),
  }
}

function RackDimensions({ plan }: { plan: RackPlan }) {
  return <section className="recommendation rack-dimensions">
    <DimensionCards inner={{ label: '内尺寸', value: formatDimensions(plan.inner) }}
      outer={{ label: '外尺寸', value: formatDimensions(plan.outer) }} />
    <p>内部高度为装载净高，含层间间隙与支撑厚度。外部尺寸计入已输入的框架、底座及脚轮占用。</p>
    {plan.totalWeight !== undefined && <>
      <p>产品总重量：<strong>{plan.totalWeight} kg</strong></p>
      <p>产品总重量仅计油箱，料架自重与承载能力需另行确认。</p>
    </>}
  </section>
}

function RackLayout({ plan }: { plan: RackPlan }) {
  const { language } = useLanguage()
  const english = language === 'en'
  return <>
    <RackThreeDirectionViews plan={plan} />
    <section className="rack-result-card">
    <h2>分层装载明细</h2>
    <p>{english
      ? `Each layer has ${plan.columns} × ${plan.rows} positions (columns × rows). Layers are listed from bottom to top.`
      : `单层网格为 ${plan.columns} 列 × ${plan.rows} 行，层序由底向上。`}</p>
    <table aria-label="分层装载明细">
      <thead><tr><th scope="col">装载层</th><th scope="col">数量</th><th scope="col">摆放方向</th></tr></thead>
      <tbody>{plan.layers.map((layer, index) => <tr key={index}>
        <th scope="row">{english ? `Layer ${index + 1}` : `第 ${index + 1} 层`}</th><td>{layer.quantity} 件</td><td>{rackDirection(plan)}</td>
      </tr>)}</tbody>
    </table>
  </section>
  </>
}

export function RackPackagingPage({ onSelectShell, onSelectAssembly, onSelectBoardBox }: Props) {
  const [request, setRequest] = useState(createRackRequest)
  const [submitted, setSubmitted] = useState<Submission>()
  const [demo, setDemo] = useState(false)
  const [selectedId, setSelectedId] = useState<string>()
  const stale = submitted !== undefined && submitted.request !== request
  const result = stale && submitted?.result.errors.length ? undefined : submitted?.result
  const selected = result?.candidates.find(candidate => candidate.id === selectedId) ?? result?.plan
  const candidates = result?.candidates ?? []

  const generate = () => {
    setSubmitted({ request, result: calculateRack(request) })
    setSelectedId(undefined)
  }

  const loadDemo = () => {
    setRequest(createX248Demo())
    setDemo(true)
  }
  const load = (snapshot: Snapshot) => {
    const { request: savedRequest, result: savedSubmission } = snapshot
    setRequest(savedRequest)
    setSubmitted(savedSubmission && { request: snapshot.stale ? savedSubmission.request : savedRequest, result: savedSubmission.result })
    setDemo(snapshot.demo ?? false)
    setSelectedId(snapshot.selectedId)
  }

  const structurePending = selected?.checks.some(check => check.state === 'pending')
  const unavailable = <WorkbenchMessage title="未找到可行方案">请检查产品尺寸和约束后重新生成。</WorkbenchMessage>

  return <PackagingWorkbench module="rack"
    productDimensions={submitted?.request.product ?? request.product}
    navigation={{ shell: onSelectShell, assembly: onSelectAssembly, 'board-box': onSelectBoardBox }}
    plans={{ createBlank, onLoad: load, snapshot: { schemaVersion: 1, request, result: submitted,
      demo: demo || undefined, selectedId, stale: stale || undefined } }}
    parameters={<RackForm request={request} demo={demo} onChange={setRequest} onLoadDemo={loadDemo} onGenerate={generate} />}
    result={result && {
      overview: selected && {
        title: '钢制周转料架',
        plan: { id: selected.id, index: candidates.findIndex(candidate => candidate.id === selected.id) },
        outer: selected.outer,
        outerNote: structurePending ? '理论尺寸 · 结构尺寸待确认' : undefined,
        inner: formatDimensions(selected.inner),
        quantity: selected.quantity,
        layerQuantities: selected.layers.map(layer => layer.quantity),
      },
      wordDetails: selected ? {
        product: {
          length: selected.orientation === 0 ? selected.product.length : selected.product.width,
          width: selected.orientation === 0 ? selected.product.width : selected.product.length,
          height: selected.product.height, weight: submitted?.request.product.weight,
        },
        innerNote: '含层间间隙与支撑厚度',
        outerNote: structurePending ? '理论尺寸，结构尺寸待确认' : '含框架、底座及脚轮占用',
        structure: [
          { label: '单层装载网格', value: `${selected.columns} 列 × ${selected.rows} 行` },
          { label: '底座及脚轮占用', value: `${selected.structure.base} mm` },
          { label: '层间支撑厚度', value: `${selected.structure.shelf} mm` },
          ...(selected.totalWeight === undefined ? [] : [{ label: '单架产品净重', value: `${selected.totalWeight} kg` }]),
        ],
        orientation: rackDirection(selected),
        checks: selected.checks,
        engineeringStatus: '几何布置与尺寸初算，钢结构与承载能力待校核',
        geometry: () => rackWordGeometry(selected),
      } : undefined,
      stale,
      feedback: result.errors.length ? <WorkbenchError announce>
        <ul>{result.errors.map(error => <li key={error}>{error}</li>)}</ul>
      </WorkbenchError> : structurePending && <p className="workbench-status">部分结构占用按 0 mm 参与初算，当前外尺寸为理论值。</p>,
      preview: selected && <RackScene plan={selected} />,
      engineeringNotes: selected && [
        'V1.0 输出为几何布置与尺寸初算。钢结构、承载能力、焊接、定位及运输安全需单独校核。',
        ...selected.checks.filter(check => check.state === 'pending').map(check => check.detail),
        ...(selected.totalWeight === undefined ? [] : ['产品总重量仅计油箱，料架自重与承载能力需另行确认。']),
      ],
      details: {
        dimensions: selected ? <RackDimensions plan={selected} /> : unavailable,
        layout: selected ? <RackLayout plan={selected} /> : unavailable,
        constraints: selected ? <ConstraintChecklist checks={selected.checks} /> : unavailable,
        candidates: selected && candidates.length
          ? <CandidatePlanTable label="料架候选方案" selectedId={selected.id}
            onSelect={candidates.length > 1 ? setSelectedId : undefined}
            rows={candidates.map(candidate => ({
              id: candidate.id,
              quantity: candidate.quantity,
              layers: candidate.layers.map(layer => layer.quantity),
              orientation: planarTankOrientation(candidate.orientation),
              orientationLabel: `${candidate.orientation}°`,
              productSize: candidate.product,
              inner: candidate.inner,
              outer: candidate.outer,
            }))} />
          : <WorkbenchMessage title="暂无候选方案">当前条件下没有可行候选。</WorkbenchMessage>,
      },
    }}
  />
}
