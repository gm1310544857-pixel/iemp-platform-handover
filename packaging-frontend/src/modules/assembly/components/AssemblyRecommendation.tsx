import type { AssemblyCalculationResult, AssemblyDimensions } from '../domain/types'
import { DimensionCards } from '../../../components/ResultDetails'
import { formatDimensions } from '../../../components/formatDimensions'

type Props = { result?: AssemblyCalculationResult }
const dimensions = (value: AssemblyDimensions) => `${value.length} × ${value.width} × ${value.height} mm`

export function AssemblyRecommendation({ result }: Props) {
  if (!result || result.validationErrors.length > 0 || !result.plan) return <section className="empty-result"><h2>等待计算</h2><p>输入总成长、宽、高和可选重量后，系统会随有效参数自动更新单件封闭纸箱方案。</p></section>
  const { plan } = result

  return <section className="recommendation assembly-recommendation" aria-live="polite">
    <div className="section-title-row"><div><p className="eyebrow">Tank ASSY · 固定方向 · 每箱 1 件</p><h2>总成纸箱包装推荐结果</h2><p className="scheme-number">方案类型：按产品尺寸设计</p></div><span className="status-chip">防护状态：{plan.protectionStatus}</span></div>
    <div className="assembly-product-summary"><span>产品：{dimensions(plan.product)}</span><span>{plan.product.weight === undefined ? '重量：未提供' : `${plan.product.weight} kg`}</span><span>单箱数量：{plan.quantityPerCarton} 件</span></div>
    <DimensionCards
      inner={{ label: '纸箱内尺寸（长×短×高）', value: formatDimensions(plan.carton.innerDimensions), testId: 'assembly-required-inner-dimensions' }}
      outer={{ label: '纸箱外尺寸（长×短×高）', value: formatDimensions(plan.carton.outerDimensions), note: '参考结构尺寸，待样箱确认', testId: 'assembly-outer-dimensions' }}
    />
    <div className="result-detail-grid"><section>
      <h3>纸箱推荐</h3><p><strong>{plan.carton.name}</strong></p>
      <p>{plan.carton.structure} · {plan.carton.material} · {plan.carton.boardLayerCount} 层</p>
    </section></div>
    <p className="assembly-status">{plan.status}</p>
  </section>
}
