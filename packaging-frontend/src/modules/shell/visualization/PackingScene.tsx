import { Canvas, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { PackingCandidate, ProductPlacement } from '../domain/types'
import { formatDimensions } from '../../../components/formatDimensions'
import { InterlayerBoards, OpenCartonModel, PalletBase, ProtectiveFoamHints, TankEnvelopeModel, TextSprite } from './ProfessionalSceneModels'
import { derivePresentationGeometry } from './presentationGeometry'

type CameraPreset = 'isometric' | 'top' | 'front' | 'side'
type LayerSelection = 'all' | number

type PackingSceneProps = {
  candidate: PackingCandidate
  className?: string
}

type SceneToggles = {
  showCarton: boolean
  showLabels: boolean
  showArrows: boolean
  showDimensions: boolean
  showGaps: boolean
  exploded: boolean
}

const supportsWebGl = () => {
  if (typeof window === 'undefined' || /jsdom/i.test(window.navigator.userAgent)) return false
  return typeof window.WebGLRenderingContext !== 'undefined'
}

function CameraNavigation({ preset, center, fitDistance }: { preset: CameraPreset; center: [number, number, number]; fitDistance: number }) {
  const { camera, gl } = useThree()
  const navigation = useRef({ azimuth: -Math.PI / 4, elevation: 0.9, distance: fitDistance })

  const applyView = () => {
    const { azimuth, elevation, distance } = navigation.current
    camera.position.set(
      center[0] + distance * Math.cos(elevation) * Math.cos(azimuth),
      center[1] + distance * Math.sin(elevation),
      center[2] + distance * Math.cos(elevation) * Math.sin(azimuth),
    )
    camera.lookAt(center[0], center[1], center[2])
  }

  useEffect(() => {
    navigation.current = preset === 'top'
      ? { azimuth: 0, elevation: Math.PI / 2 - 0.01, distance: fitDistance }
      : preset === 'front'
        ? { azimuth: -Math.PI / 2, elevation: 0, distance: fitDistance }
        : preset === 'side'
          ? { azimuth: 0, elevation: 0, distance: fitDistance }
          : { azimuth: -Math.PI / 4, elevation: 0.9, distance: fitDistance }
    applyView()
  }, [preset, center[0], center[1], center[2], fitDistance])

  useEffect(() => {
    const canvas = gl.domElement
    let dragging = false
    let previous = { x: 0, y: 0 }
    const onPointerDown = (event: PointerEvent) => { dragging = true; previous = { x: event.clientX, y: event.clientY } }
    const onPointerMove = (event: PointerEvent) => {
      if (!dragging) return
      navigation.current.azimuth -= (event.clientX - previous.x) * 0.01
      navigation.current.elevation = Math.max(-1.45, Math.min(1.45, navigation.current.elevation + (event.clientY - previous.y) * 0.01))
      previous = { x: event.clientX, y: event.clientY }
      applyView()
    }
    const onPointerUp = () => { dragging = false }
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      navigation.current.distance = Math.max(fitDistance * 0.55, Math.min(fitDistance * 2.4, navigation.current.distance + event.deltaY * 0.01))
      applyView()
    }
    canvas.addEventListener('pointerdown', onPointerDown)
    canvas.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    canvas.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('wheel', onWheel)
    }
  }, [fitDistance, gl])

  return null
}

/** Presentation-only offset. Candidate placements remain the geometry source of truth. */
function renderOffset(placement: ProductPlacement, exploded: boolean, scale: number): [number, number, number] {
  if (!exploded) return [0, 0, 0]
  const horizontal = (placement.productIndex % 2 ? -1 : 1) * scale * 12
  return [horizontal, placement.layerIndex * scale * 18, placement.layerIndex % 2 ? scale * 8 : -scale * 8]
}

function ThreePackingScene({ candidate, preset, toggles, visiblePlacements }: { candidate: PackingCandidate; preset: CameraPreset; toggles: SceneToggles; visiblePlacements: ProductPlacement[] }) {
  const largestDimension = Math.max(candidate.outerDimensions.length, candidate.outerDimensions.width, candidate.outerDimensions.height, 1)
  const scale = 7 / largestDimension
  const presentation = useMemo(() => derivePresentationGeometry(candidate, scale), [candidate, scale])
  const visibleProductIndexes = useMemo(() => new Set(visiblePlacements.map((placement) => placement.productIndex)), [visiblePlacements])
  const visibleProducts = presentation.products.filter((product) => visibleProductIndexes.has(product.productIndex))
  const visibleLayers = new Set(visibleProducts.map((product) => product.layerIndex))
  const visibleFoamHints = presentation.foamHints.filter((hint) => hint.layerIndex === undefined || visibleLayers.has(hint.layerIndex))
  const center = presentation.carton.inner.center
  const fitDistance = Math.max(10, Math.hypot(...presentation.carton.outer.size) * 1.28)
  return <Canvas camera={{ fov: 38, near: 0.1, far: 100 }} shadows style={{ height: 420, width: '100%', background: '#e7edf2' }}>
    <ambientLight intensity={1.05} />
    <hemisphereLight args={['#ffffff', '#aebdca', 1.05]} />
    <directionalLight position={[6, 10, 7]} intensity={2.1} castShadow />
    <directionalLight position={[-5, 4, -4]} intensity={0.55} />
    <CameraNavigation preset={preset} center={center} fitDistance={fitDistance} />
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[center[0], -presentation.pallet.size[1] - 0.02, center[2]]} receiveShadow><planeGeometry args={[18, 18]} /><shadowMaterial opacity={0.18} /></mesh>
    {toggles.showCarton && <><OpenCartonModel geometry={presentation} /><PalletBase pallet={presentation.pallet} /></>}
    <InterlayerBoards boards={presentation.interlayerBoards} />
    <ProtectiveFoamHints hints={visibleFoamHints} />
    {visibleProducts.map((product) => <TankEnvelopeModel key={product.id} product={product} axis={candidate.orientation.forwardAxis} explodedOffset={renderOffset(product.placement, toggles.exploded, scale)} showArrow={toggles.showArrows} showLabel={toggles.showLabels} />)}
    {toggles.showDimensions && <TextSprite text={`外 ${formatDimensions(candidate.outerDimensions)}`} position={[center[0], presentation.carton.inner.size[1] + 1.05, center[2]]} />}
    {toggles.showDimensions && toggles.showGaps && <TextSprite text={`内 ${formatDimensions(candidate.innerDimensions)}`} position={[center[0], presentation.carton.inner.size[1] + 1.6, center[2]]} size={0.38} />}
  </Canvas>
}

function FallbackScene({ candidate, toggles, visiblePlacements }: { candidate: PackingCandidate; toggles: SceneToggles; visiblePlacements: ProductPlacement[] }) {
  const presentation = derivePresentationGeometry(candidate, 1)
  const visibleFoamHints = presentation.foamHints.filter((hint) => hint.layerIndex === undefined || visiblePlacements.some((placement) => placement.layerIndex === hint.layerIndex))
  return <div data-testid="packing-scene-fallback" className="packing-scene-fallback">
    <p>当前环境不支持 WebGL，显示等轴坐标示意图。</p>
    {toggles.showCarton && <><div data-testid="professional-carton-body" aria-label="纸箱箱身示意" className="carton-envelope carton-envelope-outer" /><div aria-label="纸箱内包络" className="carton-envelope carton-envelope-inner" /><div data-testid="professional-pallet" className="fallback-pallet" /></>}
    {presentation.interlayerBoards.map((board) => <i key={board.id} data-testid="professional-interlayer-board" className="fallback-interlayer-board" />)}
    {visibleFoamHints.map((hint) => <i key={hint.id} data-testid="professional-foam-hint" className="fallback-foam-hint" />)}
    <div className="fallback-products">
      {visiblePlacements.map((placement) => {
        const offset = renderOffset(placement, toggles.exploded, 1)
        return <span key={placement.productIndex} data-testid="professional-product" className="professional-product"><span data-testid="product-placement" data-render-offset={`${offset.join(',')}`} title={`产品 ${placement.productIndex}，朝向 ${placement.orientationId}`} className="fallback-product" style={{ transform: `translate(${offset[0]}px, ${-offset[1]}px)` }}>
          {toggles.showLabels && <>产品 {placement.productIndex}</>}
          {toggles.showArrows && <> → {candidate.orientation.forwardAxis.toUpperCase()}</>}
        </span></span>
      })}
    </div>
    {toggles.showDimensions && <p className="scene-dimension">外尺寸：{formatDimensions(candidate.outerDimensions)}</p>}
    {toggles.showDimensions && toggles.showGaps && <div className="scene-detail-dimensions"><p>内尺寸：{formatDimensions(candidate.innerDimensions)}</p><p>预留：前/后 {candidate.gaps.front}/{candidate.gaps.back}；左/右 {candidate.gaps.left}/{candidate.gaps.right}；上/下 {candidate.gaps.top}/{candidate.gaps.bottom} mm。</p></div>}
  </div>
}

export function PackingScene({ candidate, className }: PackingSceneProps) {
  const [preset, setPreset] = useState<CameraPreset>('isometric')
  const [layerSelection, setLayerSelection] = useState<LayerSelection>('all')
  const [toggles, setToggles] = useState<SceneToggles>({ showCarton: true, showLabels: true, showArrows: true, showDimensions: true, showGaps: false, exploded: false })
  const webGlAvailable = useMemo(supportsWebGl, [])
  const layers = useMemo(() => Array.from(new Set(candidate.placements.map((placement) => placement.layerIndex))).sort((left, right) => left - right), [candidate.placements])
  const visiblePlacements = useMemo(() => layerSelection === 'all' ? candidate.placements : candidate.placements.filter((placement) => placement.layerIndex === layerSelection), [candidate.placements, layerSelection])
  const setToggle = (key: keyof SceneToggles) => setToggles((current) => ({ ...current, [key]: !current[key] }))
  const resetView = () => { setPreset('isometric'); setLayerSelection('all'); setToggles({ showCarton: true, showLabels: true, showArrows: true, showDimensions: true, showGaps: false, exploded: false }) }

  return <section className={`packing-scene ${className ?? ''}`} aria-label="三维包装示意图">
    <div className="scene-toolbar" aria-label="三维显示控制">
      <button type="button" aria-pressed={toggles.showCarton} onClick={() => setToggle('showCarton')}>纸箱</button>
      <button type="button" aria-pressed={toggles.showLabels} onClick={() => setToggle('showLabels')}>编号</button>
      <button type="button" aria-pressed={toggles.showArrows} onClick={() => setToggle('showArrows')}>箭头</button>
      <button type="button" aria-pressed={toggles.showDimensions} onClick={() => setToggle('showDimensions')}>尺寸</button>
      <button type="button" aria-pressed={toggles.showGaps} onClick={() => setToggle('showGaps')}>预留</button>
      <button type="button" aria-pressed={toggles.exploded} onClick={() => setToggle('exploded')}>爆炸视图</button>
      <button type="button" onClick={resetView}>重置视图</button>
      <button type="button" onClick={() => setPreset('top')}>俯视</button>
      <button type="button" onClick={() => setPreset('front')}>正视</button>
      <button type="button" onClick={() => setPreset('side')}>侧视</button>
      <label>显示层<select aria-label="显示层" value={layerSelection} onChange={(event) => setLayerSelection(event.target.value === 'all' ? 'all' : Number(event.target.value))}>
        <option value="all">显示全部（{layers.length} 层）</option>
        {layers.map((layerIndex) => <option key={layerIndex} value={layerIndex}>第 {layerIndex + 1} 层（{candidate.placements.filter((placement) => placement.layerIndex === layerIndex).length} 件）</option>)}
      </select></label>
    </div>
    <p className="scene-structure-notice">产品为参数化外观示意，非真实油箱 CAD；缓冲与纸箱结构均需工程验证。</p>
    {webGlAvailable ? <ThreePackingScene candidate={candidate} preset={preset} toggles={toggles} visiblePlacements={visiblePlacements} /> : <FallbackScene candidate={candidate} toggles={toggles} visiblePlacements={visiblePlacements} />}
    <small>默认 45° 等轴视图并自动适配；产品位置、数量和方向均来自 placements，爆炸与分层只改变渲染可见性和偏移。</small>
  </section>
}
