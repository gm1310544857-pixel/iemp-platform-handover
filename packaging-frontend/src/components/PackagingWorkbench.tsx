import { useState, type ReactNode } from 'react'
import { PackagingHeader, packagingLabels, platformLayout } from './PackagingHeader'
import { KeyResultSummary } from './KeyResultSummary'
import { ResultTabs } from './ResultTabs'
import { PlanToolbar, type PlanControls } from '../plans/PlanToolbar'
import type { PackagingModule, PlanSnapshot } from '../plans/planApi'
import { PalletDesign } from '../modules/pallet/PalletDesign'
import { defaultPalletSettings, type PalletDimensions, type PalletSettings } from '../modules/pallet/calculatePallet'
import { formatDimensions } from './formatDimensions'
import { useLanguage } from '../i18n/LanguageProvider'
import { defaultTankPhotoColor, readTankPhoto, TankPhotoContext, tankPhotoColorPresets, useTankPhotoMap, type TankPhoto } from '../modules/presentation/TankPhotoContext'
import { TankPhotoEditor } from '../modules/presentation/TankPhotoEditor'
import type { TankPreviewDimensions } from '../modules/presentation/StandaloneTankPreview'
import { ParameterFormSlotContext } from './ParameterForm'
import { formatPlanName } from './formatPlanName'
import { WordExportButton } from '../exports/WordExportButton'
import type { WordReport, WordReportDetails } from '../exports/wordReportData'

type Navigation = Partial<Record<PackagingModule, () => void>>

const detailTabs = [
  ['dimensions', '尺寸明细'],
  ['layout', '装载排布'],
  ['constraints', '约束校验'],
  ['candidates', '候选方案'],
] as const

type Details = Record<typeof detailTabs[number][0], ReactNode>

type Overview = {
  title: string
  subtitle?: ReactNode
  testId?: string
  plan: { id: string; index: number }
  outer: PalletDimensions
  outerNote?: string
  inner: string
  innerNote?: string
  quantity: number
  layerQuantities: readonly number[]
}

function formatLayerLoad(quantities: readonly number[]) {
  const groups: { quantity: number; layers: number }[] = []
  for (const quantity of quantities) {
    const last = groups[groups.length - 1]
    if (last?.quantity === quantity) last.layers += 1
    else groups.push({ quantity, layers: 1 })
  }
  return groups.map(({ quantity, layers }) =>
    layers === 1 && groups.length > 1 ? String(quantity) : `${quantity}*${layers}`,
  ).join('+')
}

type Props<S extends PlanSnapshot> = {
  module: PackagingModule
  navigation: Navigation
  productDimensions?: TankPreviewDimensions
  parameters: ReactNode
  plans: PlanControls<S>
  result?: {
    overview?: Overview
    preview?: ReactNode
    details: Details
    feedback?: ReactNode
    actions?: ReactNode
    printReport?: ReactNode
    engineeringNotes?: readonly string[]
    wordDetails?: WordReportDetails
    stale?: boolean
  }
}

export function WorkbenchMessage({ title, children }: { title: string; children: ReactNode }) {
  return <section className="tab-empty-state"><h3>{title}</h3><p>{children}</p></section>
}

export function WorkbenchError({ children, announce = false }: { children: ReactNode; announce?: boolean }) {
  return <section className="workbench-error" role={announce ? 'alert' : undefined}>
    <h2>暂无法生成方案</h2>
    {children}
  </section>
}

export function PackagingWorkbench<S extends PlanSnapshot>({ module, navigation, productDimensions, parameters, plans, result }: Props<S>) {
  const [selectedResultTab, setSelectedResultTab] = useState<string>()
  const [palletSettings, setPalletSettings] = useState<PalletSettings>()
  const [tankPhoto, setTankPhoto] = useState<TankPhoto>()
  const [editingPhoto, setEditingPhoto] = useState(false)
  const photoMap = useTankPhotoMap(tankPhoto)
  const { language } = useLanguage()
  const local = (zh: string, en: string) => language === 'en' ? en : zh
  const overview = result?.overview
  const engineeringNotes = [...new Set(result?.engineeringNotes)]
  const effectivePalletSettings = palletSettings ?? defaultPalletSettings
  const wordReport: WordReport | undefined = overview && result?.wordDetails && {
    ...result.wordDetails,
    module,
    title: packagingLabels[module],
    candidate: { id: overview.plan.id, name: formatPlanName(overview.plan.index) },
    inner: overview.inner,
    innerNote: result.wordDetails.innerNote ?? overview.innerNote,
    outer: overview.outer,
    outerNote: result.wordDetails.outerNote ?? overview.outerNote,
    quantity: overview.quantity,
    layerQuantities: overview.layerQuantities,
    stale: result.stale,
    engineeringNotes,
    palletSettings: effectivePalletSettings,
  }
  const activeResultTab = selectedResultTab ?? (overview ? 'candidates' : 'dimensions')
  const photoModeSummary = !tankPhoto
    ? local('默认模型', 'Default model')
    : tankPhoto.views
      ? local('三视图建模', 'Three-view 3D')
      : local('俯视图拉伸', 'Top-view solid')
  const activeColorPreset = tankPhoto
    ? tankPhotoColorPresets.find(item => item.id === (tankPhoto.color ?? defaultTankPhotoColor))
    : undefined
  const tankModelControl = <details className="parameter-group tank-model-group" open={Boolean(tankPhoto) || undefined}>
    <summary>{local('油箱外观模型', 'Fuel tank model')}<span>{photoModeSummary}</span></summary>
    <div className="tank-model-panel">
      <p className="field-hint">
        {local('不传图使用默认初始模型；仅传俯视图按吹塑曲面拉伸；补齐三视图自动三维重建。', 'Default model when empty; top view builds a blow-molded solid; 3 views rebuild full 3D.')}
      </p>
      {tankPhoto && <div className="tank-model-summary" role="status">
        <img className="tank-model-thumb tank-photo-checker" src={tankPhoto.src} alt={local('已选油箱视图', 'Selected tank view')} />
        <div className="tank-model-meta">
          <strong>{tankPhoto.views ? local('方案二 · 三视图建模', 'Mode 2 · Three-view 3D') : local('方案一 · 俯视图拉伸', 'Mode 1 · Top-view solid')}</strong>
          {activeColorPreset && <small>
            <i className={activeColorPreset.hex ? 'tank-photo-swatch' : 'tank-photo-swatch tank-photo-swatch--original'}
              style={activeColorPreset.hex ? { backgroundColor: activeColorPreset.hex } : undefined} />
            {local(`壳体颜色：${activeColorPreset.zh}`, `Color: ${activeColorPreset.en}`)}
          </small>}
        </div>
      </div>}
      <div className="tank-model-buttons">
        <button type="button" className="tank-model-trigger" aria-haspopup="dialog" onClick={() => setEditingPhoto(true)}>
          {tankPhoto ? local('编辑外观模型', 'Edit tank model') : local('配置油箱外观图', 'Configure tank views')}
        </button>
        {tankPhoto && <button type="button" className="tank-model-reset" onClick={() => setTankPhoto(undefined)}>
          {local('恢复默认', 'Reset default')}
        </button>}
      </div>
    </div>
  </details>
  const preview = result?.preview && <section className="workbench-visual" aria-label="三维预览">
    <div className="workbench-section-heading"><h2>三维预览</h2></div>
    {result.preview}
  </section>
  const details = result && <ResultTabs activeTabId={activeResultTab} onTabChange={setSelectedResultTab}
    tabs={[...detailTabs.map(([id, label]) => ({
      id, label,
      content: <>
        {result.details[id]}
        {id === 'constraints' && engineeringNotes.length > 0 && <section className="result-notices" aria-label="工程提示">
          <h3>工程提示</h3>
          <ul>{engineeringNotes.map(note => <li key={note}>{note}</li>)}</ul>
        </section>}
      </>,
    })), ...(overview ? [{
      id: 'pallet', label: '托盘设计',
      content: <PalletDesign load={overview.outer} loadNote={overview.outerNote}
        productsPerPackage={overview.quantity} rack={module === 'rack'}
        settings={effectivePalletSettings} onChange={setPalletSettings} />,
    }] : [])]}
    actions={result.actions}
  />
  const workspace = <div className="workspace">
      <aside className="input-panel" aria-label="参数设置" onSubmitCapture={() => setSelectedResultTab(undefined)}>
        <ParameterFormSlotContext.Provider value={tankModelControl}>{parameters}</ParameterFormSlotContext.Provider>
      </aside>
      <section className="result-panel" aria-label="方案工作台">
        {platformLayout && <PlanToolbar<S & { palletSettings?: PalletSettings; tankPhoto?: TankPhoto }> module={module} {...plans}
          wordReport={wordReport}
          snapshot={{ ...plans.snapshot, palletSettings, tankPhoto }}
          onLoad={snapshot => {
            setSelectedResultTab(undefined)
            setPalletSettings(snapshot.palletSettings)
            setTankPhoto(readTankPhoto(snapshot.tankPhoto))
            setEditingPhoto(false)
            plans.onLoad(snapshot)
          }} />}
        {!result && <section className="workbench-empty">
          <p className="eyebrow">方案工作台</p><h2>准备生成方案</h2>
          <p>填写基础信息，按需调整间隙、包装结构与高级约束，再点击「生成方案」。</p>
          <ol><li>确认产品尺寸和装载要求</li><li>查看外尺寸、内尺寸和校验状态</li><li>在结果标签中核对排布和候选方案</li></ol>
        </section>}
        {overview && <KeyResultSummary title={overview.title} subtitle={overview.subtitle ?? '方案概览'} testId={overview.testId} plan={overview.plan}
          action={!platformLayout && wordReport && <WordExportButton report={wordReport} />} facts={[
          { label: '装箱数量', value: `${overview.quantity} 件`, note: formatLayerLoad(overview.layerQuantities) },
          { label: '外尺寸', value: formatDimensions(overview.outer), note: overview.outerNote ?? '长边 × 短边 × 高（mm）' },
          { label: '内尺寸', value: overview.inner, note: overview.innerNote ?? '长边 × 短边 × 高（mm）' },
        ]} />}
        {result?.stale && <p className="workbench-status" role="status">输入参数已修改；图示仍对应上一次计算结果。</p>}
        {result?.feedback}
        {preview ? <div className="result-workarea">
          {preview}
          {details}
        </div> : details}
        {result?.printReport}
        {editingPhoto && <TankPhotoEditor
          initial={tankPhoto}
          scene={result?.preview}
          variant={module === 'shell' ? 'shell' : 'assembly'}
          dimensions={productDimensions}
          onClose={() => setEditingPhoto(false)}
          onApply={photo => {
            setTankPhoto(photo)
            setEditingPhoto(false)
          }}
        />}
      </section>
  </div>
  return <TankPhotoContext.Provider value={photoMap}>
    {platformLayout ? workspace : <main className={`shell-page ${module}-page`}>
      <PackagingHeader active={module} navigation={navigation} />
      {workspace}
    </main>}
  </TankPhotoContext.Provider>
}
