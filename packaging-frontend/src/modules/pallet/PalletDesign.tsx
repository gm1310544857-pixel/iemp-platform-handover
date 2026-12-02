import { useId } from 'react'
import { formatDimensions } from '../../components/formatDimensions'
import { useLanguage } from '../../i18n/LanguageProvider'
import { calculatePallet, palletBaseHeight, palletLimits, type PalletDimensions, type PalletLayout, type PalletSettings } from './calculatePallet'
import { PalletPerspective } from './PalletPerspective'
import { PackingDemand } from './PackingDemand'
import './pallet.css'

type Props = {
  load: PalletDimensions
  loadNote?: string
  productsPerPackage: number
  rack: boolean
  settings: PalletSettings
  onChange: (settings: PalletSettings) => void
}

const copy = {
  'zh-CN': {
    package: '包装外尺寸', settings: '托盘尺寸上限（mm）', length: '外长上限', width: '外宽上限', height: '总高上限',
    rows: '排数', auto: '自动', layers: '堆叠层数', arrangement: '摆放方式', total: '每托盘包装数', envelope: '托盘总外尺寸',
    perspective: '托盘三维图', rotate: '旋转视角', top: '托盘俯视图', side: '托盘侧视图',
    base: '托盘底座', noLayout: '当前包装的长宽或指定排数超出托盘上限。',
    limits: '外长上限可设为 1800 mm 以内，外宽上限可设为 1200 mm 以内，总高上限须大于 150 mm 且不超过 1900 mm。',
    strict: '计算结果须小于各项上限。总高包含 150 mm 底座。',
    heightError: '当前堆叠层数无法满足总高上限。',
    packageError: '当前方案缺少有效的包装外尺寸。',
    rowsError: '排数须为正整数，留空自动计算。',
    layersError: '堆叠层数须为正整数，留空自动计算。',
    maxLayers: (max: number) => `按总高最多 ${max} 层，留空恢复自动`,
    autoLayers: (count: number) => `自动（${count} 层）`,
    automaticChoice: (choice: string) => `自动（${choice}）`,
    option: (layout: PalletLayout) => `${layout.perRow} 个/排 · ${layout.rows} 排 · ${layout.rotation}°`,
    quantity: (count: number) => `${count} 个`,
  },
  en: {
    package: 'Package dimensions', settings: 'Pallet limits (mm)', length: 'Length limit', width: 'Width limit', height: 'Loaded height limit',
    rows: 'Row count', auto: 'Auto', layers: 'Stacking layers', arrangement: 'Arrangement', total: 'Packages per pallet', envelope: 'Loaded dimensions',
    perspective: '3D pallet view', rotate: 'Rotate view', top: 'Pallet top view', side: 'Pallet side view',
    base: 'Pallet base', noLayout: 'The package footprint or requested row count exceeds the pallet limits.',
    limits: 'Set length at or below 1800 mm, width at or below 1200 mm, and loaded height above 150 mm and at or below 1900 mm.',
    strict: 'Each dimension must be below its limit. Loaded height includes a 150 mm base.',
    heightError: 'The selected layer count exceeds the available height.',
    packageError: 'The selected plan has no valid external dimensions.',
    rowsError: 'Use a positive whole number or leave row count blank for auto.',
    layersError: 'Use a positive whole number or leave stacking layers blank for auto.',
    maxLayers: (max: number) => `Height allows up to ${max} layers. Clear the field for auto.`,
    autoLayers: (count: number) => `Auto (${count} ${count === 1 ? 'layer' : 'layers'})`,
    automaticChoice: (choice: string) => `Auto (${choice})`,
    option: (layout: PalletLayout) => `${layout.perRow} per row · ${layout.rows} ${layout.rows === 1 ? 'row' : 'rows'} · ${layout.rotation}°`,
    quantity: (count: number) => String(count),
  },
}

function PalletView({ layout, title, baseLabel, side = false }: {
  layout: PalletLayout; title: string; baseLabel: string; side?: boolean
}) {
  const tileId = useId()
  const vertical = side ? layout.height : layout.width
  const scale = Math.min(238 / layout.length, 122 / vertical)
  const width = layout.length * scale
  const height = vertical * scale
  const base = side ? palletBaseHeight * scale : 0
  const x = (294 - width) / 2
  const y = 10 + (122 - height) / 2
  const tileWidth = width / layout.perRow
  const tileHeight = side ? (height - base) / layout.layers : height / layout.rows
  const right = x + width
  const bottom = y + height

  return <figure className="pallet-view">
    <figcaption>{title}</figcaption>
    <svg viewBox="0 0 320 165" role="img" aria-label={title}>
      <defs>
        <pattern id={tileId} x={x} y={y} width={tileWidth} height={tileHeight} patternUnits="userSpaceOnUse">
          <rect width={tileWidth} height={tileHeight} fill="#dfedfa" />
          <path d={`M 0 ${tileHeight} V 0 H ${tileWidth}`} stroke="#37658c" strokeWidth="1.4" fill="none" />
        </pattern>
      </defs>
      <rect x={x} y={y} width={width} height={height - base} rx="1" fill={`url(#${tileId})`} stroke="#37658c" />
      {side && <rect x={x} y={bottom - base} width={width} height={base} fill="#e2c18b" stroke="#8d642c" />}
      <g stroke="#66829b" strokeWidth="0.8" fill="none">
        <path d={`M ${x} ${bottom + 5} v 6 M ${x} ${bottom + 8} H ${right} M ${right} ${bottom + 5} v 6`} />
        <path d={`M ${right + 5} ${y} h 6 M ${right + 8} ${y} V ${bottom} M ${right + 5} ${bottom} h 6`} />
      </g>
      <text x={x + width / 2} y={bottom + 23} textAnchor="middle">{layout.length} mm</text>
      <text x={right + 23} y={y + height / 2} textAnchor="middle"
        transform={`rotate(-90 ${right + 23} ${y + height / 2})`}>{vertical} mm</text>
    </svg>
    {side && <div className="pallet-legend"><span aria-hidden="true" />{baseLabel} {palletBaseHeight} mm</div>}
  </figure>
}

export function PalletDesign({ load, loadNote, productsPerPackage, rack, settings, onChange }: Props) {
  const { language } = useLanguage()
  const labels = copy[language]
  const { layouts, maxLayers, issue } = calculatePallet(load, settings)
  const manualLayout = layouts.find(layout => layout.id === settings.layoutId)
  const selected = manualLayout ?? layouts[0]
  const problems = {
    package: labels.packageError, limits: labels.limits, rows: labels.rowsError, layers: labels.layersError,
    height: labels.heightError, footprint: labels.noLayout,
  }

  function numberField(key: 'maxLength' | 'maxWidth' | 'maxHeight' | 'rows' | 'layers', label: string, max?: number, placeholder?: string) {
    const limitField = key === 'maxLength' || key === 'maxWidth' || key === 'maxHeight'
    return <label>{label}
      <input type="number" min={limitField ? 0 : 1} max={max} step={limitField ? 'any' : 1}
        placeholder={placeholder} value={settings[key] ?? ''}
        onChange={event => onChange({ ...settings, [key]: Number.isFinite(event.target.valueAsNumber) ? event.target.valueAsNumber : null })} />
    </label>
  }

  return <section className="pallet-design">
    <PackingDemand productsPerPackage={productsPerPackage} packagesPerPallet={selected?.quantity}
      rack={rack} totalProducts={settings.totalProducts}
      onChange={totalProducts => onChange({ ...settings, totalProducts })} />
    <div className="pallet-source">
      <span>{labels.package}</span><strong>{formatDimensions(load)}</strong>
      {loadNote && <small>{loadNote}</small>}
    </div>
    <fieldset className="pallet-controls">
      <legend>{labels.settings}</legend>
      <div>{numberField('maxLength', labels.length, palletLimits.maxLength)}
        {numberField('maxWidth', labels.width, palletLimits.maxWidth)}
        {numberField('maxHeight', labels.height, palletLimits.maxHeight)}</div>
      <small>{labels.strict}</small>
    </fieldset>
    <div className="pallet-placement-controls">
      {numberField('rows', labels.rows, undefined, labels.auto)}
      {numberField('layers', labels.layers, maxLayers || undefined, maxLayers ? labels.autoLayers(maxLayers) : labels.auto)}
    </div>
    {maxLayers > 0 && settings.layers !== null && <small className="pallet-height-note">{labels.maxLayers(maxLayers)}</small>}
    {issue && <p className="pallet-feedback" role="status">{problems[issue]}</p>}
    {selected && <>
      <label className="pallet-arrangement">{labels.arrangement}
        <select value={manualLayout?.id ?? ''} onChange={event => onChange({ ...settings, layoutId: event.target.value || undefined })}>
          <option value="">{labels.automaticChoice(labels.option(layouts[0]))}</option>
          {layouts.map(layout => <option key={layout.id} value={layout.id}>{labels.option(layout)}</option>)}
        </select>
      </label>
      <dl className="pallet-totals">
        <div><dt>{labels.total}</dt><dd>{labels.quantity(selected.quantity)}</dd></div>
        <div><dt>{labels.envelope}</dt><dd>{selected.length} × {selected.width} × {selected.height} mm</dd></div>
      </dl>
      <PalletPerspective layout={selected} title={labels.perspective} rotate={labels.rotate} baseLabel={labels.base} />
      <div className="pallet-views">
        <PalletView layout={selected} title={labels.top} baseLabel={labels.base} />
        <PalletView layout={selected} title={labels.side} baseLabel={labels.base} side />
      </div>
    </>}
  </section>
}
