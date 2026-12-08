import type { PackingCandidate, PackingResult } from '../domain/types'
import { OrthographicViews } from '../visualization/OrthographicViews'
import { formatDimensions } from '../../../components/formatDimensions'
import { translateCopy, useLanguage } from '../../../i18n/LanguageProvider'

type PrintableReportProps = {
  result: PackingResult
  candidate?: PackingCandidate
}

const millimeters = (value: number) => `${Number(value.toFixed(3))} mm`
const dimensions = (value: { length: number; width: number; height: number }) => `${value.length} × ${value.width} × ${value.height} mm`

export function PrintableReport({ result, candidate: suppliedCandidate }: PrintableReportProps) {
  const { language } = useLanguage()
  const english = language === 'en'
  const tr = (value: string) => english ? translateCopy(value) : value
  const statusText = (passed: boolean) => passed ? (english ? 'Pass' : '通过') : (english ? 'Fail' : '未通过')
  const candidate = suppliedCandidate ?? result.recommendedCandidate
  if (!candidate) {
    return <section aria-label={english ? 'Printable packaging plan report' : '打印包装方案报告'}>
      <h2>{english ? 'Printable packaging plan report' : '打印包装方案报告'}</h2>
      <p>{english ? 'No printable feasible plan is available for the current inputs.' : '当前输入没有可打印的可行方案。'}</p>
    </section>
  }
  const { product, gaps, cartonStructure, constraints, packingMode, specifiedQuantity } = result.inputSnapshot
  const effectiveBottom = candidate.cartonStructureStatus?.bottomEffectiveThickness ?? cartonStructure.boardThickness

  if (english) {
    return <article data-testid="printable-report" style={{ maxWidth: 1100, margin: '0 auto', background: '#fff', color: '#172f44', padding: 28 }}>
      <header style={{ borderBottom: '2px solid #1e557e', marginBottom: 16 }}>
        <h1 style={{ margin: '0 0 6px' }}>Packaging Plan Print Report</h1>
        <p>Plan {candidate.id} | Generated: {new Date(result.calculationTimestamp).toLocaleString('en-US')}</p>
      </header>
      <button type="button" className="no-print" onClick={() => window.print()}>Print this report</button>

      <section>
        <h2>Input Snapshot</h2>
        <dl>
          <dt>Product</dt><dd><strong>{tr(product.id)}</strong>, {dimensions(product)}</dd>
          <dt>Unit weight</dt><dd>{product.weight === undefined ? 'Not provided (load-bearing conclusion unavailable)' : `${product.weight} kg`}</dd>
          <dt>Loading mode</dt><dd>{packingMode === 'specified' ? `Specified quantity: ${specifiedQuantity ?? candidate.quantity} pcs` : 'Automatic quantity recommendation'}</dd>
          <dt>Carton structure</dt><dd>{tr(cartonStructure.structureName)}; Board layers: {cartonStructure.boardLayerCount}; Board thickness: {cartonStructure.boardThickness} mm; Effective bottom thickness: {effectiveBottom} mm; Bottom thickness mode: {cartonStructure.bottomThicknessMode === 'independent' ? 'Independent' : 'Synced with board thickness'}.</dd>
          <dt>Constraints</dt><dd>Max long side &lt; {constraints.maxLongSide} mm; Max short side &lt; {constraints.maxShortSide} mm; Max height ≤ {constraints.maxHeight} mm; Preferred height {constraints.preferredHeight} mm; Max {constraints.maxLayers} layers</dd>
          <dt>Evaluation weights</dt><dd>Quantity {result.inputSnapshot.evaluationWeights.quantity}; Utilization {result.inputSnapshot.evaluationWeights.utilization}; Unit carton volume (excl. lid) {result.inputSnapshot.evaluationWeights.unitVolume}</dd>
          <dt>Search budget</dt><dd>{result.inputSnapshot.searchBudget} candidates</dd>
        </dl>
      </section>

      <section>
        <h2>Plan &amp; Validation Status</h2>
        <dl>
          <dt>Actual quantity</dt><dd>{candidate.quantity} pcs</dd>
          <dt>Uniform orientation</dt><dd>{candidate.orientation.id}, forward axis {candidate.orientation.forwardAxis.toUpperCase()}</dd>
          <dt>Inner dimensions</dt><dd>{formatDimensions(candidate.innerDimensions)}</dd>
          <dt>Carton body outer dimensions (excl. lid)</dt><dd>{formatDimensions(candidate.outerDimensions)}</dd>
          <dt>Complete package outer dimensions</dt><dd>Pending manual confirmation (lid excluded from this stage)</dd>
          <dt>Layers / Grid</dt><dd>{candidate.layerCount} layers / {candidate.grid.columns} × {candidate.grid.rows} × {candidate.grid.layers}</dd>
          <dt>Units per layer</dt><dd>{Array.from({ length: candidate.layerCount }, (_, index) => <span key={index} style={{ display: 'block' }}>Layer {index + 1}: {candidate.placements.filter((placement) => placement.layerIndex === index).length} pcs</span>)}</dd>
          <dt>Product net weight</dt><dd>{candidate.productNetWeight === undefined ? 'Pending (unit weight not provided)' : `${Number(candidate.productNetWeight.toFixed(3))} kg`}</dd>
          <dt>Metrics</dt><dd>Utilization {candidate.utilization.toFixed(2)}%; Unit body volume (excl. lid) {candidate.unitOuterVolume.toFixed(3)} m³; Score {candidate.evaluationScore.toFixed(3)}</dd>
          <dt>Recommendation note</dt><dd>{tr(candidate.recommendationReason)}</dd>
          <dt>Engineering status</dt><dd>{tr(candidate.engineeringStatus)}</dd>
          <dt>Constraint checks</dt><dd>Long side: {statusText(candidate.constraintResults.longSide)}; Short side: {statusText(candidate.constraintResults.shortSide)}; Height: {statusText(candidate.constraintResults.height)}; Layers: {statusText(candidate.constraintResults.layers)}; Uniform orientation: {statusText(candidate.constraintResults.sameOrientation)}; Quantity: {statusText(candidate.constraintResults.quantity)}; Longest edge horizontal: {statusText(candidate.constraintResults.longestEdgeHorizontal)}; {candidate.needsInterlayerSupport ? 'Interlayer support required' : 'No missing lower support detected'}</dd>
          <dt>Search status</dt><dd>{result.searchComplete ? 'Complete search' : 'Within search budget'}; Searched {result.searchedCandidates} candidates; Feasible {result.feasibleCandidates}{result.searchLimitReason ? `; ${tr(result.searchLimitReason)}` : ''}</dd>
        </dl>
      </section>

      <section>
        <h2>Six-Direction Clearances (Carton Coordinate System)</h2>
        <p>Front / Back / Left / Right / Top / Bottom: {millimeters(gaps.front)} / {millimeters(gaps.back)} / {millimeters(gaps.left)} / {millimeters(gaps.right)} / {millimeters(gaps.top)} / {millimeters(gaps.bottom)}</p>
      </section>

      <section>
        <h2>Actual Product Coordinates</h2>
        <ol>{candidate.placements.map((placement) => <li key={placement.productIndex}>Product {placement.productIndex}: X={placement.positionX} mm, Y={placement.positionY} mm, Z={placement.positionZ} mm; Size {placement.sizeX} × {placement.sizeY} × {placement.sizeZ} mm; Layer {placement.layerIndex + 1}</li>)}</ol>
      </section>

      <section>
        <h2>Orthographic Packaging Views</h2>
        <OrthographicViews candidate={candidate} />
      </section>

      <section>
        <h2>Checks &amp; Pending Engineering Verification</h2>
        <ul>
          <li>Products are calculated using rectangular envelopes; physical shell interference, contact, and dunnage validation are required.</li>
          <li>Dimensions represent preliminary open-top carton body results; lid, complete package outer dimensions, and structural strength require manual confirmation.</li>
          <li>Carton strength, handling, transport shock, and material verification must be completed prior to production release.</li>
          {candidate.warnings.map((warning) => <li key={warning}>{tr(warning)}</li>)}
        </ul>
      </section>
    </article>
  }

  return <article data-testid="printable-report" style={{ maxWidth: 1100, margin: '0 auto', background: '#fff', color: '#172f44', padding: 28 }}>
    <header style={{ borderBottom: '2px solid #1e557e', marginBottom: 16 }}>
      <h1 style={{ margin: '0 0 6px' }}>打印包装方案报告</h1>
      <p>方案 {candidate.id}｜生成时间：{new Date(result.calculationTimestamp).toLocaleString('zh-CN')}</p>
    </header>
    <button type="button" className="no-print" onClick={() => window.print()}>打印此报告</button>

    <section>
      <h2>输入参数快照</h2>
      <dl>
        <dt>产品</dt><dd><strong>{product.id}</strong>，{dimensions(product)}</dd>
        <dt>单件重量</dt><dd>{product.weight === undefined ? '未提供，无法生成重量承载结论' : `${product.weight} kg`}</dd>
        <dt>装箱模式</dt><dd>{packingMode === 'specified' ? `指定数量${specifiedQuantity ?? candidate.quantity} 件` : '自动推荐数量'}</dd>
        <dt>纸箱材料</dt><dd>{cartonStructure.structureName}；纸板层数：{cartonStructure.boardLayerCount}；纸板厚度：{cartonStructure.boardThickness} mm；箱底有效厚度：{effectiveBottom} mm；箱底厚度模式：{cartonStructure.bottomThicknessMode === 'independent' ? '单独设置' : '与纸板厚度同步'}。</dd>
        <dt>约束</dt><dd>最长边 &lt; {constraints.maxLongSide} mm；短边 &lt; {constraints.maxShortSide} mm；最大高度 ≤ {constraints.maxHeight} mm；首选高度 {constraints.preferredHeight} mm；最多 {constraints.maxLayers} 层</dd>
        <dt>评分权重</dt><dd>评分权重：装箱数量 {result.inputSnapshot.evaluationWeights.quantity}；利用率 {result.inputSnapshot.evaluationWeights.utilization}；单件箱身体积（不含盖） {result.inputSnapshot.evaluationWeights.unitVolume}</dd>
        <dt>搜索预算</dt><dd>{result.inputSnapshot.searchBudget} 个候选</dd>
      </dl>
    </section>

    <section>
      <h2>方案与检查状态</h2>
      <dl>
        <dt>实际装箱数量</dt><dd>{candidate.quantity} 件</dd>
        <dt>统一朝向</dt><dd>{candidate.orientation.id}，头向 {candidate.orientation.forwardAxis.toUpperCase()} 轴</dd>
        <dt>纸箱内尺寸</dt><dd>{formatDimensions(candidate.innerDimensions)}</dd>
        <dt>箱身外尺寸（不含盖）</dt><dd>{formatDimensions(candidate.outerDimensions)}</dd>
        <dt>完整包装外尺寸</dt><dd>待人工确认（箱盖不参与本阶段计算）</dd>
        <dt>层数 / 网格</dt><dd>{candidate.layerCount} 层 / {candidate.grid.columns} × {candidate.grid.rows} × {candidate.grid.layers}</dd>
        <dt>每层实际产品数</dt><dd>{Array.from({ length: candidate.layerCount }, (_, index) => <span key={index} style={{ display: 'block' }}>第 {index + 1} 层：实际 {candidate.placements.filter((placement) => placement.layerIndex === index).length} 件</span>)}</dd>
        <dt>产品净重</dt><dd>{candidate.productNetWeight === undefined ? '待计算（未提供单件重量）' : `${Number(candidate.productNetWeight.toFixed(3))} kg`}</dd>
        <dt>评价指标</dt><dd>利用率 {candidate.utilization.toFixed(2)}%；单件箱身体积（不含盖） {candidate.unitOuterVolume.toFixed(3)} m³；综合评分 {candidate.evaluationScore.toFixed(3)}</dd>
        <dt>推荐说明</dt><dd>{candidate.recommendationReason}</dd>
        <dt>工程状态</dt><dd>{candidate.engineeringStatus}</dd>
        <dt>约束检查</dt><dd>约束检查：长边：{statusText(candidate.constraintResults.longSide)}；短边：{statusText(candidate.constraintResults.shortSide)}；高度：{statusText(candidate.constraintResults.height)}；层数：{statusText(candidate.constraintResults.layers)}；统一朝向：{statusText(candidate.constraintResults.sameOrientation)}；数量：{statusText(candidate.constraintResults.quantity)}；最长边水平摆放：{statusText(candidate.constraintResults.longestEdgeHorizontal)}；{candidate.needsInterlayerSupport ? '需要隔层支撑' : '未发现缺少下层支撑'}</dd>
        <dt>搜索状态</dt><dd>搜索状态：{result.searchComplete ? '完整搜索' : '已搜索范围内'}；已搜索 {result.searchedCandidates} 个候选；可行 {result.feasibleCandidates} 个{result.searchLimitReason ? `；${result.searchLimitReason}` : ''}</dd>
      </dl>
    </section>

    <section>
      <h2>纸箱坐标系六方向预留</h2>
      <p>前/后/左/右/上/下预留：{millimeters(gaps.front)} / {millimeters(gaps.back)} / {millimeters(gaps.left)} / {millimeters(gaps.right)} / {millimeters(gaps.top)} / {millimeters(gaps.bottom)}</p>
    </section>

    <section>
      <h2>实际产品坐标</h2>
      <ol>{candidate.placements.map((placement) => <li key={placement.productIndex}>产品 {placement.productIndex}：X={placement.positionX} mm，Y={placement.positionY} mm，Z={placement.positionZ} mm；尺寸 {placement.sizeX} × {placement.sizeY} × {placement.sizeZ} mm；第 {placement.layerIndex + 1} 层</li>)}</ol>
    </section>

    <section>
      <h2>正交包装图</h2>
      <OrthographicViews candidate={candidate} />
    </section>

    <section>
      <h2>检查与工程待验证</h2>
      <ul>
        <li>产品以外包络长方体计算；需进行真实壳体干涉、接触和内衬验证。</li>
        <li>当前尺寸为无盖纸箱箱身初步设计结果；箱盖、完整包装外尺寸及实际包装强度均需人工确认。</li>
        <li>需完成纸箱强度、搬运、运输冲击与材料验证后方可投产。</li>
        {candidate.warnings.map((warning) => <li key={warning}>{warning}</li>)}
      </ul>
    </section>
  </article>
}
