import { packagingLabels } from '../components/PackagingHeader'
import { useLanguage } from '../i18n/LanguageProvider'
import type { PlanSummary } from './planApi'

export function PlanDate({ value }: { value: string }) {
  const { language } = useLanguage()
  return <time dateTime={value}>{new Date(value).toLocaleString(language, { dateStyle: 'short', timeStyle: 'short' })}</time>
}

export function PlanRecord({ record }: { record: PlanSummary }) {
  return <div className="plan-row-info">
    <strong translate="no">{record.name}</strong>
    <div><span>{packagingLabels[record.module]}</span>{record.code && <span translate="no">{record.code}</span>}
      {record.owner_username && <span translate="no">{record.owner_username}</span>}
      <span>V{record.revision}</span><PlanDate value={record.updated_at} /></div>
  </div>
}
