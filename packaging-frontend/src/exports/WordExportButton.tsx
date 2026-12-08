import { useState } from 'react'
import { useLanguage } from '../i18n/LanguageProvider'
import type { ReportRecord, WordReport } from './wordReportData'

export function WordExportButton({ report, getRecord }: {
  report: WordReport
  getRecord?: () => ReportRecord | undefined
}) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const { language } = useLanguage()
  const english = language === 'en'

  async function exportReport() {
    setBusy(true)
    setFailed(false)
    try {
      const record = getRecord?.()
      const { downloadWordReport } = await import('./downloadWordReport')
      await downloadWordReport(report, record, language)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return <span className="word-export-control">
    <button className="word-export-button" type="button" disabled={busy} aria-busy={busy || undefined}
      title={english ? 'Download Word report (.docx)' : undefined} onClick={() => void exportReport()}>
      <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M10 3v9m-3-3 3 3 3-3M4 13v3h12v-3" />
      </svg>
      {busy ? (english ? 'Preparing Word…' : '正在生成 Word…') : (english ? 'Export Word' : '导出 Word')}
    </button>
    {failed && <span className="word-export-error" role="alert">
      {english ? 'Word export failed. Try again.' : 'Word 导出失败，请重试。'}
    </span>}
  </span>
}
