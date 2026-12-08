import type { PresentationDimensions } from '../modules/presentation/presentationSpec'
import type { Language } from '../i18n/LanguageProvider'
import type { ReportBox, ReportGeometry } from './wordReportData'

const views = [
  { title: '俯视图（底层）', enTitle: 'Top view (bottom layer)', across: 'length', up: 'width' },
  { title: '正视图', enTitle: 'Front view', across: 'length', up: 'height' },
  { title: '侧视图', enTitle: 'Side view', across: 'width', up: 'height' },
] as const

type Rectangle = { left: number; top: number; width: number; height: number }

function project(box: ReportBox, view: typeof views[number], outer: PresentationDimensions): Rectangle {
  const fromAbove = view.up === 'width'
  return {
    left: view.across === 'length' ? box.x : box.z,
    top: fromAbove ? box.z : outer.height - box.y - box.height,
    width: box[view.across],
    height: box[view.up],
  }
}

function drawDimension(context: CanvasRenderingContext2D, x: number, y: number, span: number, value: number, vertical = false) {
  context.save()
  context.translate(x, y)
  if (vertical) context.rotate(-Math.PI / 2)
  const head = Math.min(13, span / 4)
  context.strokeStyle = '#d00000'
  context.fillStyle = '#d00000'
  context.lineWidth = 3
  context.beginPath()
  context.moveTo(0, 0)
  context.lineTo(span, 0)
  context.stroke()
  for (const [end, direction] of [[0, 1], [span, -1]]) {
    context.beginPath()
    context.moveTo(end, 0)
    context.lineTo(end + direction * head, -head / 2)
    context.lineTo(end + direction * head, head / 2)
    context.fill()
  }
  context.font = '25px "Times New Roman", serif'
  context.fillStyle = '#111'
  context.fillText(`${value} mm`, span / 2, vertical ? 21 : -20, vertical ? 220 : 400)
  context.restore()
}

export async function renderWordDiagram(outer: PresentationDimensions, geometry: ReportGeometry, language: Language = 'zh-CN') {
  const english = language === 'en'
  const canvas = document.createElement('canvas')
  canvas.width = 1500
  canvas.height = 600
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Unable to create the report diagram')

  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.textAlign = 'center'
  context.textBaseline = 'middle'

  views.forEach((view, index) => {
    const fromAbove = view.up === 'width'
    const wide = outer[view.across]
    const high = outer[view.up]
    const start = index * 500
    const center = start + 250
    const scale = Math.min(385 / wide, 380 / high)
    const left = center - 18 - wide * scale / 2
    const top = 305 - high * scale / 2
    const right = left + wide * scale
    const bottom = top + high * scale

    context.fillStyle = '#111'
    context.font = english ? 'bold 28px "Times New Roman", Arial, sans-serif' : 'bold 31px SimSun, serif'
    context.fillText(english ? view.enTitle : view.title, center, 555, 450)

    const rect = (dimensions: Rectangle, fill: string, stroke: string, lineWidth: number) => {
      const { left: x, top: y, width, height } = dimensions
      context.fillStyle = fill
      context.strokeStyle = stroke
      context.lineWidth = lineWidth
      context.fillRect(left + x * scale, top + y * scale, width * scale, height * scale)
      context.strokeRect(left + x * scale, top + y * scale, width * scale, height * scale)
    }

    context.save()
    context.beginPath()
    context.rect(left, top, wide * scale, high * scale)
    context.clip()
    if (!fromAbove && geometry.baseHeight) {
      rect({ left: 0, top: high - geometry.baseHeight, width: wide, height: geometry.baseHeight }, '#b9b9b9', '#383838', 1.5)
    }
    const outlines = new Set<string>()
    for (const box of geometry.products) {
      if (fromAbove && box.layerIndex !== 0) continue
      const projection = project(box, view, outer)
      const key = Object.values(projection).join(',')
      if (outlines.has(key)) continue
      outlines.add(key)
      rect(projection, '#dedede', '#444', 2)
    }
    for (const divider of geometry.verticalDividers ?? []) {
      if (fromAbove && divider.layerIndex !== 0) continue
      if (!fromAbove) context.setLineDash([6, 4])
      rect(project(divider, view, outer), fromAbove ? '#b9b9b9' : 'transparent', '#565656', 1.5)
      context.setLineDash([])
    }
    if (!fromAbove) {
      for (const divider of geometry.dividers ?? []) {
        const leftEdge = view.across === 'length' ? divider.x : divider.z
        rect({ left: leftEdge ?? 0, top: high - divider.y, width: divider[view.across] ?? wide, height: 0 }, '#b9b9b9', '#565656', 2)
      }
    }
    context.restore()
    context.strokeStyle = '#111'
    context.lineWidth = 4
    context.strokeRect(left, top, wide * scale, high * scale)
    drawDimension(context, left, top - 24, wide * scale, wide)
    drawDimension(context, right + 22, bottom, high * scale, high, true)
  })

  const image = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
    blob => blob ? resolve(blob) : reject(new Error('Unable to encode the report diagram')), 'image/png',
  ))
  return new Uint8Array(await image.arrayBuffer())
}
