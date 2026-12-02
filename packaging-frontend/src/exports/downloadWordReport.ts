import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { formatDimensions } from '../components/formatDimensions'
import { checkLabels } from '../components/ResultDetails'
import type { ReportRecord, WordReport } from './wordReportData'
import { calculatePackingDemand, calculatePallet, palletBaseHeight } from '../modules/pallet/calculatePallet'
import { renderWordDiagram } from './wordReportDiagram'
import templateUrl from './packaging-report-template.docx?url'

const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const xmlSpace = 'http://www.w3.org/XML/1998/namespace'
const documentPart = 'word/document.xml'
const diagramPart = 'word/media/packing-layout.png'
const wordType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
type Fields = Record<string, string>

const templateFields = /〔([^〔〕]+)〕/g
const chinaDate = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'long', timeZone: 'Asia/Shanghai' })
const fileDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' })

function fillParagraph(paragraph: Element, fields: Fields) {
  let offset = 0
  const runs = Array.from(paragraph.getElementsByTagNameNS(word, 't'), node => {
    const text = node.textContent ?? ''
    const start = offset
    offset += text.length
    return { node, text, start, end: offset }
  })
  const original = runs.map(run => run.text).join('')
  for (const match of [...original.matchAll(templateFields)].reverse()) {
    const field = match[1]
    if (!Object.prototype.hasOwnProperty.call(fields, field)) throw new Error(`Missing Word report field: ${field}`)
    const value = fields[field].replace(/[\t\r\n]/g, ' ')
      .replace(/[^\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    const start = match.index!
    const end = start + match[0].length
    const firstIndex = runs.findIndex(run => run.end > start)
    const lastIndex = runs.findIndex(run => run.end >= end)
    const first = runs[firstIndex]
    const last = runs[lastIndex]
    const prefix = first.node.textContent!.slice(0, start - first.start)
    const suffix = last.node.textContent!.slice(end - last.start)
    first.node.setAttributeNS(xmlSpace, 'xml:space', 'preserve')
    first.node.textContent = prefix + value + (first === last ? suffix : '')
    if (first !== last) {
      for (const run of runs.slice(firstIndex + 1, lastIndex)) run.node.textContent = ''
      last.node.setAttributeNS(xmlSpace, 'xml:space', 'preserve')
      last.node.textContent = suffix
    }
  }
}

function fillTemplate(document: Document, fields: Fields, repeats: Array<{ tag: 'tr' | 'p'; key: string; values: Fields[] }>) {
  const originalParagraphs = Array.from(document.getElementsByTagNameNS(word, 'p'))
  // A row or paragraph containing a repeat field is the Word template for each entry in that section.
  const sections = repeats.map(({ tag, key, values }) => {
    const template = Array.from(document.getElementsByTagNameNS(word, tag))
      .find(element => Array.from(element.getElementsByTagNameNS(word, 't'), node => node.textContent)
        .join('').includes(`〔${key}〕`))
    if (!template) throw new Error(`Missing Word report section: ${key}`)
    return { tag, template, values }
  })
  for (const { tag, template, values } of sections) {
    for (const entry of values) {
      const copy = template.cloneNode(true) as Element
      const paragraphs = tag === 'p' ? [copy] : Array.from(copy.getElementsByTagNameNS(word, 'p'))
      for (const paragraph of paragraphs) fillParagraph(paragraph, entry)
      template.before(copy)
    }
    template.remove()
  }
  for (const paragraph of originalParagraphs) {
    if (paragraph.isConnected) fillParagraph(paragraph, fields)
  }
}

export async function downloadWordReport(report: WordReport, record?: ReportRecord) {
  const response = await fetch(templateUrl)
  if (!response.ok) throw new Error('Unable to load the Word report template')
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()))
  if (!files[documentPart] || !files[diagramPart]) throw new Error('Invalid Word report template')
  const reportXml = new DOMParser().parseFromString(strFromU8(files[documentPart]), 'application/xml')
  if (reportXml.getElementsByTagName('parsererror').length) throw new Error('Invalid Word report XML')

  const now = new Date()
  const { product, candidate } = report
  const geometry = report.geometry()
  const notes = report.engineeringNotes.filter(note => !report.checks.some(check => note === check.detail
    || note === `${check.label}：${check.detail ?? '待确认'}`))
  const recordName = record
    ? [record.displayed.name, record.displayed.code, `V${record.displayed.revision}`].filter(Boolean).join(' / ')
    : '未保存方案'
  const source = [
    report.stale ? '上一次计算结果（当前输入修改尚未参与计算）' : '当前选中的计算结果',
    record?.modified ? '工作台有未保存的修改' : '',
  ].filter(Boolean).join('。')
  const unit = report.module === 'rack' ? '架' : '箱'
  const { layouts } = calculatePallet(report.outer, report.palletSettings)
  const pallet = layouts.find(layout => layout.id === report.palletSettings.layoutId) ?? layouts[0]
  const { totalProducts } = report.palletSettings
  const demand = calculatePackingDemand(report.quantity, pallet?.quantity, totalProducts)
  const palletDemand = demand.pallets === undefined ? '托数待确认' : `${demand.pallets} 托`
  const demandText = demand.packages === undefined ? '待填写产品总数量'
    : `${totalProducts} 件，需 ${demand.packages} ${unit}，${palletDemand}`

  fillTemplate(reportXml, {
    包装类型: report.title,
    候选名称: candidate.name,
    候选标识: candidate.id,
    方案记录: recordName,
    结果来源: source,
    导出日期: chinaDate.format(now),
    产品名称: product.name?.trim() || '待填写',
    产品尺寸: `${product.length} × ${product.width} × ${product.height} mm`,
    单件净重: product.weight === undefined ? '未提供' : `${product.weight} kg`,
    内尺寸: report.inner,
    内尺寸说明: report.innerNote ?? '长边 × 短边 × 高',
    外尺寸: formatDimensions(report.outer),
    外尺寸说明: report.module === 'shell' ? '不含盖' : report.outerNote ?? '长边 × 短边 × 高',
    外尺寸名称: report.module === 'shell' ? '箱身外尺寸' : '包装外尺寸',
    装载数量: `${report.quantity} 件`,
    层数: `共 ${report.layerQuantities.length} 层`,
    摆放方向: report.orientation,
    工程状态: report.engineeringStatus,
    图示说明: `俯视图显示底层，正视图和侧视图显示全部层。灰色区域为${geometry.aggregated ? '产品占用范围' : '产品包络'}。`,
    整托尺寸: pallet ? `${pallet.length} × ${pallet.width} × ${pallet.height} mm` : '当前托盘设置下暂无可用布置',
    托盘底座高度: `${palletBaseHeight} mm`,
    托盘计算口径: report.module === 'shell' ? '按箱身外尺寸（不含盖）计算' : '按工作台托盘设计参数计算',
    堆码排布: pallet ? `每排 ${pallet.perRow} ${unit}，每层 ${pallet.rows} 排，堆 ${pallet.layers} 层` : '待确认',
    整托装载量: pallet ? `${pallet.quantity} ${unit}/托，${BigInt(pallet.quantity) * BigInt(report.quantity)} 件/托` : '待确认',
    批量用量: demandText,
  }, [
    { tag: 'p', key: '箱盖项', values: report.module === 'shell' ? [{ 箱盖项: '' }] : [] },
    { tag: 'tr', key: '结构项', values: report.structure.map(fact => ({
      结构项: fact.label, 结构值: fact.value, 结构说明: fact.note ?? '',
    })) },
    { tag: 'tr', key: '装载层', values: report.layerQuantities.map((quantity, index) => ({
      装载层: `第 ${index + 1} 层`, 本层数量: String(quantity),
    })) },
    { tag: 'tr', key: '校验项', values: report.checks.map(check => ({
      校验项: check.label, 校验结果: checkLabels[check.state], 校验说明: check.detail ?? '',
    })) },
    { tag: 'p', key: '工程提示标题', values: notes.length ? [{ 工程提示标题: '' }] : [] },
    { tag: 'p', key: '工程提示', values: notes.map(note => ({
      工程提示: note,
    })) },
  ])

  files[documentPart] = strToU8(new XMLSerializer().serializeToString(reportXml))
  files[diagramPart] = await renderWordDiagram(report.outer, geometry)
  const blob = new Blob([new Uint8Array(zipSync(files, { level: 6 }))], { type: wordType })
  const label = (record?.displayed.name || product.name || '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim()
  const safeLabel = Array.from(label).slice(0, 70).join('')
  const fileName = [report.title, safeLabel, candidate.name, fileDate.format(now)].filter(Boolean).join('_')

  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${fileName}.docx`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
