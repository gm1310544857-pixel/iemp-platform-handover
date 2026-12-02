import { useState, type ChangeEvent, type FormEvent } from 'react'
import { ParameterForm, ParameterGroup } from '../../../components/ParameterForm'
import { ClearanceFields, ClearanceSection } from '../../../components/ClearanceSection'
import { LoadingRequirements } from '../../../components/LoadingRequirements'
import { assemblyClearanceLabels } from '../domain/config'
import type { AssemblyCartonConfig, AssemblyGaps, AssemblyProductInput } from '../domain/types'

type Props = {
  product: AssemblyProductInput
  config: AssemblyCartonConfig
  errors: string[]
  onProductChange: (product: AssemblyProductInput) => void
  onGapsChange: (gaps: AssemblyGaps) => void
  onStructureChange: (patch: Partial<AssemblyCartonConfig['cartonStructure']>) => void
  onGenerate: () => void
}

const numericValue = (event: ChangeEvent<HTMLInputElement>) => event.target.value === '' ? Number.NaN : Number(event.target.value)
const shown = (value: number | undefined) => value === undefined || !Number.isFinite(value) || value === 0 ? '' : value

function UnitInput({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return <label>{label}<span className="input-with-unit"><input aria-label={label} type="number" min="0" step="any" value={shown(value)} onChange={(event) => onChange(numericValue(event))} /><small>mm</small></span></label>
}

export function AssemblyForm({ product, config, errors, onProductChange, onGapsChange, onStructureChange, onGenerate }: Props) {
  const [showStructure, setShowStructure] = useState(false)
  const updateProduct = (key: keyof AssemblyProductInput, value: number | undefined) => onProductChange({ ...product, [key]: value })
  const updateGap = (key: keyof AssemblyGaps, value: number) => onGapsChange({ ...config.gaps, [key]: value })
  const totals = { length: config.gaps.frontGap + config.gaps.rearGap, width: config.gaps.leftGap + config.gaps.rightGap, height: config.gaps.bottomGap + config.gaps.topGap }
  const zeroGapLabels = (Object.keys(assemblyClearanceLabels) as (keyof AssemblyGaps)[])
    .filter(key => config.gaps[key] === 0)
    .map(key => assemblyClearanceLabels[key].replace('预留距离', ''))
  const submit = (event: FormEvent) => { event.preventDefault(); onGenerate() }

  return <ParameterForm className="assembly-form" onSubmit={submit} submitLabel="生成总成纸箱方案">
    <div className="form-title-row"><h2>总成纸箱设计</h2><span>输入参数</span></div>
    <ParameterGroup kind="basic" description="总成尺寸与固定装箱规则"><section className="form-section">
      <div className="section-heading"><span>1</span><h2>油箱基本信息</h2></div>
      <div className="form-grid">
        <UnitInput label="产品长度" value={product.length} onChange={(value) => updateProduct('length', value)} />
        <UnitInput label="产品宽度" value={product.width} onChange={(value) => updateProduct('width', value)} />
        <UnitInput label="产品高度" value={product.height} onChange={(value) => updateProduct('height', value)} />
        <label>产品重量（kg，可选）<span className="input-with-unit"><input aria-label="产品重量" type="number" min="0" step="any" value={product.weight ?? ''} onChange={(event) => updateProduct('weight', event.target.value === '' ? undefined : numericValue(event))} /><small>kg</small></span></label>
      </div>
      <button className="mia-button" type="button" onClick={() => onProductChange({ length: 1248, width: 549, height: 309, weight: 13.8 })}>载入 MIA 总成参考尺寸</button>
    </section>

    <LoadingRequirements mode="fixed">
      <div className="fixed-rule-card"><strong>每箱 1 件燃油箱总成</strong><p>保持输入的长、宽、高方向；本阶段不进行旋转、多件排列或叠放优化。</p></div>
    </LoadingRequirements></ParameterGroup>

    <ClearanceSection guide="assembly">
      <ClearanceFields labels={assemblyClearanceLabels} valueFor={key => config.gaps[key]}
        onChange={(key, value) => updateGap(key, value ?? Number.NaN)} />
      <div className="gap-total-grid"><span>长度总预留：<strong>{totals.length} mm</strong></span><span>宽度总预留：<strong>{totals.width} mm</strong></span><span>高度总预留：<strong>{totals.height} mm</strong></span></div>
      {zeroGapLabels.length > 0 && <p className="reference-note">{zeroGapLabels.join('、')}方向没有预留空间，实际包装适用性需确认。</p>}
    </ClearanceSection>

    <ParameterGroup kind="structure" description="纸板层数与厚度"><section className="form-section advanced-settings">
      <button className="advanced-toggle" type="button" aria-label={showStructure ? '收起纸箱结构参数' : '展开纸箱结构参数'} aria-expanded={showStructure} onClick={() => setShowStructure((value) => !value)}><span>⚙</span><strong>纸箱结构参数（高级设置）</strong><small>纸板层数与有效纸板厚度</small></button>
      {showStructure && <div className="advanced-panel"><p className="field-hint">参考外尺寸按每个方向两侧各一层纸板计算。实际成型尺寸待样箱确认。</p><div className="form-grid compact-grid">
        <label>纸板层数<input aria-label="纸板层数" type="number" min="1" step="1" value={shown(config.cartonStructure.boardLayerCount)} onChange={(event) => onStructureChange({ boardLayerCount: numericValue(event) })} /></label>
        <UnitInput label="有效纸板厚度" value={config.cartonStructure.boardThickness} onChange={(value) => onStructureChange({ boardThickness: value })} />
      </div></div>}
    </section></ParameterGroup>
    <ParameterGroup kind="constraints" description="工程边界说明"><p className="field-hint parameter-group-note">当前模块按产品尺寸与间隙设计单件纸箱。</p></ParameterGroup>

    {errors.length > 0 && <div className="form-errors" role="alert"><strong>请先修正以下输入：</strong><ul>{errors.map((error) => <li key={error}>{error}</li>)}</ul></div>}
    <p className="constraint-summary">单位统一：mm、kg · 纸箱尺寸随产品及间隙更新</p>
  </ParameterForm>
}
