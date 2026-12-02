import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ACESFilmicToneMapping, PCFSoftShadowMap, PMREMGenerator } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { IllustrativeTankModel } from './IllustrativeTankModel'
import { TankPhotoPreviewContext } from './TankPhotoContext'
import type { PresentationSpec } from './presentationSpec'
import { supportsPresentationWebGL } from './webglSupport'
import { frontCameraDistance } from './frontCamera'
import { SceneToolbar, frameMainPreview, useScenePreview } from './SceneControls'

type Props = { spec: PresentationSpec; view?: 'main' | 'front' }
type Size = [number, number, number]
type DisplayMode = 'cutaway' | 'exterior' | 'internal'

function Solid({ position, size, color, opacity = 1 }: { position: Size; size: Size; color: string; opacity?: number }) {
  return <mesh position={position} castShadow receiveShadow><boxGeometry args={size} /><meshStandardMaterial color={color} roughness={0.83} metalness={0} transparent={opacity < 1} opacity={opacity} /></mesh>
}

function CameraRig({ distance, focusY, reset, view, width, depth }: { distance: number; focusY: number; reset: number; view: 'main' | 'front'; width: number; depth: number }) {
  const photoPreview = useContext(TankPhotoPreviewContext)
  const { camera, gl, invalidate, size, scene } = useThree()
  const controls = useRef<OrbitControls | null>(null)
  useEffect(() => {
    if (view === 'front') {
      const fittedDistance = frontCameraDistance(distance, width, depth, size.width / Math.max(size.height, 1), 36)
      camera.position.set(0, focusY + fittedDistance * 0.035, fittedDistance)
      camera.lookAt(0, focusY, 0)
      invalidate()
      return
    }
    const orbit = new OrbitControls(camera, gl.domElement)
    orbit.enableDamping = true
    orbit.dampingFactor = 0.08
    orbit.enablePan = false
    orbit.minDistance = distance * 0.65
    orbit.maxDistance = distance * 2.2
    orbit.maxPolarAngle = photoPreview ? Math.PI * 0.98 : Math.PI * 0.83
    orbit.target.set(0, focusY, 0)
    if (photoPreview) camera.position.set(-distance * 0.38, focusY + distance * 0.96, distance * 0.85)
    else camera.position.set(-distance * 0.44, focusY + distance * 0.44, distance * 1.05)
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

function ThreeCarton({ spec, mode, labels, reset, view }: { spec: PresentationSpec; mode: DisplayMode; labels: boolean; reset: number; view: 'main' | 'front' }) {
  const outer = spec.outerDimensions
  const inner = spec.innerDimensions ?? outer
  const scale = 6 / Math.max(outer.length, outer.width, outer.height, 1)
  const length = outer.length * scale
  const width = outer.width * scale
  const height = outer.height * scale
  const wallX = Math.max(0.045, (outer.length - inner.length) * scale / 2)
  const wallZ = Math.max(0.045, (outer.width - inner.width) * scale / 2)
  const floor = Math.max(0.045, (outer.height - inner.height) * scale * (spec.kind === 'assembly' ? 0.5 : 1))
  const tallCarton = height > Math.max(length, width) * 1.4
  const distance = Math.max(8, Math.hypot(length, width, height) * 1.18) * (tallCarton ? 1.22 : 1)
  const cameraDistance = view === 'front' && tallCarton ? distance * 1.33 : distance
  const paper = '#bc9568'
  const paperLight = '#d3ad7b'
  return <div className={`final-carton-stage final-carton-stage--${view}`}>
    <Canvas camera={{ position: [-7, 6, 9], fov: 36, near: 0.1, far: 100 }} frameloop="demand" shadows dpr={[1, 1.5]} onCreated={({ gl }) => { gl.toneMapping = ACESFilmicToneMapping; gl.toneMappingExposure = 1.15; gl.shadowMap.type = PCFSoftShadowMap }}>
      <color attach="background" args={[view === 'main' ? '#edf3f9' : '#f3f5f7']} />
      <ambientLight intensity={0.25} />
      <hemisphereLight args={['#ffffff', '#a5aeba', 0.62]} />
      <directionalLight position={[-5, 11, 9]} intensity={2.0} castShadow shadow-mapSize={[1024, 1024]} shadow-bias={-0.00015} shadow-normalBias={0.02} />
      <directionalLight position={[6, 7, -5]} intensity={0.47} />
      <StudioEnvironment />
      <CameraRig distance={cameraDistance} focusY={height * 0.48} reset={reset} view={view} width={length} depth={width} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.025, 0]} receiveShadow><planeGeometry args={[18, 16]} /><shadowMaterial opacity={0.18} /></mesh>
      <Solid position={[0, floor / 2, 0]} size={[length, floor, width]} color={paper} />
      {mode !== 'internal' && <Solid position={[0, height / 2, -width / 2 + wallZ / 2]} size={[length, height, wallZ]} color={paper} />}
      {mode === 'exterior' ? <>
        <Solid position={[0, height / 2, width / 2 - wallZ / 2]} size={[length, height, wallZ]} color={paperLight} />
        {[-1, 1].map((side) => <Solid key={side} position={[side * (length / 2 - wallX / 2), height / 2, 0]} size={[wallX, height, width]} color={paperLight} />)}
        {spec.kind === 'assembly' && <><Solid position={[0, height - Math.max(floor, 0.06) / 2, 0]} size={[length, Math.max(floor, 0.06), width]} color="#d7b784" /><Solid position={[0, height + 0.006, 0]} size={[length * 0.92, 0.012, 0.015]} color="#9d714b" /></>}
      </> : mode === 'cutaway' && <>
        <Solid position={[length / 2 - wallX / 2, height / 2, 0]} size={[wallX, height, width]} color={paperLight} />
        <Solid position={[-length / 2 + wallX / 2, height / 2, 0]} size={[wallX, height, width]} color={paperLight} />
        <group position={[0, height, -width / 2]} rotation={[0.42, 0, 0]}>
          <Solid position={[0, 0, -width * 0.14]} size={[length * 0.97, Math.max(0.035, wallZ * 0.65), width * 0.28]} color="#d4ad79" />
        </group>
        {[-1, 1].map((side) => <group key={side} position={[side * length / 2, height, 0]} rotation={[0, 0, side * 0.32]}>
          <Solid position={[side * length * 0.095, 0, 0]} size={[length * 0.19, Math.max(0.035, wallX * 0.65), width * 0.92]} color="#d8b887" />
        </group>)}
      </>}
      {mode !== 'exterior' && <>
        {spec.dividers.map((item) => <Solid key={item.id} position={[0, item.y * scale, 0]} size={[inner.length * scale, Math.max(0.035, height * 0.012), inner.width * scale]} color="#9da6aa" opacity={0.72} />)}
        {spec.placements.map((item) => {
          const position: Size = [(item.x + item.length / 2 - outer.length / 2) * scale, (item.y + item.height / 2) * scale, (item.z + item.width / 2 - outer.width / 2) * scale]
          const size: Size = [item.length * scale, item.height * scale, item.width * scale]
          return <IllustrativeTankModel key={item.id} position={position} size={size} orientation={item.orientation} variant={spec.kind === 'assembly' ? 'assembly' : 'shell'} />
        })}
      </>}
    </Canvas>
    {labels && view === 'main' && <div className="final-carton-callouts" aria-hidden="true">{mode !== 'internal' && <span className="callout callout-box">纸箱箱身</span>}{mode !== 'exterior' && <span className="callout callout-product">产品 {spec.placements.length} 件</span>}{mode !== 'exterior' && spec.dividers.length > 0 && <span className="callout callout-divider">层间支撑示意</span>}</div>}
  </div>
}

export function CartonPresentationScene({ spec, view = 'main' }: Props) {
  const photoPreview = useContext(TankPhotoPreviewContext)
  const [mode, setMode] = useState<DisplayMode>('cutaway')
  const [labels, setLabels] = useState(!photoPreview)
  const [reset, setReset] = useState(0)
  const { expanded, toggleButton } = useScenePreview()
  const webGl = useMemo(supportsPresentationWebGL, [])
  if (view === 'front') return <div className="final-front-scene" role="img" aria-label={`${spec.title}正面三维视图`}>
    {webGl ? <ThreeCarton spec={spec} mode="cutaway" labels={false} reset={0} view="front" /> : <div className="final-carton-fallback" data-testid="carton-front-fallback"><p>当前环境不支持 WebGL，显示正面布局文字示意。</p>{spec.placements.map((item, index) => <span key={item.id} data-testid="front-scene-product">产品 #{index + 1} · 第 {item.layerIndex + 1} 层</span>)}</div>}
  </div>
  const content = <section className={`final-carton-scene${expanded ? ' is-expanded' : ''}`} role={expanded ? 'dialog' : 'region'} aria-modal={expanded ? true : undefined} aria-label={`${spec.title}三维示意`} data-packaging-portal={expanded || undefined}>
    <div className="board-box-scene-heading"><div><h2>{spec.title}三维结构图</h2><p>{spec.layerCount} 层 · {spec.placements.length} 件</p></div><span>拖动旋转 · 滚轮缩放</span></div>
    <SceneToolbar display={<>
      <button type="button" aria-pressed={mode === 'exterior'} onClick={() => setMode(value => value === 'exterior' ? 'cutaway' : 'exterior')}>成品外观</button>
      <button type="button" aria-pressed={mode === 'internal'} onClick={() => setMode(value => value === 'internal' ? 'cutaway' : 'internal')}>内部显示</button>
      <button type="button" aria-pressed={labels} onClick={() => setLabels(value => !value)}>标注</button>
    </>} operations={<>
      <button type="button" onClick={() => setReset(value => value + 1)}>重置视角</button>
      {toggleButton}
    </>} />
    <p className="scene-structure-notice">{mode === 'exterior' ? spec.kind === 'shell' ? '无盖箱身外观；箱盖待确认' : '闭合纸箱外观示意；内部支撑待确认' : mode === 'internal' ? '内部显示隐藏箱板；产品摆放取自当前候选，缓冲结构待确认。' : '剖视仅隐藏正面箱板，左右侧板完整显示；产品外形与缓冲待工程确认。'}</p>
    {webGl ? <ThreeCarton spec={spec} mode={mode} labels={labels} reset={reset} view="main" /> : <div className="final-carton-fallback" data-testid="carton-scene-fallback"><p>当前环境不支持 WebGL，显示包装结构文字示意。</p><strong>{mode === 'exterior' ? spec.kind === 'shell' ? '纸箱箱身外观' : '封闭纸箱外观' : mode === 'internal' ? '产品内部显示' : '纸箱内部剖视'}</strong>{mode !== 'exterior' && spec.placements.map((item, index) => <span key={item.id} data-testid="carton-scene-product">产品 #{index + 1} · 第 {item.layerIndex + 1} 层</span>)}</div>}
  </section>
  return expanded ? createPortal(content, document.body) : content
}
