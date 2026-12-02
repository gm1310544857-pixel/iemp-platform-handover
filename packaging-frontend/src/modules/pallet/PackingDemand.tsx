import { useLanguage } from '../../i18n/LanguageProvider'
import { calculatePackingDemand } from './calculatePallet'

type Props = {
  productsPerPackage: number
  packagesPerPallet?: number
  rack: boolean
  totalProducts?: number
  onChange: (value?: number) => void
}

export function PackingDemand({ productsPerPackage, packagesPerPallet, rack, totalProducts, onChange }: Props) {
  const { language } = useLanguage()
  const english = language === 'en'
  const title = english ? 'Batch packaging quantities' : '批量包装用量'
  const unit = rack ? '架' : '箱'
  const { validTotal, packages, pallets } = calculatePackingDemand(productsPerPackage, packagesPerPallet, totalProducts)

  return <section className="pallet-demand" aria-label={title}>
    <h3>{title}</h3>
    <label>{english ? 'Total products (units)' : '产品总数量（件）'}
      <input type="number" min="0" step="1" max={Number.MAX_SAFE_INTEGER}
        value={totalProducts ?? ''} aria-invalid={totalProducts !== undefined && !validTotal}
        onChange={event => {
          const value = event.currentTarget.valueAsNumber
          onChange(Number.isFinite(value) ? value : undefined)
        }} />
    </label>
    {totalProducts !== undefined && !validTotal && <p className="pallet-feedback" role="status">
      {english ? 'Enter a non-negative whole number.' : '请输入大于或等于 0 的整数。'}
    </p>}
    <dl className="pallet-totals" aria-live="polite">
      <div>
        <dt>{english ? rack ? 'Racks required' : 'Boxes required' : `所需${unit}数`}</dt>
        <dd>{packages === undefined ? '—' : english ? packages : `${packages} ${unit}`}</dd>
        <small>{english ? `${productsPerPackage} units per ${rack ? 'rack' : 'box'}` : `每${unit} ${productsPerPackage} 件`}</small>
      </div>
      <div>
        <dt>{english ? 'Pallets required' : '所需托盘数'}</dt>
        <dd>{pallets === undefined ? '—' : english ? pallets : `${pallets} 托`}</dd>
        <small>{packagesPerPallet === undefined
          ? (english ? 'No feasible pallet arrangement' : '当前托盘排布不可用')
          : (english ? `${packagesPerPallet} ${rack ? 'racks' : 'boxes'} per pallet` : `每托盘 ${packagesPerPallet} ${unit}`)}</small>
      </div>
    </dl>
  </section>
}
