import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useContext, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { ACESFilmicToneMapping, PCFSoftShadowMap, PMREMGenerator, Vector3 } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { BoardBoxCandidate, BoardBoxPartition } from '../domain/types'
import { resolvedBoardBoxInnerFootprint } from '../domain/resolvedInnerFootprint'
import { IllustrativeTankModel } from '../../presentation/IllustrativeTankModel'
import { planarTankOrientation } from '../../../components/TankPlacementThumbnail'
import { TankPhotoPreviewContext } from '../../presentation/TankPhotoContext'
import { supportsPresentationWebGL } from '../../presentation/webglSupport'
import { frontCameraDistance } from '../../presentation/frontCamera'
import { SceneToolbar, frameMainPreview, useScenePreview } from '../../presentation/SceneControls'

type Props = { candidate: BoardBoxCandidate; view?: 'main' | 'front' }

type SceneGeometry = {
  baseHeight: number
  shellFootprint: { length: number; width: number }
  innerFootprint: { length: number; width: number }
  innerOffset: { length: number; width: number }
  products: Array<{ id: string; layerIndex: number; orientation: 0 | 90; position: [number, number, number]; size: [number, number, number] }>
  horizontalBoards: Array<{ id: string; position: [number, number, number]; size: [number, number, number]; conceptual: boolean }>
}

function Box({ position, size, color, metalness = 0, roughness = 0.82 }: { position: [number, number, number]; size: [number, number, number]; color: string; metalness?: number; roughness?: number }) {
  return <mesh position={position} castShadow receiveShadow><boxGeometry args={size} /><meshStandardMaterial color={color} metalness={metalness} roughness={roughness} /></mesh>
}

/** Converts candidate-local placement coordinates into a centered outer-shell scene coordinate system (millimetres). */
export function boardBoxSceneGeometry(candidate: BoardBoxCandidate): SceneGeometry {
  const shellFootprint = candidate.standard.outerFootprint
  const innerFootprint = resolvedBoardBoxInnerFootprint(candidate)
  const innerOffset = { length: (shellFootprint.length - innerFootprint.length) / 2, width: (shellFootprint.width - innerFootprint.width) / 2 }
  const baseHeight = candidate.palletBaseHeight
  return {
    baseHeight,
    shellFootprint,
    innerFootprint,
    innerOffset,
    products: candidate.placements.map((item) => ({
      id: item.id,
      layerIndex: item.layerIndex,
      orientation: item.orientation,
      position: [innerOffset.length + item.position.length + item.dimensions.length / 2 - shellFootprint.length / 2, baseHeight + item.position.height + item.dimensions.height / 2, innerOffset.width + item.position.width + item.dimensions.width / 2 - shellFootprint.width / 2],
      size: [item.dimensions.length, item.dimensions.height, item.dimensions.width],
    })),
    horizontalBoards: candidate.partitions.filter((item) => item.kind === 'horizontal-board').map((item) => {
      const lowerTop = Math.max(0, ...candidate.placements.filter((placement) => placement.layerIndex === item.layerIndex).map((placement) => placement.position.height + placement.dimensions.height))
      const upperBottom = Math.min(...candidate.placements.filter((placement) => placement.layerIndex === (item.layerIndex ?? 0) + 1).map((placement) => placement.position.height))
      const availableThickness = Number.isFinite(upperBottom) ? Math.max(1, upperBottom - lowerTop) : Math.max(1, item.thickness ?? 8)
      const actualThickness = item.dimensions?.height ?? item.thickness ?? 0
      const conceptual = actualThickness <= 0
      // This thickness is visual-only. The candidate's zero thickness remains unchanged in the engine.
      const shownThickness = conceptual ? Math.min(8, availableThickness) : Math.min(actualThickness, availableThickness)
      const footprint = item.footprint ?? innerFootprint
      return {
        id: item.id,
        // The board's center remains on its candidate bearing plane, so a conceptual display slab does not alter layout math.
        position: [innerOffset.length + item.position.length + footprint.length / 2 - shellFootprint.length / 2, baseHeight + item.position.height, innerOffset.width + item.position.width + footprint.width / 2 - shellFootprint.width / 2] as [number, number, number],
        size: [footprint.length, shownThickness, footprint.width] as [number, number, number],
        conceptual,
      }
    }),
  }
}

function partitionBox(partition: BoardBoxPartition, scale: number, geometry: SceneGeometry, baseHeight: number) {
  const { innerFootprint: inner, innerOffset, shellFootprint: shell } = geometry
  const shownThickness = Math.max(partition.thickness ?? partition.dimensions?.height ?? 0, 5)
  if (partition.kind === 'horizontal-board') {
    const footprint = partition.footprint ?? { length: inner.length, width: inner.width }
    return { position: [(innerOffset.length + partition.position.length + footprint.length / 2 - shell.length / 2) * scale, (baseHeight + partition.position.height) * scale, (innerOffset.width + partition.position.width + footprint.width / 2 - shell.width / 2) * scale] as [number, number, number], size: [footprint.length * scale, shownThickness * scale, footprint.width * scale] as [number, number, number] }
  }
  if (partition.kind === 'vertical-A') return { position: [(innerOffset.length + partition.position.length + shownThickness / 2 - shell.length / 2) * scale, (baseHeight + partition.position.height + (partition.panelHeight ?? 0) / 2) * scale, (innerOffset.width + partition.position.width + (partition.spanLength ?? inner.width) / 2 - shell.width / 2) * scale] as [number, number, number], size: [shownThickness * scale, (partition.panelHeight ?? 0) * scale, (partition.spanLength ?? inner.width) * scale] as [number, number, number] }
  return { position: [(innerOffset.length + partition.position.length + (partition.spanLength ?? inner.length) / 2 - shell.length / 2) * scale, (baseHeight + partition.position.height + (partition.panelHeight ?? 0) / 2) * scale, (innerOffset.width + partition.position.width + shownThickness / 2 - shell.width / 2) * scale] as [number, number, number], size: [(partition.spanLength ?? inner.length) * scale, (partition.panelHeight ?? 0) * scale, shownThickness * scale] as [number, number, number] }
}

type Callout = { key: string; label: string; anchor: [number, number, number]; slot: [number, number] }

function CameraRig({ distance, focusY, reset, view, width, depth }: { distance: number; focusY: number; reset: number; view: 'main' | 'front'; width: number; depth: number }) {
  const photoPreview = useContext(TankPhotoPreviewContext)
  const { camera, gl, invalidate, size, scene } = useThree()
  const controls = useRef<OrbitControls | null>(null)
  useEffect(() => {
    if (view === 'front') {
      const fittedDistance = frontCameraDistance(distance, width, depth, size.width / Math.max(size.height, 1), 37)
      camera.position.set(0, focusY + fittedDistance * 0.025, fittedDistance)
      camera.lookAt(0, focusY, 0)
      invalidate()
      return
    }
    const orbit = new OrbitControls(camera, gl.domElement)
    orbit.enableDamping = true
    orbit.dampingFactor = 0.08
    orbit.enablePan = false
    orbit.minDistance = distance * 0.65
    orbit.maxDistance = distance * 2.1
    orbit.minPolarAngle = 0.2
    orbit.maxPolarAngle = photoPreview ? Math.PI * 0.98 : Math.PI * 0.78
    orbit.target.set(0, focusY, 0)
    if (photoPreview) camera.position.set(-distance * 0.38, focusY + distance * 0.96, distance * 0.95)
    else camera.position.set(-distance * 0.44, focusY + distance * 0.48, distance * 1.12)
    camera.lookAt(0, focusY, 0)
    frameMainPreview(camera, size.width, size.height, scene)
    orbit.addEventListener('change', () => invalidate())
    orbit.update()
    invalidate()
    controls.current = orbit
    return () => { orbit.dispose(); controls.current = null }
  }, [camera, distance, focusY, gl, invalidate, reset, scene, view, width, depth, size.width, size.height, photoPreview])
  useFrame(() => controls.current?.update())
  return null
}

function StudioEnvironment() {
  const { gl, scene, invalidate } = useThree()
  useEffect(() => {
    const room = new RoomEnvironment()
    const generator = new PMREMGenerator(gl)
    const target = generator.fromScene(room)
    scene.environment = target.texture
    scene.environmentIntensity = 0.32
    invalidate()
    return () => { scene.environment = null; scene.environmentIntensity = 1; target.dispose(); generator.dispose(); room.dispose() }
  }, [gl, scene, invalidate])
  return null
}

function CalloutProjector({ callouts, overlay }: { callouts: Callout[]; overlay: RefObject<HTMLDivElement> }) {
  const { camera } = useThree()
  const point = useMemo(() => new Vector3(), [])
  useFrame(() => {
    for (const callout of callouts) {
      const group = overlay.current?.querySelector<SVGGElement>(`[data-callout="${callout.key}"]`)
      if (!group) continue
      point.set(...callout.anchor).project(camera)
      const visible = point.x >= -1 && point.x <= 1 && point.y >= -1 && point.y <= 1 && point.z >= -1 && point.z <= 1
      group.style.visibility = visible ? 'visible' : 'hidden'
      const label = overlay.current?.querySelector<HTMLElement>(`[data-callout-label="${callout.key}"]`)
      if (label) label.style.visibility = visible ? 'visible' : 'hidden'
      const x = (point.x + 1) * 50
      const y = (1 - point.y) * 50
      group.querySelector('line')?.setAttribute('x2', String(x))
      group.querySelector('line')?.setAttribute('y2', String(y))
      group.querySelector('circle')?.setAttribute('cx', String(x))
      group.querySelector('circle')?.setAttribute('cy', String(y))
    }
  })
  return null
}

function sceneCallouts(geometry: SceneGeometry, baseHeight: number, shellHeight: number, scale: number): Callout[] {
  const length = geometry.shellFootprint.length * scale
  const width = geometry.shellFootprint.width * scale
  const base = baseHeight * scale
  const layers = [...new Set(geometry.products.map((product) => product.layerIndex))].sort((a, b) => a - b)
  const callouts: Callout[] = [
    { key: 'wall', label: '围板箱', anchor: [0, base + shellHeight * scale * 0.9, -width * 0.5], slot: [84, 12] },
    { key: 'base', label: '托盘底座', anchor: [length * 0.25, base * 0.36, width * 0.5], slot: [85, 89] },
    { key: 'lid', label: '上盖（示意）', anchor: [0, base + shellHeight * scale + width * 0.5 * Math.sin(0.58), -width * 0.5 - width * 0.5 * Math.cos(0.58)], slot: [17, 11] },
  ]
  const layerLabel = (layerIndex: number, slot: [number, number], key: string) => {
    const products = geometry.products.filter((product) => product.layerIndex === layerIndex)
    if (!products.length) return
    const meanX = products.reduce((sum, product) => sum + product.position[0], 0) / products.length
    const meanY = products.reduce((sum, product) => sum + product.position[1], 0) / products.length
    const meanZ = products.reduce((sum, product) => sum + product.position[2], 0) / products.length
    const label = layers.length === 2 ? `${key === 'upper' ? '上层' : '下层'}${products.length}件` : `第${layerIndex + 1}层 ${products.length}件`
    callouts.push({ key, label, anchor: [meanX * scale, (meanY + products[0].size[1] * 0.32) * scale, meanZ * scale], slot })
  }
  if (layers.length > 1) layerLabel(layers[layers.length - 1], [49, 9], 'upper')
  layerLabel(layers[0], [49, 88], 'lower')
  const separator = geometry.horizontalBoards[0]
  if (separator) callouts.push({ key: 'divider', label: '内衬/隔层', anchor: [separator.position[0] * scale, separator.position[1] * scale, (separator.position[2] + separator.size[2] * 0.5) * scale], slot: [85, 52] })
  return callouts
}

function ThreeScene({ candidate, internal, exterior, labels, reset, view }: { candidate: BoardBoxCandidate; internal: boolean; exterior: boolean; labels: boolean; reset: number; view: 'main' | 'front' }) {
  const geometry = useMemo(() => boardBoxSceneGeometry(candidate), [candidate])
  const { shellFootprint: shell } = geometry
  const scale = 6 / Math.max(shell.length, shell.width, candidate.outerDimensions.height, 1)
  const length = shell.length * scale
  const width = shell.width * scale
  const baseHeight = candidate.palletBaseHeight
  const base = baseHeight * scale
  const shellHeight = candidate.outerDimensions.height - baseHeight
  const wallHeight = shellHeight * scale
  const wallThickness = Math.max(0.075, (shell.length - geometry.innerFootprint.length) * scale / 2)
  const distance = Math.max(8, Math.hypot(length, width, candidate.outerDimensions.height * scale) * 1.57)
  const overlay = useRef<HTMLDivElement>(null)
  const callouts = useMemo(() => sceneCallouts(geometry, baseHeight, shellHeight, scale).filter((callout) => exterior ? callout.key === 'wall' || callout.key === 'base' : !internal || callout.key !== 'wall' && callout.key !== 'lid'), [geometry, baseHeight, shellHeight, scale, internal, exterior])
  return <div className={`board-box-render-stage board-box-render-stage--${view}`}>
    <Canvas camera={{ position: [-7, 6, 9], fov: 37, near: 0.1, far: 100 }} frameloop="demand" shadows dpr={[1, 1.5]} onCreated={({ gl }) => { gl.toneMapping = ACESFilmicToneMapping; gl.toneMappingExposure = 1.12; gl.shadowMap.type = PCFSoftShadowMap }}>
      <color attach="background" args={[view === 'main' ? '#edf3f9' : '#f4f5f5']} />
      <ambientLight intensity={0.23} />
      <hemisphereLight args={['#ffffff', '#a0a5aa', 0.58]} />
      <directionalLight position={[-5, 11, 9]} intensity={2.0} castShadow shadow-mapSize={[1024, 1024]} shadow-bias={-0.00015} shadow-normalBias={0.02} />
      <directionalLight position={[6, 7, -5]} intensity={0.46} />
      <StudioEnvironment />
      <CameraRig distance={distance} focusY={(base + wallHeight) * 0.57} reset={reset} view={view} width={length} depth={width} />
      {labels && <CalloutProjector callouts={callouts} overlay={overlay} />}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.025, 0]} receiveShadow><planeGeometry args={[18, 16]} /><shadowMaterial opacity={0.2} /></mesh>
      <Box position={[0, base * 0.84, 0]} size={[length, base * 0.32, width]} color="#535c65" metalness={0.15} roughness={0.68} />
      {[-0.36, 0, 0.36].map((x) => <Box key={x} position={[length * x, base * 0.32, 0]} size={[length * 0.19, base * 0.64, width * 0.95]} color="#333b43" metalness={0.1} roughness={0.72} />)}
      {exterior ? <>
        <Box position={[0, base + wallHeight / 2, -width / 2 + wallThickness / 2]} size={[length, wallHeight, wallThickness]} color="#86929c" metalness={0.18} roughness={0.7} />
        <Box position={[0, base + wallHeight / 2, width / 2 - wallThickness / 2]} size={[length, wallHeight, wallThickness]} color="#929da6" metalness={0.18} roughness={0.7} />
        {[-1, 1].map((side) => <Box key={side} position={[side * (length / 2 - wallThickness / 2), base + wallHeight / 2, 0]} size={[wallThickness, wallHeight, width]} color="#87939d" metalness={0.18} roughness={0.7} />)}
        <Box position={[0, base + wallHeight - wallThickness * 0.38, 0]} size={[length * 1.015, wallThickness * 0.76, width * 1.015]} color="#636e78" metalness={0.2} roughness={0.72} />
      </> : !internal && <>
        <Box position={[0, base + wallHeight / 2, -width / 2 + wallThickness / 2]} size={[length, wallHeight, wallThickness]} color="#86929c" metalness={0.18} roughness={0.7} />
        {[-1, 1].map((side) => <Box key={side} position={[side * (length / 2 - wallThickness / 2), base + wallHeight / 2, 0]} size={[wallThickness, wallHeight, width]} color="#8d99a3" metalness={0.18} roughness={0.7} />)}
        {[-1, 1].flatMap((x) => [-1, 1].map((z) => <Box key={`${x}-${z}`} position={[x * (length / 2 - wallThickness / 2), base + wallHeight / 2, z * (width / 2 - wallThickness / 2)]} size={[wallThickness * 1.45, wallHeight * 1.015, wallThickness * 1.45]} color="#414b54" metalness={0.22} roughness={0.62} />))}
        {[-0.25, 0.25].map((x) => <Box key={x} position={[length * x, base + wallHeight / 2, -width / 2 + wallThickness + 0.008]} size={[0.018, wallHeight * 0.96, 0.014]} color="#64717d" />)}
        <group position={[0, base + wallHeight + wallThickness * 0.3, -width / 2]} rotation={[0.58, 0, 0]}>
          <Box position={[0, 0, -width / 2]} size={[length * 1.02, Math.max(wallThickness * 0.7, 0.07), width * 1.02]} color="#343c43" metalness={0.16} roughness={0.73} />
          {[-0.34, 0, 0.34].map((x) => <Box key={x} position={[length * x, -wallThickness * 0.4, -width / 2]} size={[Math.max(wallThickness * 0.46, 0.04), Math.max(wallThickness * 0.8, 0.08), width * 0.95]} color="#4b555d" metalness={0.12} roughness={0.7} />)}
        </group>
      </>}
      {!exterior && geometry.horizontalBoards.map((board) => <Box key={board.id} position={board.position.map((value) => value * scale) as [number, number, number]} size={board.size.map((value) => value * scale) as [number, number, number]} color="#91999c" roughness={0.94} />)}
      {!exterior && candidate.partitions.filter((item) => item.kind === 'vertical-A' || item.kind === 'vertical-B').map((item) => { const board = partitionBox(item, scale, geometry, baseHeight); return <Box key={item.id} position={board.position} size={board.size} color="#979da0" roughness={0.93} /> })}
      {!exterior && geometry.products.map((product) => {
        const position = product.position.map((value) => value * scale) as [number, number, number]
        const size = product.size.map((value) => value * scale) as [number, number, number]
        return <IllustrativeTankModel key={product.id} position={position} orientation={planarTankOrientation(product.orientation)} size={size} />
      })}
    </Canvas>
    {labels && <div className="board-box-callout-overlay" ref={overlay} aria-label="三维结构标注">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">{callouts.map((callout) => <g key={callout.key} data-callout={callout.key}><line x1={callout.slot[0]} y1={callout.slot[1]} x2={callout.slot[0]} y2={callout.slot[1]} /><circle cx={callout.slot[0]} cy={callout.slot[1]} r="0.55" /></g>)}</svg>
      {callouts.map((callout) => <span key={callout.key} data-callout-label={callout.key} className="board-box-callout-label" style={{ left: `${callout.slot[0]}%`, top: `${callout.slot[1]}%` }}>{callout.label}</span>)}
    </div>}
  </div>
}

function FallbackScene({ candidate, internal, exterior }: { candidate: BoardBoxCandidate; internal: boolean; exterior: boolean }) {
  return <div className="board-box-scene-fallback" data-testid="board-box-scene-fallback" data-pallet-base-height={candidate.palletBaseHeight} data-product-count={candidate.placements.length} data-device-count="0"><p>当前环境不支持 WebGL，显示当前候选的参数化结构示意。</p><i data-testid="board-box-scene-base">托盘底座 {candidate.palletBaseHeight} mm</i>{(!internal || exterior) && <><i data-testid="board-box-scene-panels">围板</i><i data-testid="board-box-scene-lid">顶盖</i></>}{!exterior && candidate.placements.map((item) => <span key={item.id} data-testid="board-box-scene-product">产品 #{item.productIndex + 1} · {item.orientation}° · 第 {item.layerIndex + 1} 层</span>)}{!exterior && candidate.partitions.filter((item) => item.kind === 'horizontal-board').map((item) => <b key={item.id} data-testid="board-box-horizontal-board">水平隔板 {item.id}{(item.dimensions?.height ?? item.thickness ?? 0) <= 0 ? ' · 厚度待确认的水平层板示意' : ''}</b>)}{!exterior && candidate.partitions.filter((item) => item.kind === 'vertical-A' || item.kind === 'vertical-B').map((item) => <b key={item.id} data-testid="board-box-vertical-board">竖向隔板 {item.id}</b>)}</div>
}

/** Independent R3F scene. It deliberately does not import or share the shell-carton PackingScene. */
export function BoardBoxScene({ candidate, view = 'main' }: Props) {
  const photoPreview = useContext(TankPhotoPreviewContext)
  const [internal, setInternal] = useState(false)
  const [exterior, setExterior] = useState(false)
  const [labels, setLabels] = useState(!photoPreview)
  const [reset, setReset] = useState(0)
  const { expanded, toggleButton } = useScenePreview()
  const webGl = useMemo(supportsPresentationWebGL, [])
  const layers = new Set(candidate.placements.map((placement) => placement.layerIndex)).size
  if (view === 'front') return <div className="board-box-front-scene" role="img" aria-label="围板箱正面三维视图">
    {webGl ? <ThreeScene candidate={candidate} internal={false} exterior={false} labels={false} reset={0} view="front" /> : <FallbackScene candidate={candidate} internal={false} exterior={false} />}
  </div>
  const content = <section className={`board-box-scene${expanded ? ' is-expanded' : ''}`} role={expanded ? 'dialog' : 'region'} aria-modal={expanded ? true : undefined} aria-label="围板箱三维示意" data-pallet-base-height={candidate.palletBaseHeight} data-product-count={candidate.placements.length} data-device-count="0" data-packaging-portal={expanded || undefined}>
    <div className="board-box-scene-heading"><div><h2>围板箱三维结构图</h2><p>{layers} 层 · {candidate.placements.length} 件</p></div><span>拖动旋转 · 滚轮缩放</span></div>
    <SceneToolbar display={<>
      <button type="button" aria-pressed={exterior} onClick={() => { setExterior(value => !value); setInternal(false) }}>成品外观</button>
      <button type="button" aria-pressed={internal} onClick={() => { setInternal(value => !value); setExterior(false) }}>内部显示</button>
      <button type="button" aria-pressed={labels} onClick={() => setLabels(value => !value)}>标注</button>
    </>} operations={<>
      <button type="button" onClick={() => setReset(value => value + 1)}>重置视角</button>
      {toggleButton}
    </>} />
    <p className="scene-structure-notice">{exterior ? '成品外观示意；顶盖固定与防护仍需工程验证。' : internal ? '内部显示隐藏围板；装载位置、数量与隔板来自当前候选。' : '剖视仅隐藏正面围板，左右围板完整显示；产品外形与缓冲防护仍需工程验证。'}</p>
    {webGl ? <ThreeScene candidate={candidate} internal={internal} exterior={exterior} labels={labels} reset={reset} view="main" /> : <FallbackScene candidate={candidate} internal={internal} exterior={exterior} />}
  </section>
  return expanded ? createPortal(content, document.body) : content
}
