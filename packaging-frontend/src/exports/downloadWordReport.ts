import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { formatDimensions } from '../components/formatDimensions'
import { checkLabels } from '../components/ResultDetails'
import { translateCopy, type Language } from '../i18n/LanguageProvider'
import type { ReportRecord, WordReport } from './wordReportData'
import { calculatePackingDemand, calculatePallet, palletBaseHeight } from '../modules/pallet/calculatePallet'
import { renderWordDiagram } from './wordReportDiagram'
import templateUrl from './packaging-report-template.docx?url'

const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const xmlSpace = 'http://www.w3.org/XML/1998/namespace'
const documentPart = 'word/document.xml'
const headerPart = 'word/header1.xml'
const footerPart = 'word/footer1.xml'
const diagramPart = 'word/media/packing-layout.png'
const wordType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
type Fields = Record<string, string>

const templateFields = /〔([^〔〕]+)〕/g
const chinaDate = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'long', timeZone: 'Asia/Shanghai' })
const englishDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'Asia/Shanghai' })
const fileDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' })

const englishCheckLabels: Record<keyof typeof checkLabels, string> = {
  pass: 'Passed',
  fail: 'Failed',
  pending: 'Pending confirmation',
}

// Ordered from longest to shortest so compound labels match cleanly before shorter substrings.
const templateEnglishLabels: ReadonlyArray<readonly [string, string]> = [
  ['用于本方案的包装设计、仓储与运输准备。', 'For packaging design, warehousing, and shipping preparation of this plan.'],
  ['防护位置、限位件和固定方式', 'Protection points, locators & fixing method'],
  ['标识内容、印刷位置及标签规格', 'Label content, print location & label spec'],
  ['燃油箱包装设计规格书', 'Fuel Tank Packaging Design Specification'],
  ['托盘材质及承载要求', 'Pallet material & load capacity requirements'],
  ['样件与运输核验记录', 'Sample & transport validation record'],
  ['运输方式和装车要求', 'Shipping method & loading requirements'],
  ['产品防护与固定要求', 'Product Protection & Fixing Requirements'],
  ['结构与主要材料', 'Structure & Main Materials'],
  ['约束校验与防护', 'Constraint Checks & Protection'],
  ['包装标识及运输', 'Labeling & Shipping'],
  ['产品及装载布置', 'Product & Loading Layout'],
  ['收货地址及联系人', 'Delivery Address & Contact'],
  ['联系人及联系方式', 'Contact Person & Phone'],
  ['含盖外尺寸上限', 'Outer dimension limit (with lid)'],
  ['层序（由底到顶）', 'Layer (bottom to top)'],
  ['装载数量（件）', 'Quantity (pcs)'],
  ['装载布置示意图', 'Loading Layout Diagram'],
  ['产品长 × 宽 × 高', 'Product L × W × H'],
  ['托盘底座高度', 'Pallet base height'],
  ['整托外廓尺寸', 'Overall pallet dimensions'],
  ['交付日期或批次', 'Delivery date / batch'],
  ['受控文件编号', 'Controlled Doc. No.'],
  ['技术规格编号', 'Specification No.'],
  ['规格或数量', 'Spec / Qty'],
  ['批准执行日期', 'Approved date'],
  ['包装内尺寸', 'Inner dimensions'],
  ['整托装载量', 'Full pallet load'],
  ['长 × 宽 × 高', 'L × W × H'],
  ['地址及邮编', 'Address & Postal Code'],
  ['公司名称', 'Company Name'],
  ['交付信息', 'Delivery Information'],
  ['批量用量', 'Batch Quantities'],
  ['托盘与码垛', 'Pallet & Stacking'],
  ['码垛布置', 'Stacking layout'],
  ['工程提示', 'Engineering Notes'],
  ['工程状态', 'Engineering status'],
  ['摆放方向', 'Orientation'],
  ['分层装载', 'Layer Loading'],
  ['包装规格', 'Packaging Specifications'],
  ['结果来源', 'Result source'],
  ['变更说明', 'Change Description'],
  ['修订记录', 'Revision History'],
  ['当前候选', 'Selected candidate'],
  ['方案记录', 'Plan record'],
  ['产品标识', 'Product ID'],
  ['项目编号', 'Project No.'],
  ['项目信息', 'Project Information'],
  ['文件状态', 'Document Status'],
  ['导出日期', 'Export date'],
  ['文件版本', 'Revision'],
  ['文件信息', 'Document Information'],
  ['包装类型', 'Packaging type'],
  ['单件净重', 'Unit net weight'],
  ['装载数量', 'Loading quantity'],
  ['产品尺寸', 'Product dimensions'],
  ['报价用日期', 'Quotation date'],
  ['报价用', 'For quotation'],
  ['批准执行', 'Approved'],
  ['修改人', 'Author'],
  ['校验项', 'Check item'],
  ['序号', 'No.'],
  ['版本', 'Rev.'],
  ['日期', 'Date'],
  ['用途', 'Purpose'],
  ['项目', 'Item'],
  ['说明', 'Notes'],
  ['结果', 'Status'],
  ['表单', 'Form'],
  ['（', ' ('],
  ['）', ')'],
  ['，', ', '],
  ['。', '.'],
]

function sanitizeWordText(value: string) {
  return value.replace(/[\t\r\n]/g, ' ')
    .replace(/[^\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
}

function replaceTextInParagraph(paragraph: Element, transform: (text: string) => string) {
  const nodes = Array.from(paragraph.getElementsByTagNameNS(word, 't'))
  if (!nodes.length) return
  const original = nodes.map(node => node.textContent ?? '').join('')
  const updated = transform(original)
  if (updated === original) return
  nodes[0].setAttributeNS(xmlSpace, 'xml:space', 'preserve')
  nodes[0].textContent = sanitizeWordText(updated)
  for (const node of nodes.slice(1)) node.textContent = ''
}

function localizeTemplateDocument(document: Document) {
  for (const paragraph of Array.from(document.getElementsByTagNameNS(word, 'p'))) {
    // Only collapse runs inside paragraphs that do not contain dynamic Word field codes (PAGE/NUMPAGES).
    if (paragraph.getElementsByTagNameNS(word, 'fldChar').length || paragraph.getElementsByTagNameNS(word, 'fldSimple').length) {
      for (const node of Array.from(paragraph.getElementsByTagNameNS(word, 't'))) {
        const text = node.textContent ?? ''
        if (text.includes('第')) {
          node.setAttributeNS(xmlSpace, 'xml:space', 'preserve')
          node.textContent = text.replace(/第\s*/g, 'Page ')
        } else if (text.includes('页')) {
          node.setAttributeNS(xmlSpace, 'xml:space', 'preserve')
          node.textContent = text.replace(/\s*页/g, '')
        }
      }
      continue
    }
    replaceTextInParagraph(paragraph, (text) => text.split(/(〔[^〔〕]+〕)/g).map((part, index) => {
      if (index % 2 === 1) return part
      let next = part
      for (const [zh, en] of templateEnglishLabels) {
        if (next.includes(zh)) next = next.split(zh).join(en)
      }
      return next.replace(/ {2,}/g, '   ')
    }).join(''))
  }
}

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
    const value = sanitizeWordText(fields[field])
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

function toEnglishText(text: string): string {
  const translated = translateCopy(text)
  return translated
    .replace(/(\d+)\s*层纸板/g, '$1-ply corrugated board')
    .replace(/(\d+)\s*列\s*×\s*(\d+)\s*行/g, '$1 cols × $2 rows')
    .replace(/(\d+)\s*件/g, '$1 pcs')
    .replace(/几何布置与尺寸初算，钢结构与承载能力待校核/g, 'Preliminary geometric layout; steel structure and load capacity pending verification')
    .replace(/理论尺寸，结构尺寸待确认/g, 'Theoretical dimensions; structure pending confirmation')
    .replace(/含框架、底座及脚轮占用/g, 'Includes frame, base, and casters')
    .replace(/含层间间隙与支撑厚度/g, 'Includes interlayer gap and support thickness')
    .replace(/材料及厚度已录入/g, 'Material and thickness entered')
    .replace(/材料或厚度待确认/g, 'Material or thickness pending confirmation')
    .replace(/原始方向（0°）/g, 'Original orientation (0°)')
    .replace(/水平旋转 90°/g, 'Rotated 90° horizontally')
    .replace(/单箱产品净重/g, 'Product net weight per box')
    .replace(/单架产品净重/g, 'Product net weight per rack')
    .replace(/单层装载网格/g, 'Per-layer grid')
    .replace(/底座及脚轮占用/g, 'Base & caster height')
    .replace(/层间支撑厚度/g, 'Interlayer support thickness')
    .replace(/托盘底座高度/g, 'Pallet base height')
    .replace(/围板箱规格/g, 'Pallet box specification')
    .replace(/已计入外高/g, 'Included in outer height')
    .replace(/含托盘底座/g, 'Includes pallet base')
    .replace(/水平隔板/g, 'Horizontal partition')
    .replace(/竖向隔板/g, 'Vertical partition')
    .replace(/纸板材料/g, 'Board material')
    .replace(/箱身结构/g, 'Carton body structure')
    .replace(/长边 × 短边 × 高/g, 'Long side × short side × height')
    .replace(/长 × 宽 × 高/g, 'L × W × H')
    .replace(/不含盖/g, 'lid excluded')
    .replace(/几何可行，工程待验证/g, 'Geometrically feasible; pending engineering verification')
    .replace(/几何待复核/g, 'Geometry review required')
    .replace(/待工程确认/g, 'Pending engineering confirmation')
    .replace(/待确认/g, 'Pending confirmation')
    .replace(/需要工程确认/g, 'Engineering confirmation required')
    .replace(/当前几何未提示/g, 'No geometric issue flagged')
    .replace(/箱身长边/g, 'Carton body long side')
    .replace(/箱身短边/g, 'Carton body short side')
    .replace(/箱身高度/g, 'Carton body height')
    .replace(/装载层数/g, 'Loading layers')
    .replace(/统一朝向/g, 'Uniform orientation')
    .replace(/装箱数量/g, 'Packing quantity')
    .replace(/产品最长边水平摆放/g, 'Longest product edge horizontal')
    .replace(/隔层支撑/g, 'Interlayer support')
    .replace(/结构参数工程验证/g, 'Structure engineering verification')
    .replace(/（/g, ' (')
    .replace(/）/g, ')')
    .replace(/：/g, ': ')
    .replace(/；/g, '; ')
    .replace(/，/g, ', ')
    .replace(/。/g, '.')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}

export async function downloadWordReport(report: WordReport, record?: ReportRecord, language: Language = 'zh-CN') {
  const english = language === 'en'
  const tr = (value: string) => english ? toEnglishText(value) : value
  const response = await fetch(templateUrl)
  if (!response.ok) throw new Error('Unable to load the Word report template')
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()))
  if (!files[documentPart] || !files[diagramPart]) throw new Error('Invalid Word report template')
  const parser = new DOMParser()
  const serializer = new XMLSerializer()
  const reportXml = parser.parseFromString(strFromU8(files[documentPart]), 'application/xml')
  if (reportXml.getElementsByTagName('parsererror').length) throw new Error('Invalid Word report XML')

  if (english) {
    localizeTemplateDocument(reportXml)
    for (const extraPart of [headerPart, footerPart]) {
      if (files[extraPart]) {
        const extraXml = parser.parseFromString(strFromU8(files[extraPart]), 'application/xml')
        if (!extraXml.getElementsByTagName('parsererror').length) {
          localizeTemplateDocument(extraXml)
          files[extraPart] = strToU8(serializer.serializeToString(extraXml))
        }
      }
    }
  }

  const now = new Date()
  const { product, candidate } = report
  const geometry = report.geometry()
  const notes = report.engineeringNotes.filter(note => !report.checks.some(check => note === check.detail
    || note === `${check.label}：${check.detail ?? '待确认'}`))
  const recordName = record
    ? [record.displayed.name, record.displayed.code, `V${record.displayed.revision}`].filter(Boolean).join(' / ')
    : (english ? 'Unsaved plan' : '未保存方案')
  const source = english
    ? [
        report.stale ? 'Previous calculation result (recent input edits have not been recalculated)' : 'Currently selected calculation result',
        record?.modified ? 'Workbench has unsaved changes' : '',
      ].filter(Boolean).join('. ')
    : [
        report.stale ? '上一次计算结果（当前输入修改尚未参与计算）' : '当前选中的计算结果',
        record?.modified ? '工作台有未保存的修改' : '',
      ].filter(Boolean).join('。')
  const unitZh = report.module === 'rack' ? '架' : '箱'
  const unitEn = report.module === 'rack' ? 'rack' : 'box'
  const unitEnPlural = report.module === 'rack' ? 'racks' : 'boxes'
  const { layouts } = calculatePallet(report.outer, report.palletSettings)
  const pallet = layouts.find(layout => layout.id === report.palletSettings.layoutId) ?? layouts[0]
  const { totalProducts } = report.palletSettings
  const demand = calculatePackingDemand(report.quantity, pallet?.quantity, totalProducts)
  const palletDemand = english
    ? (demand.pallets === undefined ? 'pallets pending confirmation' : `${demand.pallets} ${demand.pallets === 1 ? 'pallet' : 'pallets'}`)
    : (demand.pallets === undefined ? '托数待确认' : `${demand.pallets} 托`)
  const demandText = english
    ? (demand.packages === undefined
        ? 'Total product quantity not entered'
        : `${totalProducts} pcs, ${demand.packages} ${demand.packages === 1 ? unitEn : unitEnPlural}, ${palletDemand}`)
    : (demand.packages === undefined
        ? '待填写产品总数量'
        : `${totalProducts} 件，需 ${demand.packages} ${unitZh}，${palletDemand}`)

  const displayTitle = tr(report.title)
  const displayCandidateName = english ? candidate.name.replace(/^方案\s*/u, 'Plan ') : candidate.name

  fillTemplate(reportXml, {
    包装类型: displayTitle,
    候选名称: displayCandidateName,
    候选标识: candidate.id,
    方案记录: recordName,
    结果来源: source,
    导出日期: (english ? englishDate : chinaDate).format(now),
    产品名称: tr(product.name?.trim() || (english ? 'TBD' : '待填写')),
    产品尺寸: `${product.length} × ${product.width} × ${product.height} mm`,
    单件净重: product.weight === undefined ? (english ? 'Not provided' : '未提供') : `${product.weight} kg`,
    内尺寸: tr(report.inner),
    内尺寸说明: tr(report.innerNote ?? (english ? 'Long side × short side × height' : '长边 × 短边 × 高')),
    外尺寸: formatDimensions(report.outer),
    外尺寸说明: report.module === 'shell'
      ? (english ? 'lid excluded' : '不含盖')
      : tr(report.outerNote ?? (english ? 'Long side × short side × height' : '长边 × 短边 × 高')),
    外尺寸名称: report.module === 'shell'
      ? (english ? 'Carton body outer dimensions' : '箱身外尺寸')
      : (english ? 'Outer packaging dimensions' : '包装外尺寸'),
    装载数量: english ? `${report.quantity} pcs` : `${report.quantity} 件`,
    层数: english
      ? `${report.layerQuantities.length} ${report.layerQuantities.length === 1 ? 'layer' : 'layers'}`
      : `共 ${report.layerQuantities.length} 层`,
    摆放方向: tr(report.orientation),
    工程状态: tr(report.engineeringStatus),
    图示说明: english
      ? `Top view shows the bottom layer; front and side views show all layers. Shaded areas represent ${geometry.aggregated ? 'occupied product regions' : 'product envelopes'}.`
      : `俯视图显示底层，正视图和侧视图显示全部层。灰色区域为${geometry.aggregated ? '产品占用范围' : '产品包络'}。`,
    整托尺寸: pallet
      ? `${pallet.length} × ${pallet.width} × ${pallet.height} mm`
      : (english ? 'No feasible layout under current pallet settings' : '当前托盘设置下暂无可用布置'),
    托盘底座高度: `${palletBaseHeight} mm`,
    托盘计算口径: report.module === 'shell'
      ? (english ? 'calculated from carton body outer dimensions (lid excluded)' : '按箱身外尺寸（不含盖）计算')
      : (english ? 'calculated from workbench pallet design settings' : '按工作台托盘设计参数计算'),
    堆码排布: pallet
      ? (english
          ? `${pallet.perRow} ${pallet.perRow === 1 ? unitEn : unitEnPlural}/row, ${pallet.rows} ${pallet.rows === 1 ? 'row' : 'rows'}/layer, ${pallet.layers} ${pallet.layers === 1 ? 'layer' : 'layers'}`
          : `每排 ${pallet.perRow} ${unitZh}，每层 ${pallet.rows} 排，堆 ${pallet.layers} 层`)
      : (english ? 'Pending confirmation' : '待确认'),
    整托装载量: pallet
      ? (english
          ? `${pallet.quantity} ${pallet.quantity === 1 ? unitEn : unitEnPlural}/pallet, ${BigInt(pallet.quantity) * BigInt(report.quantity)} pcs/pallet`
          : `${pallet.quantity} ${unitZh}/托，${BigInt(pallet.quantity) * BigInt(report.quantity)} 件/托`)
      : (english ? 'Pending confirmation' : '待确认'),
    批量用量: demandText,
  }, [
    { tag: 'p', key: '箱盖项', values: report.module === 'shell' ? [{ 箱盖项: '' }] : [] },
    { tag: 'tr', key: '结构项', values: report.structure.map(fact => ({
      结构项: tr(fact.label), 结构值: tr(fact.value), 结构说明: tr(fact.note ?? ''),
    })) },
    { tag: 'tr', key: '装载层', values: report.layerQuantities.map((quantity, index) => ({
      装载层: english ? `Layer ${index + 1}` : `第 ${index + 1} 层`, 本层数量: String(quantity),
    })) },
    { tag: 'tr', key: '校验项', values: report.checks.map(check => ({
      校验项: tr(check.label),
      校验结果: english ? englishCheckLabels[check.state] : checkLabels[check.state],
      校验说明: tr(check.detail ?? ''),
    })) },
    { tag: 'p', key: '工程提示标题', values: notes.length ? [{ 工程提示标题: '' }] : [] },
    { tag: 'p', key: '工程提示', values: notes.map(note => ({
      工程提示: tr(note),
    })) },
  ])

  files[documentPart] = strToU8(serializer.serializeToString(reportXml))
  files[diagramPart] = await renderWordDiagram(report.outer, geometry, language)
  const blob = new Blob([new Uint8Array(zipSync(files, { level: 6 }))], { type: wordType })
  const rawLabel = english && !record ? tr(product.name || '') : (record?.displayed.name || product.name || '')
  const label = rawLabel.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim()
  const safeLabel = Array.from(label).slice(0, 70).join('')
  const safeTitle = english ? displayTitle.replace(/\s+/g, '_') : displayTitle
  const safeCandidate = english ? displayCandidateName.replace(/\s+/g, '_') : displayCandidateName
  const fileName = [safeTitle, safeLabel, safeCandidate, fileDate.format(now)].filter(Boolean).join('_')

  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${fileName}.docx`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
