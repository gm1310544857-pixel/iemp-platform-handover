import { DimensionCards } from '../../../components/ResultDetails'
import { formatDimensions } from '../../../components/formatDimensions'
import type { BoardBoxCandidate, BoardBoxResult } from '../domain/types'

type Props = { result?: BoardBoxResult; candidate?: BoardBoxCandidate; stale: boolean }

export function BoardBoxRecommendation({ result, candidate, stale }: Props) {
  if (!result || !candidate) return <section className="empty-result"><h2>等待计算</h2><p>输入产品尺寸、数量和外高模式后，生成围板箱规格库候选。</p></section>
  const totalWeight = result.request.product.weightKg === undefined ? '待提供' : `${Number((result.request.product.weightKg * candidate.quantity).toFixed(3))} kg`
  const vertical = candidate.verticalBoards.map((item) => `${item.type}：${item.quantity} 件，${item.length} × ${item.height} mm，${item.thicknessState === 'pass' ? '厚度已知' : '厚度待确认'}`).join('；') || '无竖向隔板'
  const inner = candidate.innerDimensions ?? candidate.resolvedInnerFootprint
  const finalLayerQuantity = candidate.placements.filter((placement) => placement.layerIndex === candidate.installedLayerCount - 1).length
  const outerHeight = candidate.checks.find((item) => item.id === 'outer-height-confirmation')
  return <section className="recommendation board-box-recommendation" aria-live="polite">
    <DimensionCards
      inner={{
        label: '内净尺寸（长×短×高）',
        value: formatDimensions(inner),
        note: `${candidate.innerDimensionsState === 'pass' ? '实测长宽' : '估算长宽，待实测确认'}${candidate.innerDimensions ? '' : ' · 高度未记录'}`,
      }}
      outer={{
        label: '外部尺寸（长×短×推荐高）',
        value: formatDimensions(candidate.outerDimensions),
        note: outerHeight?.state === 'pending' ? '超过临时上限，待工程确认' : undefined,
      }}
    />
    <p className="scheme-number">标准：{candidate.standard.id} · 历史箱型：{candidate.standard.cartonStyle}</p>
    {stale && <p className="stale-notice">输入已修改，以下结果已过期；请重新生成后用于决策。</p>}
    <div className="result-detail-grid">
      <section>
        <h3>装载结果</h3>
        <p>朝向：{candidate.orientation}°</p>
        <p>{`单层网格 ${candidate.grid.lengthCount} 列 × ${candidate.grid.widthCount} 排，每层装载 ${candidate.perLayer} 件`}</p>
        <p>实际产品数量：{candidate.quantity}；理论单箱最大产品数量：{candidate.singleBoxCapacity}；实际层数：{candidate.installedLayerCount}；当前已装层网格容量：{candidate.capacity}</p>
        <p>末层实际装载数量：{finalLayerQuantity}</p>
        <p>总产品重量：{totalWeight}</p>
      </section>
      <section>
        <h3>空间与状态</h3>
        <p>固定装置：{candidate.fixingDevices.length} 个；固定装置概念示意，具体结构待工程确认</p>
        <p>单箱理论利用率：{((candidate.quantity / candidate.singleBoxCapacity) * 100).toFixed(0)}%</p>
        <p>工程状态：<strong>{candidate.engineeringStatus}</strong></p>
      </section>
    </div>
    <div className="result-detail-grid board-box-engineering">
      <section>
        <h3>隔板汇总</h3>
        <p>水平隔板：{candidate.horizontalBoard.quantity} 件，{candidate.horizontalBoard.length} × {candidate.horizontalBoard.width} mm，{candidate.horizontalBoard.thicknessState === 'pass' ? '材料/厚度已知' : '材料/厚度待确认'}</p>
        <p>竖向隔板：{vertical}</p>
      </section>
      <section>
        <h3>BOM</h3>
        <div className="candidate-table-wrap">
          <table className="assembly-table"><thead><tr><th>项目</th><th>数量</th><th>单位</th><th>来源</th></tr></thead>
            <tbody>{candidate.bom.map((item) => <tr key={item.id}><td>{item.name}{item.note ? `（${item.note}）` : ''}</td><td>{item.quantity}</td><td>{item.unit}</td><td>{item.source}</td></tr>)}</tbody>
          </table>
        </div>
      </section>
    </div>
  </section>
}
