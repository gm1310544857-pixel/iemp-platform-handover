import type { PackingCandidate, PackingResult } from '../domain/types'
import { translateCopy, useLanguage } from '../../../i18n/LanguageProvider'

type Props = { result?: PackingResult; candidate?: PackingCandidate }

function download(name: string, content: string, type: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([content], { type }))
  link.download = name
  link.click()
  URL.revokeObjectURL(link.href)
}

const csvCell = (value: string | number | undefined) => `"${String(value ?? '').replace(/"/g, '""')}"`
const perLayerCounts = (candidate: PackingCandidate) => Array.from({ length: candidate.layerCount }, (_, index) => candidate.placements.filter((placement) => placement.layerIndex === index).length).join('/')

function reportFields(result: PackingResult, candidate: PackingCandidate, english: boolean) {
  const tr = (value: string) => english ? translateCopy(value) : value
  const { cartonStructure, gaps, product, packingMode, specifiedQuantity } = result.inputSnapshot
  return {
    product: { ...product, id: tr(product.id) },
    unitWeightKg: product.weight,
    packingMode,
    specifiedQuantity,
    actualQuantity: candidate.quantity,
    orientation: candidate.orientation,
    productsPerLayer: perLayerCounts(candidate),
    innerDimensions: candidate.innerDimensions,
    cartonBodyOuterDimensionsWithoutLid: candidate.outerDimensions,
    completePackageDimensions: english ? 'Pending manual confirmation' : '待人工确认',
    cartonStructure: {
      name: tr(cartonStructure.structureName),
      boardLayerCount: cartonStructure.boardLayerCount,
      boardThickness: cartonStructure.boardThickness,
      effectiveBottomThickness: candidate.cartonStructureStatus?.bottomEffectiveThickness ?? cartonStructure.boardThickness,
      bottomThicknessMode: cartonStructure.bottomThicknessMode,
      cartonBodyDimensionAddition: candidate.cartonStructureStatus?.delta,
      isVerified: cartonStructure.isVerified,
    },
    gaps,
    utilization: candidate.utilization,
    unitOuterVolume: candidate.unitOuterVolume,
    checks: candidate.constraintResults,
    engineeringStatus: tr(candidate.engineeringStatus),
  }
}

export function ExportActions({ result, candidate }: Props) {
  const { language } = useLanguage()
  const english = language === 'en'
  const tr = (value: string) => english ? translateCopy(value) : value
  const disabled = !result || !candidate
  const exportJson = () => {
    if (!result || !candidate) return
    const localizedCandidate = english
      ? {
          ...candidate,
          cartonStructureStatus: candidate.cartonStructureStatus
            ? {
                ...candidate.cartonStructureStatus,
                calculationStatus: tr(candidate.cartonStructureStatus.calculationStatus),
              }
            : candidate.cartonStructureStatus,
          engineeringStatus: tr(candidate.engineeringStatus),
          recommendationReason: tr(candidate.recommendationReason),
          warnings: candidate.warnings.map(tr),
        }
      : candidate
    const localizedInput = english
      ? {
          ...result.inputSnapshot,
          product: { ...result.inputSnapshot.product, id: tr(result.inputSnapshot.product.id) },
          cartonStructure: {
            ...result.inputSnapshot.cartonStructure,
            structureName: tr(result.inputSnapshot.cartonStructure.structureName),
          },
        }
      : result.inputSnapshot
    download(
      english ? `${candidate.id}-packaging-plan.json` : `${candidate.id}-包装方案.json`,
      JSON.stringify({
        exportSchemaVersion: 3,
        language,
        inputSnapshot: localizedInput,
        candidate: localizedCandidate,
        report: reportFields(result, candidate, english),
        search: {
          searchComplete: result.searchComplete,
          searchedCandidates: result.searchedCandidates,
          feasibleCandidates: result.feasibleCandidates,
          searchLimitReason: result.searchLimitReason ? tr(result.searchLimitReason) : result.searchLimitReason,
        },
      }, null, 2),
      'application/json;charset=utf-8',
    )
  }
  const exportCsv = () => {
    if (!result || !candidate) return
    const { cartonStructure, gaps } = result.inputSnapshot
    const headings = english
      ? ['Plan', 'Product', 'Quantity', 'Orientation', 'Per-layer count', 'Inner L', 'Inner W', 'Inner H', 'Carton body outer L (excl. lid)', 'Carton body outer W (excl. lid)', 'Carton body outer H (excl. lid)', 'Carton structure', 'Board layers', 'Board thickness', 'Effective bottom thickness', 'Bottom thickness mode', 'Body delta L', 'Body delta W', 'Body delta H', 'Front gap', 'Back gap', 'Left gap', 'Right gap', 'Top gap', 'Bottom gap', 'Utilization', 'Unit body volume (excl. lid)', 'Longest edge horizontal', 'Engineering status', 'Score']
      : ['方案', '产品', '件数', '朝向', '每层实际数', '内长', '内宽', '内高', '箱身外长（不含盖）', '箱身外宽（不含盖）', '箱身外高（不含盖）', '纸箱结构', '纸板层数', '纸板厚度', '箱底有效厚度', '箱底厚度模式', '箱身增量长', '箱身增量宽', '箱身增量高', '预留前', '预留后', '预留左', '预留右', '预留上', '预留下', '利用率', '单件箱身体积（不含盖）', '最长边水平摆放', '工程状态', '评分']
    const candidates = [candidate, ...result.otherCandidates.filter((item) => item.id !== candidate.id)]
    const rows = [headings, ...candidates.map((item) => [
      item.id, tr(result.inputSnapshot.product.id), item.quantity, item.orientation.id, perLayerCounts(item),
      item.innerDimensions.length, item.innerDimensions.width, item.innerDimensions.height,
      item.outerDimensions.length, item.outerDimensions.width, item.outerDimensions.height,
      tr(cartonStructure.structureName), cartonStructure.boardLayerCount, cartonStructure.boardThickness,
      item.cartonStructureStatus?.bottomEffectiveThickness ?? cartonStructure.boardThickness, cartonStructure.bottomThicknessMode,
      item.cartonStructureStatus?.delta.length, item.cartonStructureStatus?.delta.width, item.cartonStructureStatus?.delta.height,
      gaps.front, gaps.back, gaps.left, gaps.right, gaps.top, gaps.bottom,
      item.utilization, item.unitOuterVolume,
      item.constraintResults.longestEdgeHorizontal ? (english ? 'Pass' : '通过') : (english ? 'Fail' : '未通过'),
      tr(item.engineeringStatus), item.evaluationScore,
    ])]
    download(
      english ? 'candidate-packaging-plans.csv' : '候选包装方案.csv',
      `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\n')}`,
      'text/csv;charset=utf-8',
    )
  }
  return <div className="export-actions">
    <button type="button" disabled={disabled} onClick={exportJson}>导出 JSON</button>
    <button type="button" disabled={disabled} onClick={exportCsv}>导出 CSV</button>
    <button type="button" disabled={disabled} onClick={() => window.print()}>打印报告</button>
  </div>
}
