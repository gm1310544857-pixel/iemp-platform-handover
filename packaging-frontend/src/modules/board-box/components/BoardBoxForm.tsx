import type { ChangeEvent, FormEvent } from 'react'
import { ParameterForm, ParameterGroup } from '../../../components/ParameterForm'
import { ClearanceFields, ClearanceSection } from '../../../components/ClearanceSection'
import { LoadingRequirements } from '../../../components/LoadingRequirements'
import { defaultBoardBoxRequest, ko11DemoRequest } from '../domain/config'
import type { BoardBoxDemoRuleAssumption, BoardBoxRequest, BoardBoxRules } from '../domain/types'

type Props = { request: BoardBoxRequest; errors: string[]; demoLoaded: boolean; onChange: (request: BoardBoxRequest) => void; onLoadDemo: () => void; onGenerate: () => void }
const numeric = (event: ChangeEvent<HTMLInputElement>) => event.target.value === '' ? undefined : Number(event.target.value)
const shown = (value: number | undefined) => value ?? ''
const boardBoxClearanceLabels = {
  wallInstallMarginLength: '长度方向箱壁安装余量',
  wallInstallMarginWidth: '宽度方向箱壁安装余量',
  topClearance: '顶部净空',
  verticalInstallationGap: '竖向隔板安装间隙',
} as const
const directionalStructureLabels = {
  fixingLengthStart: '前侧固定件厚度',
  fixingLengthEnd: '后侧固定件厚度',
  fixingWidthStart: '左侧固定件厚度',
  fixingWidthEnd: '右侧固定件厚度',
  topCushion: '上方缓冲厚度',
  palletBaseHeight: '下方底座高度',
} as const
const detailedHeightLabels = {
  horizontalBoardThickness: '水平层板厚度',
  interlayerSupportHeight: '层间支撑结构高度',
  lidStructureHeight: '顶盖结构增量',
} as const

export function BoardBoxForm({ request, errors, demoLoaded, onChange, onLoadDemo, onGenerate }: Props) {
  const rules = request.rules as BoardBoxRules
  const update = (next: Partial<BoardBoxRequest>) => onChange({ ...request, ...next } as BoardBoxRequest)
  const productUpdate = (key: 'length' | 'width' | 'height' | 'weightKg', value: number | undefined) => onChange({ ...request, product: { ...request.product, dimensions: key === 'weightKg' ? request.product.dimensions : { ...request.product.dimensions, [key]: value ?? 0 }, weightKg: key === 'weightKg' ? value : request.product.weightKg } })
  const ruleUpdate = <Key extends keyof BoardBoxRules>(key: Key, value: BoardBoxRules[Key]) => onChange({ ...request, rules: { ...rules, [key]: value } })
  const submit = (event: FormEvent) => { event.preventDefault(); onGenerate() }

  return <ParameterForm className="board-box-form" onSubmit={submit} submitLabel="生成围板箱方案">
    <div className="form-title-row"><h2>围板箱包装设计</h2><span>参数与工程边界</span></div>
    <ParameterGroup kind="basic" description="产品、数量与外高模式"><section className="form-section"><div className="section-heading"><span>1</span><h2>油箱基本信息</h2></div><div className="form-grid">
      <label>产品长度（mm）<input aria-label="产品长度" type="number" min="0" step="any" value={shown(request.product.dimensions.length)} onChange={(event) => productUpdate('length', numeric(event))} /></label>
      <label>产品宽度（mm）<input aria-label="产品宽度" type="number" min="0" step="any" value={shown(request.product.dimensions.width)} onChange={(event) => productUpdate('width', numeric(event))} /></label>
      <label>产品高度（mm）<input aria-label="产品高度" type="number" min="0" step="any" value={shown(request.product.dimensions.height)} onChange={(event) => productUpdate('height', numeric(event))} /></label>
      <label>产品重量（kg，可选）<input aria-label="产品重量（kg，可选）" type="number" min="0" step="any" value={request.product.weightKg ?? ''} onChange={(event) => productUpdate('weightKg', numeric(event))} /></label>
    </div><button className="mia-button" type="button" onClick={onLoadDemo}>载入 KO11 演示参数</button>{demoLoaded && <p className="reference-note">KO11 尺寸及规则仅用于演示，不是实测生产参数；生成结果必须保持工程待验证状态。</p>}</section>
    <LoadingRequirements mode={request.selectionMode === 'specified-standard' ? 'specified' : 'automatic'}
      onModeChange={mode => update(mode === 'specified'
        ? { selectionMode: 'specified-standard', specifiedQuantity: request.specifiedQuantity ?? 1 }
        : { selectionMode: 'automatic', specifiedQuantity: undefined })}>
      {request.selectionMode === 'specified-standard' && <label>实际产品数量<input aria-label="实际产品数量" type="number" min="1" step="1" value={request.specifiedQuantity ?? ''} onChange={(event) => update({ specifiedQuantity: numeric(event) })} /></label>}<div className="mode-switch board-box-height-mode">
      <label><input aria-label="自动外高" type="radio" name="board-box-height" checked={request.heightMode === 'automatic'} onChange={() => update({ heightMode: 'automatic', manualOuterHeight: undefined })} />自动外高</label>
      <label><input aria-label="手动外高" type="radio" name="board-box-height" checked={request.heightMode === 'manual'} onChange={() => update({ heightMode: 'manual', manualOuterHeight: request.manualOuterHeight ?? 400 })} />手动外高</label>
    </div>{request.heightMode === 'manual' && <label>外部高度（mm）<input aria-label="外部高度（mm）" type="number" min="0" step="any" value={request.manualOuterHeight ?? ''} onChange={(event) => update({ manualOuterHeight: numeric(event) })} /></label>}</LoadingRequirements></ParameterGroup>
    <ClearanceSection guide="board-box" description="长、宽方向的箱壁安装余量均按单侧填写，计算时计入两侧。">
      <ClearanceFields labels={boardBoxClearanceLabels} valueFor={key => rules[key]}
        onChange={(key, value) => ruleUpdate(key, value ?? 0)} />
    </ClearanceSection>
    <ParameterGroup kind="structure">
      <section className="form-section">
        <h3>六方向结构</h3>
        <p className="field-hint">前后沿油箱长轴，左右沿油箱宽轴。固定件随油箱一起旋转。</p>
        <ClearanceFields labels={directionalStructureLabels} valueFor={key => rules[key]}
          onChange={(key, value) => ruleUpdate(key, value ?? 0)} />
      </section>
      <details className="parameter-group board-box-structure-details">
        <summary>结构细节<span>层板、支撑、顶盖与隔板</span></summary>
        <section className="form-section">
          <ClearanceFields labels={detailedHeightLabels} valueFor={key => rules[key]}
            onChange={(key, value) => ruleUpdate(key, value ?? 0)} />
        </section>
        <section className="form-section">
          <h3>物理隔板</h3>
          <label className="checkbox-label"><input aria-label="启用竖向隔板" type="checkbox" checked={rules.verticalPartitionsEnabled} onChange={(event) => ruleUpdate('verticalPartitionsEnabled', event.target.checked)} />启用竖向隔板</label>
          <div className="form-grid compact-grid">
            <label>竖向隔板厚度<input aria-label="竖向隔板厚度" type="number" min="0" step="any" value={shown(rules.verticalBoardThickness)} onChange={(event) => ruleUpdate('verticalBoardThickness', numeric(event) ?? 0)} /></label>
            <label>竖向隔板附加高度<input aria-label="竖向隔板附加高度" type="number" min="0" step="any" value={shown(rules.verticalExtraHeight)} onChange={(event) => ruleUpdate('verticalExtraHeight', numeric(event) ?? 0)} /></label>
            <label>竖向隔板材料（可选）<input aria-label="竖向隔板材料（可选）" type="text" value={rules.verticalBoardMaterial ?? ''} onChange={(event) => ruleUpdate('verticalBoardMaterial', event.target.value || undefined)} /></label>
            <label>水平层板材料（可选）<input aria-label="水平层板材料（可选）" type="text" value={rules.horizontalBoardMaterial ?? ''} onChange={(event) => ruleUpdate('horizontalBoardMaterial', event.target.value || undefined)} /></label>
          </div>
        </section>
      </details>
    </ParameterGroup>
    <ParameterGroup kind="constraints">
      <section className="form-section">
        <h3>候选筛选</h3>
        <label>层数搜索上限<input aria-label="层数搜索上限" type="number" min="1" max="3" step="1" value={rules.searchLayerLimit ?? ''} onChange={(event) => ruleUpdate('searchLayerLimit', numeric(event) ?? 1)} /></label>
        <label className="checkbox-label"><input aria-label="仅使用已实测内净尺寸" type="checkbox" checked={request.advanced?.allowEstimatedInnerFootprints === false} onChange={(event) => update({ advanced: { ...request.advanced, allowEstimatedInnerFootprints: !event.target.checked } })} />仅使用已实测内净尺寸</label>
        <div className="mode-switch">
          <label><input aria-label="层间承载已确认" type="checkbox" checked={rules.interlayerBearingApproved} onChange={(event) => ruleUpdate('interlayerBearingApproved', event.target.checked)} />层间承载已确认</label>
          <label><input aria-label="顶盖固定已确认" type="checkbox" checked={rules.lidFixationApproved} onChange={(event) => ruleUpdate('lidFixationApproved', event.target.checked)} />顶盖固定已确认</label>
          <label><input aria-label="特殊部件防护已确认" type="checkbox" checked={rules.specialPartProtectionApproved} onChange={(event) => ruleUpdate('specialPartProtectionApproved', event.target.checked)} />特殊部件防护已确认</label>
        </div>
      </section>
    </ParameterGroup>
    {errors.length > 0 && <div className="form-errors" role="alert"><strong>无法生成方案：</strong><ul>{errors.map((error, index) => <li key={`${error}-${index}`}>{error}</li>)}</ul></div>}<p className="constraint-summary">单位统一：mm、kg · 结果为几何预选，载荷、防护、顶盖固定和特殊部件均需工程确认。</p>
  </ParameterForm>
}

export const createDefaultBoardBoxRequest = (): BoardBoxRequest => ({ ...defaultBoardBoxRequest, product: { ...defaultBoardBoxRequest.product, dimensions: { ...defaultBoardBoxRequest.product.dimensions } }, rules: { ...defaultBoardBoxRequest.rules } })

const demoRuleValue = <T,>(rule: BoardBoxDemoRuleAssumption<T>) => rule.value

export const createKo11DemoRequest = (): BoardBoxRequest => {
  const demoRules = ko11DemoRequest.rules
  return {
    selectionMode: 'automatic',
    heightMode: 'automatic',
    product: { ...ko11DemoRequest.product, dimensions: { ...ko11DemoRequest.product.dimensions } },
    rules: {
      fixingLengthStart: demoRuleValue(demoRules.fixingLengthStart),
      fixingLengthEnd: demoRuleValue(demoRules.fixingLengthEnd),
      fixingWidthStart: demoRuleValue(demoRules.fixingWidthStart),
      fixingWidthEnd: demoRuleValue(demoRules.fixingWidthEnd),
      wallInstallMarginLength: demoRuleValue(demoRules.wallInstallMarginLength),
      wallInstallMarginWidth: demoRuleValue(demoRules.wallInstallMarginWidth),
      verticalPartitionsEnabled: demoRuleValue(demoRules.verticalPartitionsEnabled),
      verticalBoardThickness: demoRuleValue(demoRules.verticalBoardThickness),
      verticalInstallationGap: demoRuleValue(demoRules.verticalInstallationGap),
      verticalExtraHeight: demoRuleValue(demoRules.verticalExtraHeight),
      verticalBoardMaterial: demoRules.verticalBoardMaterial ? demoRuleValue(demoRules.verticalBoardMaterial) : undefined,
      palletBaseHeight: demoRuleValue(demoRules.palletBaseHeight),
      horizontalBoardThickness: demoRuleValue(demoRules.horizontalBoardThickness),
      horizontalBoardMaterial: demoRules.horizontalBoardMaterial ? demoRuleValue(demoRules.horizontalBoardMaterial) : undefined,
      interlayerSupportHeight: demoRuleValue(demoRules.interlayerSupportHeight),
      topCushion: demoRuleValue(demoRules.topCushion),
      topClearance: demoRuleValue(demoRules.topClearance),
      lidStructureHeight: demoRuleValue(demoRules.lidStructureHeight),
      interlayerBearingApproved: demoRuleValue(demoRules.interlayerBearingApproved),
      lidFixationApproved: demoRuleValue(demoRules.lidFixationApproved),
      specialPartProtectionApproved: demoRuleValue(demoRules.specialPartProtectionApproved),
      searchLayerLimit: demoRules.searchLayerLimit ? demoRuleValue(demoRules.searchLayerLimit) : undefined,
    },
  }
}
