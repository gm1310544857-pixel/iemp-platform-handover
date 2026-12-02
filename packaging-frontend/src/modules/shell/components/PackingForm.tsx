import { useState, type ChangeEvent, type FormEvent } from 'react'
import { ParameterForm, ParameterGroup } from '../../../components/ParameterForm'
import type { PackingRequest } from '../domain/types'
import { validatePackingRequest } from '../domain/validation'
import { ClearanceFields, ClearanceSection } from '../../../components/ClearanceSection'
import { LoadingRequirements } from '../../../components/LoadingRequirements'
import { sixDirectionClearanceLabels } from '../../clearanceLabels'

type Props = {
  request: PackingRequest
  onChange: (request: PackingRequest) => void
  onGenerate: () => void
}

const numberValue = (event: ChangeEvent<HTMLInputElement>) => Number(event.target.value)

export function PackingForm({ request, onChange, onGenerate }: Props) {
  const [showAdvancedSettings, setShowAdvancedSettings] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const update = (patch: Partial<PackingRequest>) => onChange({ ...request, ...patch })
  const updateProduct = (key: 'length' | 'width' | 'height' | 'weight', value: number | undefined) =>
    update({ product: { ...request.product, [key]: value } })
  const updateGaps = (key: keyof PackingRequest['gaps'], value: number) =>
    update({ gaps: { ...request.gaps, [key]: value } })
  const updateConstraints = (key: keyof PackingRequest['constraints'], value: number) =>
    update({ constraints: { ...request.constraints, [key]: value } })
  const updateStructure = (patch: Partial<PackingRequest['cartonStructure']>) =>
    update({ cartonStructure: { ...request.cartonStructure, ...patch } })
  const updateWeights = (key: keyof PackingRequest['evaluationWeights'], value: number) =>
    update({ evaluationWeights: { ...request.evaluationWeights, [key]: value } })

  const weightTotal = (request.evaluationWeights.quantity + request.evaluationWeights.utilization + request.evaluationWeights.unitVolume) * 100
  const formErrors = submitted ? validatePackingRequest(request) : []
  const percentage = (value: number) => Number((value * 100).toFixed(3))

  const submit = (event: FormEvent) => {
    event.preventDefault()
    setSubmitted(true)
    onGenerate()
  }

  return <ParameterForm onSubmit={submit} submitLabel="生成包装方案">
    <div className="form-title-row">
      <h2>壳体纸箱设计</h2>
      <span>输入参数</span>
    </div>
    <ParameterGroup kind="basic" description="产品尺寸与装箱数量">
    <section className="form-section">
      <div className="section-heading"><span>1</span><h2>油箱基本信息</h2></div>
      <div className="form-grid">
        <label>产品长度（mm）<input aria-label="产品长度" type="number" min="0" step="any" value={request.product.length || ''} onChange={(event) => updateProduct('length', numberValue(event))} /></label>
        <label>产品宽度（mm）<input aria-label="产品宽度" type="number" min="0" step="any" value={request.product.width || ''} onChange={(event) => updateProduct('width', numberValue(event))} /></label>
        <label>产品高度（mm）<input aria-label="产品高度" type="number" min="0" step="any" value={request.product.height || ''} onChange={(event) => updateProduct('height', numberValue(event))} /></label>
        <label>单件重量（kg，可选）<input aria-label="单件重量" type="number" min="0" step="any" value={request.product.weight ?? ''} onChange={(event) => updateProduct('weight', event.target.value === '' ? undefined : numberValue(event))} /></label>
      </div>
      <button className="mia-button" type="button" onClick={() => update({ product: { id: 'MIA 油箱壳体', length: 1085, width: 548.1, height: 296.8, weight: undefined } })}>载入 MIA 壳体参考尺寸</button>
    </section>

    <LoadingRequirements mode={request.packingMode} onModeChange={packingMode => update({ packingMode })}>
      {request.packingMode === 'specified' && <label className="full-width">我希望每箱装<input aria-label="指定件数" type="number" min="1" step="1" value={request.specifiedQuantity ?? ''} onChange={(event) => update({ specifiedQuantity: numberValue(event) })} />件油箱</label>}
      <p className="section-description">平放壳体仅允许单层装载。</p>
    </LoadingRequirements>
    </ParameterGroup>

    <ClearanceSection guide="shell" description="仅计算纸箱内腔六个方向的预留距离；产品之间按紧密排列处理。">
      <ClearanceFields labels={sixDirectionClearanceLabels} valueFor={key => request.gaps[key]}
        onChange={(key, value) => updateGaps(key, value ?? 0)} />
    </ClearanceSection>

    <ParameterGroup kind="structure" description="纸板层数与厚度"><section className="form-section">
      <div className="section-heading material-heading"><span>4</span><h2>纸箱材料</h2></div>
      <div className="form-grid">
        <label>纸板层数<input aria-label="纸板层数" type="number" min="1" step="1" value={request.cartonStructure.boardLayerCount} onChange={(event) => updateStructure({ boardLayerCount: numberValue(event) })} /></label>
        <label>纸板厚度（mm）<input aria-label="纸板厚度" type="number" min="0" step="any" value={request.cartonStructure.boardThickness} onChange={(event) => updateStructure({ boardThickness: numberValue(event) })} /></label>
      </div>
      <p className="field-hint">箱身尺寸按纸板厚度自动计算，箱盖由人工确认。</p>
    </section></ParameterGroup>

    <ParameterGroup kind="constraints" description="尺寸上限、搜索与评分"><section className="form-section advanced-settings">
      <button className="advanced-toggle" type="button" aria-label={showAdvancedSettings ? '收起高级设置' : '展开高级设置'} aria-expanded={showAdvancedSettings} onClick={() => setShowAdvancedSettings(!showAdvancedSettings)}><span>⚙</span><strong>高级设置</strong><small>尺寸上限、层数限制、箱底厚度、评分规则</small></button>
      {showAdvancedSettings && <div className="advanced-panel">
        <p className="field-hint">仅在需要满足项目限制或调整排序优先级时修改；不会改变产品尺寸和间隙。</p>
        <div className="form-grid compact-grid">
          {([['maxLongSide', '最长边上限'], ['maxShortSide', '短边上限'], ['maxHeight', '外高上限'], ['preferredHeight', '首选外高'], ['maxLayers', '最大层数']] as const).map(([key, label]) =>
            <label key={key}>{label}<input aria-label={label} type="number" min={key === 'maxLayers' ? '1' : '0'} step={key === 'maxLayers' ? '1' : 'any'} value={request.constraints[key]} onChange={(event) => updateConstraints(key, numberValue(event))} /></label>)}
          <label>搜索预算<input aria-label="搜索预算" type="number" min="1" step="1" value={request.searchBudget} onChange={(event) => update({ searchBudget: numberValue(event) })} /></label>
        </div>
        <div className="bottom-thickness-settings">
          <label className="checkbox-label"><input aria-label="箱底有效厚度单独设置" type="checkbox" checked={request.cartonStructure.bottomThicknessMode === 'independent'} onChange={(event) => updateStructure(event.target.checked
            ? { bottomThicknessMode: 'independent', bottomEffectiveThickness: request.cartonStructure.bottomEffectiveThickness ?? request.cartonStructure.boardThickness }
            : { bottomThicknessMode: 'synchronized' })} />箱底有效厚度单独设置</label>
          {request.cartonStructure.bottomThicknessMode === 'independent'
            ? <label>箱底有效厚度（mm）<input aria-label="箱底有效厚度" type="number" min="0" step="any" value={request.cartonStructure.bottomEffectiveThickness ?? ''} onChange={(event) => updateStructure({ bottomEffectiveThickness: numberValue(event) })} /></label>
            : <p className="field-hint">当前箱底有效厚度与纸板厚度同步：{request.cartonStructure.boardThickness} mm。</p>}
        </div>
        <h3>方案评分偏好</h3>
        <p className="field-hint">总计 {weightTotal}%；系统会自动按比例归一化。三个值都为 0 时不能生成方案。</p>
        <div className="form-grid compact-grid">
          {([['quantity', '装箱数量'], ['utilization', '利用率'], ['unitVolume', '单件箱身体积（不含盖）']] as const).map(([key, label]) =>
            <label key={key}>{label}（%）<input aria-label={`${label}权重`} type="number" min="0" step="any" value={percentage(request.evaluationWeights[key])} onChange={(event) => updateWeights(key, numberValue(event) / 100)} /></label>)}
        </div>
      </div>}
    </section></ParameterGroup>
    {formErrors.length > 0 && <div className="form-errors" role="alert"><strong>请先修正以下输入：</strong><ul>{formErrors.map((error) => <li key={error}>{error}</li>)}</ul></div>}
  </ParameterForm>
}
