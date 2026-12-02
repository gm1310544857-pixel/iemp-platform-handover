import { automaticRackLimitsMessage, dimensionLabels, rackClearanceLabels, rackSpacingLabels, limitLabels, structureLabels, type RackRequest } from './rackRequest'
import { ParameterForm, ParameterGroup } from '../../components/ParameterForm'
import { ClearanceFields, ClearanceSection } from '../../components/ClearanceSection'
import { LoadingRequirements } from '../../components/LoadingRequirements'

type Props = {
  request: RackRequest
  demo: boolean
  onChange: (request: RackRequest) => void
  onLoadDemo: () => void
  onGenerate: () => void
}

function NumberField({ label, value, unit = 'mm', integer, onChange }: {
  label: string; value: number | undefined; unit?: string; integer?: boolean; onChange: (value?: number) => void
}) {
  return <label>
    {label}
    <span className="input-with-unit">
      <input aria-label={label} type="number" step={integer ? 1 : 'any'} value={value ?? ''} onChange={event => {
        const input = event.currentTarget
        onChange(input.value === '' ? undefined : input.valueAsNumber)
      }} />
      <small>{unit}</small>
    </span>
  </label>
}

function Measurements<Key extends string, Values extends Partial<Record<Key, number>>>({ labels, values, onChange }: {
  labels: Record<Key, string>
  values: Values
  onChange: (values: Values) => void
}) {
  return <div className="form-grid">
    {(Object.keys(labels) as Key[]).map(key => <NumberField key={key} label={labels[key]} value={values[key]}
      onChange={value => onChange({ ...values, [key]: value })} />)}
  </div>
}

export function RackForm({ request, demo, onChange, onLoadDemo, onGenerate }: Props) {
  const update = (changes: Partial<RackRequest>) => onChange({ ...request, ...changes })
  const updateGap = (key: keyof RackRequest['gaps'], value: number | undefined) =>
    update({ gaps: { ...request.gaps, [key]: value } })
  return <ParameterForm className="rack-form" noValidate submitLabel="生成料架方案" onSubmit={event => { event.preventDefault(); onGenerate() }}>
    <div className="form-title-row"><h2>料架包装设计</h2><span>V1.0</span></div>
    <ParameterGroup kind="basic">
    <section className="form-section rack-form-block">
      <h3>油箱基本信息</h3>
      <div className="form-grid">
        {(Object.keys(dimensionLabels) as (keyof typeof dimensionLabels)[]).map(key => <NumberField key={key}
          label={dimensionLabels[key]} value={request.product[key]} onChange={value => update({ product: { ...request.product, [key]: value } })} />)}
        <NumberField label="单件重量（选填）" unit="kg" value={request.product.weight}
          onChange={weight => update({ product: { ...request.product, weight } })} />
      </div>
      <button className="mia-button" type="button" onClick={onLoadDemo}>载入 X248 参考演示</button>
      {demo && <p className="reference-note">演示包络与结构参数为假设值，项目上限取自 X248 资料。</p>}
    </section>
    <LoadingRequirements mode={request.mode} onModeChange={mode => update({ mode })}>
      {request.mode === 'specified' && <div className="form-grid">
          <NumberField label="指定总数量" unit="件" integer value={request.target} onChange={target => update({ target })} />
          <label>指定层数
            <select value={request.layerCount ?? ''} onChange={event => update({ layerCount: event.target.value ? Number(event.target.value) : undefined })}>
              <option value="">自动选层</option>
              {[2, 3, 4].map(count => <option key={count} value={count}>{count} 层</option>)}
            </select>
          </label>
      </div>}
      {request.mode === 'automatic' && <p className="field-hint">{automaticRackLimitsMessage}</p>}
      <p className="section-description">默认比较原始方向和水平旋转 90°，各层朝向一致，使用 2～4 个非空装载层。</p>
    </LoadingRequirements>
    </ParameterGroup>
    <ClearanceSection guide="rack" description="前后沿料架长度方向，左右沿宽度方向。">
      <ClearanceFields labels={rackClearanceLabels} valueFor={key => request.gaps[key]} onChange={updateGap} />
      <h3 className="clearance-subheading">同层相邻间隙</h3>
      <ClearanceFields labels={rackSpacingLabels} valueFor={key => request.gaps[key]} onChange={updateGap} />
    </ClearanceSection>
    <ParameterGroup kind="structure">
      <section className="form-section">
        <p className="field-hint">空白或 0 mm 按理论尺寸计算，结构尺寸待工程确认。</p>
        <Measurements labels={structureLabels} values={request.structure} onChange={structure => update({ structure })} />
      </section>
    </ParameterGroup>
    <ParameterGroup kind="constraints">
      <section className="form-section">
        <h3>料架外尺寸上限（mm）</h3>
        <p className="field-hint">未填写的尺寸不设上限。</p>
        <Measurements labels={limitLabels} values={request.limits} onChange={limits => update({ limits })} />
      </section>
    </ParameterGroup>
  </ParameterForm>
}
