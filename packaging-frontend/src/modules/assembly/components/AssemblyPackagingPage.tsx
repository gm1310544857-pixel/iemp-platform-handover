import { useState } from 'react'
import { calculateAssemblyCarton } from '../domain/calculateAssemblyCarton'
import { createAssemblyCartonConfig } from '../domain/config'
import type { AssemblyCalculationResult, AssemblyCartonConfig, AssemblyGaps, AssemblyProductInput } from '../domain/types'
import { AssemblyForm } from './AssemblyForm'
import { AssemblyRecommendation } from './AssemblyRecommendation'
import { CartonPresentationScene } from '../../presentation/CartonPresentationScene'
import { FinalPresentation, PresentationLayout } from '../../presentation/FinalPresentation'
import { fromAssemblyPlan } from '../../presentation/presentationSpec'
import { PackagingWorkbench, WorkbenchError, WorkbenchMessage } from '../../../components/PackagingWorkbench'
import { formatDimensions } from '../../../components/formatDimensions'
import { ConstraintChecklist, type ResultCheck } from '../../../components/ResultDetails'
import { CandidatePlanTable } from '../../../components/CandidatePlanTable'
import { cartonReportGeometry } from '../../../exports/wordReportData'

const constraintLabels = {
  length: '内长',
  width: '内宽',
  height: '内高',
  gaps: '六方向间隙',
  outerDimensions: '纸箱外尺寸',
  dataComplete: '产品尺寸',
} as const

type Props = { onSelectShell: () => void; onSelectBoardBox?: () => void; onSelectRack?: () => void }
const emptyProduct = (): AssemblyProductInput => ({ length: 0, width: 0, height: 0 })
type Snapshot = { schemaVersion: 1; request: AssemblyProductInput; config: AssemblyCartonConfig; result?: AssemblyCalculationResult }
const createBlank = (): Snapshot => ({ schemaVersion: 1, request: emptyProduct(), config: createAssemblyCartonConfig() })

export function AssemblyPackagingPage({ onSelectShell, onSelectBoardBox, onSelectRack }: Props) {
  const [product, setProduct] = useState<AssemblyProductInput>(emptyProduct)
  const [config, setConfig] = useState<AssemblyCartonConfig>(createAssemblyCartonConfig)
  const [result, setResult] = useState<AssemblyCalculationResult>()
  const recalculate = (nextProduct: AssemblyProductInput, nextConfig: AssemblyCartonConfig) => setResult(calculateAssemblyCarton(nextProduct, nextConfig))
  const updateProduct = (next: AssemblyProductInput) => { setProduct(next); recalculate(next, config) }
  const updateGaps = (gaps: AssemblyGaps) => {
    const next = { ...config, gaps }
    setConfig(next)
    recalculate(product, next)
  }
  const updateStructure = (patch: Partial<AssemblyCartonConfig['cartonStructure']>) => {
    const next = { ...config, cartonStructure: { ...config.cartonStructure, ...patch } }
    setConfig(next)
    recalculate(product, next)
  }
  const generate = () => recalculate(product, config)
  const errors = result?.validationErrors ?? []
  const presentation = result?.plan ? fromAssemblyPlan(result.plan) : undefined
  const load = (snapshot: Snapshot) => {
    setProduct(snapshot.request)
    setConfig(snapshot.config)
    setResult(snapshot.result)
  }

  const plan = result?.plan
  const checks: ResultCheck<string>[] = plan ? [
    ...(Object.keys(constraintLabels) as (keyof typeof constraintLabels)[]).map(key => ({
      label: constraintLabels[key],
      state: plan.constraintChecks[key] ? 'pass' as const : 'fail' as const,
    })),
    { label: '防护验证', state: 'pending', detail: plan.protectionStatus },
  ] : []
  return <PackagingWorkbench module="assembly"
    productDimensions={plan?.product ?? product}
    navigation={{ shell: onSelectShell, 'board-box': onSelectBoardBox, rack: onSelectRack }}
    plans={{ createBlank, onLoad: load, snapshot: { schemaVersion: 1, request: product, config, result } }}
    parameters={<AssemblyForm product={product} config={config} errors={errors} onProductChange={updateProduct} onGapsChange={updateGaps} onStructureChange={updateStructure} onGenerate={generate} />}
    result={result && {
      overview: plan && {
        title: '总成纸箱推荐',
        plan: { id: plan.carton.id, index: 0 },
        outer: plan.carton.outerDimensions,
        outerNote: '参考外高按箱顶、箱底各一层纸板计算',
        inner: formatDimensions(plan.carton.innerDimensions),
        quantity: plan.quantityPerCarton,
        layerQuantities: [plan.quantityPerCarton],
      },
      wordDetails: plan && presentation ? {
        product: plan.product,
        structure: [
          { label: '纸箱结构', value: plan.carton.structure, note: plan.carton.name },
          { label: '纸板材料', value: plan.carton.material, note: `${plan.carton.boardLayerCount} 层纸板` },
          { label: '纸板厚度', value: `${plan.cartonStructure.boardThickness} mm` },
        ],
        orientation: `${plan.orientation}（固定方向）`,
        checks,
        engineeringStatus: plan.status,
        geometry: () => cartonReportGeometry(presentation, plan.cartonStructure.boardThickness),
      } : undefined,
      engineeringNotes: plan && presentation ? [
        ...presentation.pending,
        '参考外高按箱顶、箱底各一层纸板计算。实际成型外高待样箱确认。',
        '本方案仅完成纸箱尺寸计算。内部支撑、零件避让、实际装箱及包装防护能力不在本版本验证范围内。',
        ...(plan.zeroGapDirections.length > 0 ? [`${plan.zeroGapDirections.join('、')}方向设为 0 mm，未提供该方向的产品预留空间，实际包装适用性需确认。`] : []),
        ...(plan.product.weight === undefined ? ['重量：未提供'] : []),
      ] : undefined,
      feedback: !plan && <WorkbenchError><p>请先修正左侧输入错误。</p></WorkbenchError>,
      preview: presentation && <FinalPresentation spec={presentation} previewOnly scene={<CartonPresentationScene spec={presentation} />} />,
      details: {
        dimensions: <AssemblyRecommendation result={result} />,
        layout: presentation ? <PresentationLayout spec={presentation} /> : <WorkbenchMessage title="暂无排布">当前没有可查看的装箱排布。</WorkbenchMessage>,
        constraints: plan ? <ConstraintChecklist checks={checks} /> : <p>请先修正左侧输入错误。</p>,
        candidates: plan ? <CandidatePlanTable label="总成纸箱候选方案" selectedId={plan.carton.id}
          rows={[{
            id: plan.carton.id,
            quantity: plan.quantityPerCarton,
            layers: [plan.quantityPerCarton],
            orientation: plan.orientation,
            productSize: plan.product,
            inner: plan.carton.innerDimensions,
            outer: plan.carton.outerDimensions,
          }]} /> : <WorkbenchMessage title="暂无候选方案">请先修正左侧输入错误。</WorkbenchMessage>,
      },
    }}
  />
}
