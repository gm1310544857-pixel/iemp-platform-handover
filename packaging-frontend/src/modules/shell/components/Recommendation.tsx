import type { PackingCandidate, PackingResult } from '../domain/types'
import { displayDimensions, layerQuantities } from '../domain/presentation'
import { DimensionCards } from '../../../components/ResultDetails'
import { formatPlanName } from '../../../components/formatPlanName'

type Props = { candidate?: PackingCandidate; result?: PackingResult; stale: boolean; planIndex: number }

const dimensions = (item: { length: number; width: number; height: number }) => {
  const displayed = displayDimensions(item)
  return `${displayed.length} × ${displayed.width} × ${displayed.height} mm`
}

export function Recommendation({ candidate, result, stale, planIndex }: Props) {
  if (!result) return <section className="empty-result"><h2>等待计算</h2><p>填写尺寸与六方向预留后，生成壳体纸箱包装方案。</p></section>
  if (!candidate) return <section className="empty-result"><h2>未找到可行方案</h2><p>{result.rejectedSummary.join('；') || '请检查产品尺寸、六方向预留与纸箱限制。'}</p></section>

  return <section className="recommendation" aria-live="polite">
    <div className="section-title-row">
      <div><p className="eyebrow">{result.searchComplete ? '当前规则网格模型内的最优方案' : '已搜索范围内的推荐方案'}</p><h2>推荐壳体纸箱包装方案</h2><p className="scheme-number">{formatPlanName(planIndex)}</p></div>
      <span className="status-chip">{candidate.engineeringStatus}</span>
    </div>
    {stale && <p className="stale-notice">输入参数已调整，以下是旧参数结果；请重新生成。</p>}
    <DimensionCards
      inner={{ label: '内尺寸（长×短×高）', value: dimensions(candidate.innerDimensions), note: '产品包络与六方向预留形成的可用内腔' }}
      outer={{ label: '箱身外尺寸（不含盖，长×短×高）', value: dimensions(candidate.outerDimensions), note: '按当前纸板厚度与箱底有效厚度计算' }}
    />
    <div className="result-detail-grid">
      <section><h3>装箱摆放说明</h3><p><strong data-testid="recommended-quantity">{candidate.quantity} 件</strong>，统一朝向 {candidate.orientation.id}；网格 {candidate.grid.columns} × {candidate.grid.rows} × {candidate.grid.layers}，实际 {candidate.layerCount} 层。</p><p>每层真实件数：{layerQuantities(candidate.placements).map((count, index) => `第 ${index + 1} 层 ${count} 件`).join('；')}。</p></section>
      <section><h3>纸箱材料摘要</h3><p>{result.inputSnapshot.cartonStructure.boardLayerCount} 层瓦楞纸板；纸板厚度 {result.inputSnapshot.cartonStructure.boardThickness} mm；箱底有效厚度 {candidate.cartonStructureStatus?.bottomEffectiveThickness ?? result.inputSnapshot.cartonStructure.boardThickness} mm。</p><p>{candidate.cartonStructureStatus?.calculationStatus ?? '箱身尺寸计算状态待确认'}。{result.inputSnapshot.cartonStructure.isVerified ? '结构参数已工程验证。' : '结构参数尚未工程验证。'}</p></section>
      <section><h3>推荐依据</h3><p>{candidate.recommendationReason}</p><p>理论利用率 {candidate.utilization.toFixed(1)}%；单件箱身外部体积（不含盖）{candidate.unitOuterVolume.toFixed(3)} m³。</p></section>
    </div>
  </section>
}
