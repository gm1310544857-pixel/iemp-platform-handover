import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useLanguage } from '../../i18n/LanguageProvider'
import {
  defaultTankPhotoColor,
  TankPhotoContext,
  tankPhotoColorPresets,
  TankPhotoPreviewContext,
  useTankPhotoModel,
  type TankPhoto,
  type TankPhotoColorOption,
} from './TankPhotoContext'
import { alphaBounds, copyImage, decodeTankPhoto, makeCanvas, paintTankPhoto, removeEdgeBackground, wholeImage, type Crop, type ImagePoint } from './tankPhotoImage'
import { StandaloneTankPreview, type TankPreviewDimensions, type TankPreviewView } from './StandaloneTankPreview'
import type { TankView } from './tankThreeViews'
import './tankPhotoEditor.css'

type Tool = 'crop' | 'erase' | 'restore'
type Session = { source: HTMLCanvasElement; original: string; image: HTMLCanvasElement; crop: Crop }
type Props = {
  initial?: TankPhoto
  scene?: ReactNode
  variant?: 'shell' | 'assembly'
  dimensions?: TankPreviewDimensions
  onClose: () => void
  onApply: (photo?: TankPhoto) => void
}
const maxFileBytes = 20 * 1024 * 1024

export function TankPhotoEditor({ initial, scene, variant = 'assembly', dimensions, onClose, onApply }: Props) {
  const { language } = useLanguage()
  const local = (zh: string, en: string) => language === 'en' ? en : zh
  const dialog = useRef<HTMLDialogElement>(null)
  const editorCanvas = useRef<HTMLCanvasElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const request = useRef(0)
  const histories = useRef<Record<TankView, Session[]>>({ top: [], front: [], end: [], bottom: [] })
  const stroke = useRef<{ start: ImagePoint; last: ImagePoint; pointer: number }>()
  const [activeView, setActiveView] = useState<TankView>('top')
  const [sessions, setSessions] = useState<Partial<Record<TankView, Session>>>({})
  const session = sessions[activeView]
  const history = histories.current[activeView]
  const [tool, setTool] = useState<Tool>('crop')
  const [cropPreview, setCropPreview] = useState<Crop>()
  const [brush, setBrush] = useState(22)
  const [sensitivity, setSensitivity] = useState(32)
  const [rotation, setRotation] = useState(initial?.rotation ?? 0)
  const [zoom, setZoom] = useState(initial?.zoom ?? 100)
  const [color, setColor] = useState<TankPhotoColorOption>(initial?.color ?? defaultTankPhotoColor)
  const [showPackage, setShowPackage] = useState(false)
  const [previewView, setPreviewView] = useState<TankPreviewView>({ angle: 'iso' })
  const packagePreview = showPackage && Boolean(scene)
  const [results, setResults] = useState<Partial<Record<TankView, string>>>(
    () => ({ top: initial?.src, ...(initial?.views ?? {}) }),
  )
  const result = results[activeView]
  const [notice, setNotice] = useState<'format' | 'large' | 'decode' | 'background' | 'empty'>()
  const [loading, setLoading] = useState(false)
  const [dragging, setDragging] = useState(false)

  // Automatic unified mode detection:
  // - No top view uploaded -> default parametric tank model (draft = undefined)
  // - Top view uploaded (without full front + end views) -> Mode 1: top-view blow-molded extrusion
  // - Top + front + end views uploaded (+ optional bottom view) -> Mode 2: three-view 3D reconstruction
  const hasThreeViews = Boolean(results.top && results.front && results.end)
  const mode: 'default' | 'top' | 'three-view' = hasThreeViews ? 'three-view' : results.top ? 'top' : 'default'
  const draft: TankPhoto | undefined = results.top
    ? {
        src: results.top,
        rotation,
        zoom,
        color,
        views: hasThreeViews ? { front: results.front!, end: results.end!, bottom: results.bottom } : undefined,
      }
    : undefined
  const { model: map, failed } = useTankPhotoModel(draft)

  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => { element.close(); request.current++ }
  }, [])

  useEffect(() => {
    if (!result || session) return
    const revision = request.current
    let active = true
    void decodeTankPhoto(result).then(source => {
      if (active && request.current === revision) {
        setSessions(current => ({ ...current, [activeView]: { source, original: result, image: copyImage(source), crop: wholeImage(source) } }))
      }
    }).catch(() => {
      if (active && request.current === revision) {
        setResults(current => ({ ...current, [activeView]: undefined }))
        setNotice('decode')
      }
    })
    return () => { active = false }
  }, [activeView, result, session])

  function draw(image: HTMLCanvasElement) {
    const canvas = editorCanvas.current
    if (!canvas) return
    const context = canvas.getContext('2d')!
    context.clearRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0)
  }

  useEffect(() => {
    if (session) draw(session.image)
  }, [session])

  function publishForView(view: TankView, next: Session, warning?: typeof notice) {
    setSessions(current => ({ ...current, [view]: next }))
    const output = copyImage(next.image, next.crop)
    const bounds = alphaBounds(output)
    const scale = view !== 'top' ? Math.min(1, 704 / Math.max(output.width, output.height)) : 1
    const normalized = scale < 1 ? makeCanvas(Math.max(1, Math.round(output.width * scale)), Math.max(1, Math.round(output.height * scale))) : output
    if (normalized !== output) normalized.getContext('2d')!.drawImage(output, 0, 0, normalized.width, normalized.height)
    setResults(current => ({ ...current, [view]: bounds ? normalized.toDataURL('image/png') : undefined }))
    setNotice(bounds ? warning : 'empty')
  }

  function publish(next: Session, warning?: typeof notice) {
    publishForView(activeView, next, warning)
  }

  function remember(current: Session) {
    history.push(current)
    if (history.length > 6) history.shift()
  }

  async function openImage(file: File, targetView: TankView = activeView) {
    const revision = ++request.current
    setLoading(false)
    if (!(file.type === 'image/png' || file.type === 'image/jpeg' || (!file.type && /\.(png|jpe?g)$/i.test(file.name)))) {
      setNotice('format')
      return
    }
    if (file.size > maxFileBytes) { setNotice('large'); return }
    setLoading(true)
    const url = URL.createObjectURL(file)
    try {
      const source = await decodeTankPhoto(url)
      if (request.current !== revision) return
      const { image, uncertain } = removeEdgeBackground(source, sensitivity)
      histories.current[targetView].length = 0
      setTool('crop')
      publishForView(targetView, { source, original: source.toDataURL('image/png'), image, crop: alphaBounds(image) ?? wholeImage(image) }, uncertain ? 'background' : undefined)
    } catch {
      if (request.current === revision) setNotice('decode')
    } finally {
      URL.revokeObjectURL(url)
      if (request.current === revision) setLoading(false)
    }
  }

  async function openFiles(files: FileList | File[]) {
    const list = Array.from(files)
    if (list.length === 1) {
      await openImage(list[0], activeView)
      return
    }
    const valid = list.filter(file =>
      (file.type === 'image/png' || file.type === 'image/jpeg' || (!file.type && /\.(png|jpe?g)$/i.test(file.name)))
      && file.size <= maxFileBytes,
    )
    if (!valid.length) { setNotice('format'); return }
    const assigned = assignViewsByFileName(valid)
    const revision = ++request.current
    setLoading(true)
    let anyUncertain = false
    let lastView: TankView | undefined
    try {
      for (const [view, file] of assigned) {
        const url = URL.createObjectURL(file)
        try {
          const source = await decodeTankPhoto(url)
          if (request.current !== revision) return
          const { image, uncertain } = removeEdgeBackground(source, sensitivity)
          if (uncertain) anyUncertain = true
          histories.current[view].length = 0
          publishForView(view, { source, original: source.toDataURL('image/png'), image, crop: alphaBounds(image) ?? wholeImage(image) })
          lastView = view
        } finally {
          URL.revokeObjectURL(url)
        }
      }
      if (request.current === revision) {
        setTool('crop')
        if (lastView) setActiveView(lastView)
        setNotice(anyUncertain ? 'background' : undefined)
      }
    } catch {
      if (request.current === revision) setNotice('decode')
    } finally {
      if (request.current === revision) setLoading(false)
    }
  }

  function autoRemove() {
    if (!session) return
    const { image, uncertain } = removeEdgeBackground(session.source, sensitivity)
    remember(session)
    publish({ ...session, image, crop: alphaBounds(image) ?? wholeImage(image) }, uncertain ? 'background' : undefined)
  }

  function editCrop(crop: Crop) {
    if (!session) return
    remember(session)
    publish({ ...session, crop })
  }

  function align(turn: boolean) {
    if (!session) return
    remember(session)
    const source = alignViewImage(session.source, turn)
    const image = alignViewImage(session.image, turn)
    const { x, y, width, height } = session.crop
    const crop = turn ? { x: session.image.height - y - height, y: x, width: height, height: width }
      : { x: session.image.width - x - width, y, width, height }
    publish({ source, image, crop, original: source.toDataURL('image/png') })
  }

  function clearAllViews() {
    histories.current = { top: [], front: [], end: [], bottom: [] }
    setSessions({})
    setResults({})
    setNotice(undefined)
    setActiveView('top')
  }

  function pointerPoint(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = event.currentTarget
    const rect = canvas.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(canvas.width, Math.round((event.clientX - rect.left) * canvas.width / rect.width))),
      y: Math.max(0, Math.min(canvas.height, Math.round((event.clientY - rect.top) * canvas.height / rect.height))),
    }
  }

  function paint(from: ImagePoint, to: ImagePoint) {
    if (!session) return
    const width = editorCanvas.current?.getBoundingClientRect().width || 1
    paintTankPhoto(session.image, session.source, from, to, brush * session.image.width / width / 2, tool === 'restore')
    draw(session.image)
  }

  function begin(event: PointerEvent<HTMLCanvasElement>) {
    if (!session || loading || event.button !== 0 || stroke.current) return
    const start = pointerPoint(event)
    event.currentTarget.setPointerCapture(event.pointerId)
    stroke.current = { start, last: start, pointer: event.pointerId }
    if (tool !== 'crop') {
      remember({ ...session, image: copyImage(session.image) })
      paint(start, start)
    }
  }

  function move(event: PointerEvent<HTMLCanvasElement>) {
    const active = stroke.current
    if (!active || event.pointerId !== active.pointer) return
    const point = pointerPoint(event)
    if (tool === 'crop') {
      setCropPreview(cropBetween(active.start, point))
    } else {
      paint(active.last, point)
      active.last = point
    }
  }

  function finish(event: PointerEvent<HTMLCanvasElement>, cancelled = false) {
    const active = stroke.current
    if (!active || event.pointerId !== active.pointer || !session) return
    stroke.current = undefined
    setCropPreview(undefined)
    if (tool === 'crop') {
      const crop = cropBetween(active.start, pointerPoint(event))
      if (!cancelled && crop.width > 3 && crop.height > 3) editCrop(crop)
    } else {
      if (!cancelled) paint(active.last, pointerPoint(event))
      publish({ ...session })
    }
  }

  const crop = cropPreview ?? session?.crop
  const messages = {
    format: local('请选择 PNG 或 JPG 图片。', 'Choose a PNG or JPG image.'),
    large: local('请选择 20 MB 以内的图片。', 'Choose an image up to 20 MB.'),
    decode: local('图片无法读取，请重新选择。', 'This image could not be read. Choose another file.'),
    background: local('未能可靠识别背景，可手动擦除或调整灵敏度后重试。', 'Background detection was uncertain. Erase it by hand or adjust sensitivity and retry.'),
    empty: local('当前裁剪区域内没有可见像素。', 'The current crop has no visible pixels.'),
  }
  const views: { id: TankView; name: string; hint: string; axes: string }[] = [
    {
      id: 'top',
      name: local('俯视图', 'Top view'),
      hint: local('单图即可拉伸', 'Required for custom'),
      axes: local('仅传俯视图即按吹塑曲面拉伸；左 → 右为长度，下边为正面。', 'Upload top view alone for blow-molded extrusion; length left to right, front at bottom.'),
    },
    {
      id: 'front',
      name: local('正视图', 'Front view'),
      hint: local('三视图可选', 'For 3-view 3D'),
      axes: local('补齐正视与端视图将自动升级为三视图建模；同一左端在左边，底部朝下。', 'Add front & end views for 3-view modeling; same left end on left, base down.'),
    },
    {
      id: 'end',
      name: local('端视图', 'End view'),
      hint: local('三视图可选', 'For 3-view 3D'),
      axes: local('从右端看，正面在左边，底部朝下。', 'From the right end, front at left, base down.'),
    },
    {
      id: 'bottom',
      name: local('底视图', 'Bottom view'),
      hint: local('选填下壳', 'Optional base'),
      axes: local('选填：补充下壳细节，不传时自动复用俯视图；左端在左边，上边为正面。', 'Optional: refine lower face (defaults to mirrored top view).'),
    },
  ]
  const heading = local('油箱外观与建模编辑', 'Fuel tank model editor')
  const viewLabel = views.find(view => view.id === activeView)!
  const previewAngles = [
    ['iso', local('斜视', 'Oblique')],
    ['front', local('正视', 'Front')],
    ['end', local('端视', 'End')],
    ['top', local('俯视', 'Top')],
    ['bottom', local('底视', 'Bottom')],
  ] as const
  const modeStatus = mode === 'default'
    ? local('当前模式：默认初始模型（不上传图片直接保存即可使用默认外形）', 'Active mode: Default parametric model (no images needed).')
    : mode === 'top'
      ? results.front || results.end
        ? local(
            `当前模式：方案一 · 俯视图吹塑拉伸（再补充${results.front ? '端视图' : '正视图'}即可自动升级为三视图建模）`,
            `Active mode: Top-view extrusion (add ${results.front ? 'end view' : 'front view'} to upgrade to 3-view 3D).`,
          )
        : local('当前模式：方案一 · 俯视图吹塑拉伸（补齐正视图与端视图可自动升级为三视图建模）', 'Active mode: Top-view blow-molded extrusion (add front & end views for 3-view 3D).')
      : failed
        ? local('三视图轮廓无法合成，请检查各视图方向和裁剪范围。', 'The three outlines do not overlap. Check orientations and crop.')
        : map
          ? local('当前模式：方案二 · 三视图三维建模（已按三视图重建壳体，尺寸贴合方案）', 'Active mode: Three-view 3D reconstruction (scaled to plan dimensions).')
          : local('正在按三视图生成三维轮廓…', 'Building three-view 3D model…')

  const hasAnyUpload = Boolean(results.top || results.front || results.end || results.bottom)
  const applyDisabled = loading || (mode === 'three-view' && (!map || failed)) || (mode === 'top' && !map && failed)

  return createPortal(<dialog ref={dialog} className="tank-photo-dialog" data-packaging-portal
    aria-label={heading} onCancel={event => { event.preventDefault(); onClose() }}
    onPaste={event => {
      const file = Array.from(event.clipboardData.files).find(item => item.type.startsWith('image/'))
      if (file) { event.preventDefault(); void openImage(file, activeView) }
    }}>
    <header className="tank-photo-header">
      <div><h2>{heading}</h2>
        <p>{local('不上传图片使用默认初始模型；仅传俯视图按吹塑曲面拉伸；补齐俯视、正视、端视图自动升级为三视图建模。', 'No image uses the default model; top view alone builds a blow-molded solid; top + front + end upgrades to 3-view 3D.')}</p></div>
      <button type="button" className="tank-photo-close" aria-label={local('关闭外观编辑', 'Close tank model editor')} onClick={onClose}>×</button>
    </header>
    <div className="tank-photo-columns">
      <section className="tank-photo-card">
        <h3>{local('上传视图', 'Upload views')}</h3>
        <div className="tank-photo-view-buttons" role="group" aria-label={local('选择视图', 'Select view')}>
          {views.map(view => <button type="button" key={view.id} aria-pressed={activeView === view.id} disabled={loading}
            onClick={() => { setActiveView(view.id); setNotice(undefined); setTool('crop'); setCropPreview(undefined) }}>
            {view.name}<span>{results[view.id] ? local('已上传', 'Added') : view.hint}</span>
          </button>)}
        </div>
        <div className="tank-photo-upload" role="group" aria-label={local('图片上传区', 'Image upload area')}
          data-dragging={dragging || undefined}
          onDragOver={event => {
            if (!event.dataTransfer.types.includes('Files')) return
            event.preventDefault()
            event.dataTransfer.dropEffect = 'copy'
            setDragging(true)
          }}
          onDragLeave={event => {
            if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false)
          }}
          onDrop={event => {
            setDragging(false)
            const { files } = event.dataTransfer
            if (!files.length) return
            event.preventDefault()
            void openFiles(files)
          }}>
          <div className="tank-photo-source">
            {session && <img src={session.original} draggable={false} alt={local('原始油箱图片', 'Original fuel tank image')} />}
            <div className="tank-photo-drop-copy">
              <p>{session ? local('拖入图片可替换', 'Drop an image to replace it') : local('拖入俯视图或整组三视图', 'Drop top view or a 3-view set')}</p>
              {!session && <small>{local('支持多选按文件名自动归类 · PNG / JPG', 'Multi-file auto-match · PNG / JPG')}</small>}
            </div>
          </div>
          <input ref={input} type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" multiple hidden
            aria-label={local(`上传${viewLabel.name}`, `Upload ${viewLabel.name}`)} onChange={event => {
            const { files } = event.currentTarget
            if (files?.length) void openFiles(files)
            event.currentTarget.value = ''
          }} />
          <button type="button" onClick={() => input.current?.click()}>{session ? local('更换图片', 'Replace image') : local('选择图片（可多选）', 'Choose image(s)')}</button>
        </div>
        {result && <button type="button" disabled={loading} onClick={() => {
          histories.current[activeView] = []
          setSessions(current => ({ ...current, [activeView]: undefined }))
          setResults(current => ({ ...current, [activeView]: undefined }))
        }}>{local(`移除${viewLabel.name}`, `Remove ${viewLabel.name}`)}</button>}
      </section>
      <section className="tank-photo-card">
        <h3>{local(`裁剪与校准 · ${viewLabel.name}`, `Crop & align · ${viewLabel.name}`)}</h3>
        <p>{viewLabel.axes}</p>
        <div className="tank-photo-editor-stage tank-photo-checker">
          {session && crop ? <div className="tank-photo-paint" style={{ width: `min(100%, ${280 * session.image.width / session.image.height}px)` }}>
            <canvas ref={editorCanvas} width={session.image.width} height={session.image.height} data-tool={tool}
              aria-label={local('图片手动调整画布', 'Image editing canvas')} onPointerDown={begin} onPointerMove={move}
              onPointerUp={finish} onPointerCancel={event => finish(event, true)} onLostPointerCapture={event => finish(event, true)} />
            <div className="tank-photo-crop" style={{
              left: `${100 * crop.x / session.image.width}%`, top: `${100 * crop.y / session.image.height}%`,
              width: `${100 * crop.width / session.image.width}%`, height: `${100 * crop.height / session.image.height}%`,
            }}><i /><i /><i /><i /></div>
          </div> : <p>{local('选择或拖入图片后自动裁剪并去背景；不传图将使用默认初始油箱。', 'Choose or drop an image to auto-crop and remove background; leave empty for the default tank.')}</p>}
        </div>
        <div className="tank-photo-tools">
          <button type="button" disabled={!session || loading} onClick={() => session && editCrop(alphaBounds(session.image) ?? wholeImage(session.image))}>{local('自动裁剪', 'Auto crop')}</button>
          <button type="button" disabled={!session || loading} onClick={autoRemove}>{local('自动去背景', 'Remove background')}</button>
          {([
            ['crop', local('裁剪框', 'Crop area')], ['erase', local('擦除画笔', 'Erase brush')], ['restore', local('恢复画笔', 'Restore brush')],
          ] as const).map(([id, label]) => <button key={id} type="button" disabled={!session || loading} aria-pressed={tool === id} onClick={() => setTool(id)}>{label}</button>)}
          <button type="button" disabled={!history.length || loading} onClick={() => {
            const last = history.pop()
            if (last) publish(last)
          }}>{local('撤销', 'Undo')}</button>
          <button type="button" disabled={!session || loading} onClick={() => align(true)}>{local('将当前视图旋转 90°', 'Rotate view 90°')}</button>
          <button type="button" disabled={!session || loading} onClick={() => align(false)}>{local('水平翻转', 'Flip horizontally')}</button>
        </div>
        <div className="tank-photo-settings">
          <label>{local('去背景灵敏度', 'Background sensitivity')} <input type="range" min="5" max="100" value={sensitivity} onChange={event => setSensitivity(event.target.valueAsNumber)} /></label>
          <label>{local('画笔大小', 'Brush size')} <input type="range" min="4" max="64" value={brush} onChange={event => setBrush(event.target.valueAsNumber)} /></label>
        </div>
        <p>{local('拖动可重新框选裁剪区，用擦除画笔去掉支架、外伸管线或残留背景。', 'Drag to adjust crop, or use the erase brush to remove brackets, pipes, and background.')}</p>
        {loading && <p role="status">{local('正在处理图片…', 'Processing image…')}</p>}
        {notice && <p className="tank-photo-notice" role="status">{messages[notice]}</p>}
      </section>
      <section className="tank-photo-card">
        <div className="tank-photo-preview-bar">
          <h3>{packagePreview ? local('包装预览', 'Packaging preview') : local('单件油箱预览', 'Single tank preview')}</h3>
          {scene && <button type="button" onClick={() => setShowPackage(value => !value)}>
            {packagePreview ? local('查看单件', 'Inspect single tank') : local('查看装箱', 'View packing')}
          </button>}
        </div>
        {!packagePreview && <div className="tank-photo-preview-buttons" role="group" aria-label={local('单件观察角度', 'Single tank view')}>
          {previewAngles.map(([angle, label]) => <button key={angle} type="button" aria-pressed={previewView.angle === angle}
            onClick={() => setPreviewView({ angle })}>{label}</button>)}
        </div>}
        <div className="tank-photo-live" data-tank-preview={packagePreview ? 'package' : 'single'}>
          <TankPhotoPreviewContext.Provider value={true}>
            <TankPhotoContext.Provider value={map}>
              {packagePreview ? scene : <StandaloneTankPreview variant={variant} dimensions={dimensions} view={previewView} />}
            </TankPhotoContext.Provider>
          </TankPhotoPreviewContext.Provider>
        </div>
        <p className={`tank-photo-mode-status tank-photo-mode-status--${mode}`} role="status">{modeStatus}</p>
        <div className="tank-photo-transform">
          {result && <img className="tank-photo-result tank-photo-checker" src={result} alt={local('处理结果', 'Processed image')} />}
          <div className="tank-photo-settings">
            <div className="tank-photo-colors" role="group" aria-label={local('油箱壳体颜色', 'Tank shell color')}>
              <span>{local('壳体颜色', 'Shell color')}</span>
              <div className="tank-photo-color-swatches">
                {tankPhotoColorPresets.map(preset => <button key={preset.id} type="button" className="tank-photo-color-chip"
                  aria-pressed={color === preset.id} disabled={!draft} onClick={() => setColor(preset.id)}>
                  <i className={preset.hex ? 'tank-photo-swatch' : 'tank-photo-swatch tank-photo-swatch--original'}
                    style={preset.hex ? { backgroundColor: preset.hex } : undefined} />
                  {local(preset.zh, preset.en)}
                </button>)}
              </div>
            </div>
            <label>{local('旋转角度', 'Rotation')} <input type="range" min="-180" max="180" value={rotation} disabled={!draft} onChange={event => setRotation(event.target.valueAsNumber)} /><output>{rotation}°</output></label>
            <label>{mode === 'three-view' ? local('模型缩放', 'Model scale') : local('贴图缩放', 'Image scale')} <input type="range" min="25" max="120" value={zoom} disabled={!draft} onChange={event => setZoom(event.target.valueAsNumber)} /><output>{zoom}%</output></label>
            <div className="tank-photo-preview-buttons">
              <button type="button" disabled={!draft} onClick={() => setRotation(value => value >= 90 ? value - 270 : value + 90)}>{local('顺时针旋转 90°', 'Rotate 90° clockwise')}</button>
            </div>
          </div>
        </div>
      </section>
    </div>
    <footer className="tank-photo-footer">
      {(initial || hasAnyUpload) && <button type="button" onClick={clearAllViews}>{local('清空并恢复默认模型', 'Clear & use default model')}</button>}
      <div>
        <button type="button" onClick={onClose}>{local('取消', 'Cancel')}</button>
        <button type="button" className="tank-photo-primary" disabled={applyDisabled} onClick={() => onApply(draft)}>
          {scene ? local('应用到当前方案', 'Apply to current plan') : local('确认油箱模型', 'Confirm tank model')}
        </button>
      </div>
    </footer>
  </dialog>, document.body)
}

function alignViewImage(image: HTMLCanvasElement, turn: boolean) {
  const canvas = turn ? makeCanvas(image.height, image.width) : makeCanvas(image.width, image.height)
  const context = canvas.getContext('2d')!
  if (turn) { context.translate(image.height, 0); context.rotate(Math.PI / 2) }
  else { context.translate(image.width, 0); context.scale(-1, 1) }
  context.drawImage(image, 0, 0)
  return canvas
}

function cropBetween(start: ImagePoint, end: ImagePoint): Crop {
  return { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), width: Math.abs(start.x - end.x), height: Math.abs(start.y - end.y) }
}

function assignViewsByFileName(files: File[]): [TankView, File][] {
  const order: TankView[] = ['top', 'front', 'end', 'bottom']
  const mapped = new Map<TankView, File>()
  const unmatched: File[] = []
  for (const file of files) {
    const name = file.name.toLowerCase()
    let view: TankView | undefined
    if (/俯视|顶视|top/.test(name)) view = 'top'
    else if (/正视|前视|主视|front/.test(name)) view = 'front'
    else if (/端视|侧视|右视|左视|end|side|right|left/.test(name)) view = 'end'
    else if (/底视|仰视|下视|bottom/.test(name)) view = 'bottom'
    if (view && !mapped.has(view)) mapped.set(view, file)
    else unmatched.push(file)
  }
  for (const file of unmatched) {
    const nextSlot = order.find(view => !mapped.has(view))
    if (nextSlot) mapped.set(nextSlot, file)
  }
  return order.filter(view => mapped.has(view)).map(view => [view, mapped.get(view)!])
}
