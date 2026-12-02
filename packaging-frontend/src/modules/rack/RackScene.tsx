import { Canvas, useThree } from '@react-three/fiber'
import { useContext, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Box3, InstancedMesh, Matrix4, Vector3, type Group, type Mesh } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { IllustrativeTankModel } from '../presentation/IllustrativeTankModel'
import { TankPhotoContext, TankPhotoPreviewContext } from '../presentation/TankPhotoContext'
import { supportsPresentationWebGL } from '../presentation/webglSupport'
import { SceneToolbar, frameMainPreview, useScenePreview } from '../presentation/SceneControls'
import { rackPlacement, type RackPlan } from './calculateRack'
import { RackDimensionOverlay, RackDimensionProjection } from './RackDimensionOverlay'
import { useLanguage } from '../../i18n/LanguageProvider'
import { fitRackTank, rackDimensionGuides, rackFrameLayout, type DimensionScope, type RackPoint } from './rackSceneGeometry'

type Vector = [number, number, number]
type Scale = (value: number) => number
const steel = '#5b7890'
export const rackPreviewLimit = 50_000

function SketchBeam({ points }: { points: number[] }) {
  const segment = useMemo(() => {
    const geometry = new LineSegmentsGeometry().setPositions(points)
    const material = new LineMaterial({ color: steel, linewidth: 2.5, transparent: true, depthWrite: false })
    return new LineSegments2(geometry, material)
  }, [points])
  useLayoutEffect(() => () => {
    segment.geometry.dispose()
    segment.material.dispose()
  }, [segment])
  return <primitive object={segment} renderOrder={2} />
}

function Beam({ start, size }: { start: Vector; size: Vector }) {
  const [x, y, z] = start
  const [length, height, width] = size
  if (size.some(value => value <= 0)) {
    const axes = size.flatMap((value, axis) => value > 0 ? [axis] : [])
    const [first, second] = axes
    if (first === undefined) return null
    const end = start.map((value, axis) => value + size[axis])
    if (second === undefined) return <SketchBeam points={[...start, ...end]} />
    const a = start.map((value, axis) => axis === first ? end[axis] : value)
    const b = start.map((value, axis) => axis === second ? end[axis] : value)
    return <SketchBeam points={[...start, ...a, ...a, ...end, ...end, ...b, ...b, ...start]} />
  }
  return <mesh position={[x + length / 2, y + height / 2, z + width / 2]}>
    <boxGeometry args={size} />
    <meshStandardMaterial color={steel} roughness={0.68} metalness={0.27} />
  </mesh>
}

export function RackFrame({ plan, scale, layer }: { plan: RackPlan; scale: Scale; layer?: number }) {
  const { structure, outer, inner } = plan
  const [length, height, width] = [outer.length, outer.height, outer.width].map(scale)
  const [innerLength, innerWidth] = [inner.length, inner.width].map(scale)
  const [front, left, base] = [structure.front, structure.left, structure.base].map(scale)
  const beamWidth = Math.min(innerLength, height, innerWidth) * 0.05
  const frame = rackFrameLayout(plan)
  const sideX = frame.ends.map(({ offset, thickness }) => ({ x: scale(offset), size: scale(thickness) }))
  const sideZ = frame.sides.map(({ offset, thickness }) => ({ z: scale(offset), size: scale(thickness) }))
  const platforms = frame.platforms.filter((_, index) => layer === undefined || index === layer)
    .map(({ bottom, top }) => ({ y: scale(bottom), thickness: scale(top - bottom) }))
  const radius = Math.min(base * 0.31, length * 0.065, width * 0.065)
  return <group>
    {sideX.flatMap(({ x, size: dx }, i) => sideZ.map(({ z, size: dz }, j) => (
      <Beam key={`post-${i}-${j}`} start={[x, base, z]} size={[dx, height - base, dz]} />
    )))}
    {platforms.map(({ y, thickness }, index) => <group key={index}>
      {sideX.map(({ x, size }, i) => <Beam key={`x-${i}`} start={[x, y, 0]} size={[size, thickness, width]} />)}
      {sideZ.map(({ z, size }, i) => <Beam key={`z-${i}`} start={[0, y, z]} size={[length, thickness, size]} />)}
      {[0.23, 0.5, 0.77].map(ratio => (
        <Beam key={ratio} start={[front + innerLength * ratio - beamWidth / 4, y, left]} size={[beamWidth / 2, thickness, innerWidth]} />
      ))}
    </group>)}
    {layer === undefined && radius > 0 && [radius * 1.35, length - radius * 1.35].flatMap((x, i) => (
      [radius, width - radius].map((z, j) => <group key={`wheel-${i}-${j}`} position={[x, 0, z]}>
        <mesh position={[0, radius, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[radius, radius, radius * 0.88, 20]} />
          <meshStandardMaterial color="#273540" roughness={0.91} />
        </mesh>
        <mesh position={[0, radius, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[radius * 0.55, radius * 0.55, radius, 16]} />
          <meshStandardMaterial color="#a0adba" metalness={0.35} />
        </mesh>
        <Beam start={[-radius * 0.45, radius, -radius * 0.38]} size={[radius * 0.9, base * 0.66 - radius, radius * 0.76]} />
      </group>)
    ))}
  </group>
}

export function RackTankModels({ plan, scale, layer }: { plan: RackPlan; scale: Scale; layer?: number }) {
  const photo = useContext(TankPhotoContext)
  const prototype = useRef<Group>(null)
  const output = useRef<Group>(null)
  const { invalidate } = useThree()
  const length = scale(plan.product.length)
  const height = scale(plan.product.height)
  const width = scale(plan.product.width)
  const rotated = plan.orientation === 90
  const originalLength = rotated ? width : length
  const originalWidth = rotated ? length : width
  const instanceCount = layer === undefined ? plan.quantity : plan.layers[layer].quantity

  useLayoutEffect(() => {
    const source = prototype.current
    const target = output.current
    if (!source || !target) return
    source.updateWorldMatrix(true, true)
    const inverse = source.matrixWorld.clone().invert()
    const bounds = new Box3()
    const vertex = new Vector3()
    const parts: { instances: InstancedMesh; matrix: Matrix4 }[] = []
    source.traverse(object => {
      const mesh = object as Mesh
      if (!mesh.isMesh) return
      const matrix = new Matrix4().multiplyMatrices(inverse, mesh.matrixWorld)
      if (!photo) {
        const positions = mesh.geometry.getAttribute('position')
        for (let index = 0; index < positions.count; index++) {
          bounds.expandByPoint(vertex.fromBufferAttribute(positions, index).applyMatrix4(matrix))
        }
      }
      parts.push({ instances: new InstancedMesh(mesh.geometry, mesh.material, instanceCount), matrix })
    })

    const fit = photo
      // The image model already fits the placement and is centered vertically.
      ? new Matrix4().makeRotationY(plan.orientation === 90 ? -Math.PI / 2 : 0).setPosition(0, height / 2, 0)
      : fitRackTank(bounds, [length, height, width], plan.orientation)
    for (const part of parts) part.matrix.premultiply(fit)

    const translation = new Matrix4()
    const transform = new Matrix4()
    let instance = 0
    plan.layers.forEach(({ quantity }, layerIndex) => {
      if (layer !== undefined && layerIndex !== layer) return
      for (let index = 0; index < quantity; index++) {
        const { x, y, z } = rackPlacement(plan, layerIndex, index)
        translation.makeTranslation(scale(x) + length / 2, scale(y), scale(z) + width / 2)
        for (const part of parts) {
          part.instances.setMatrixAt(instance, transform.multiplyMatrices(translation, part.matrix))
        }
        instance++
      }
    })
    for (const { instances } of parts) target.add(instances)
    invalidate()
    return () => {
      for (const { instances } of parts) {
        target.remove(instances)
        instances.dispose()
      }
    }
  }, [plan, scale, layer, instanceCount, length, height, width, invalidate, photo])

  const modelSize: Vector = [Math.max(originalLength, 0.01), Math.max(height, 0.01), Math.max(originalWidth, 0.01)]
  return <group>
    <group ref={prototype} visible={false}>
      <IllustrativeTankModel position={[0, 0, 0]} size={modelSize} variant="assembly" compact={plan.quantity > 96} />
    </group>
    <group ref={output} />
  </group>
}

function RackOrbit({ reset }: { reset: number }) {
  const photoPreview = useContext(TankPhotoPreviewContext)
  const { camera, gl, invalidate, scene, size } = useThree()
  useLayoutEffect(() => {
    const controls = new OrbitControls(camera, gl.domElement)
    const fit = Math.max(1, size.height / Math.max(size.width, 1))
    const focusY = -0.46
    controls.target.set(0, focusY, 0)
    if (photoPreview) camera.position.set(-2.5 * fit, 12.7 * fit + focusY, 5.9 * fit)
    else camera.position.set(-8.7 * fit, 4.9 * fit + focusY, 10.2 * fit)
    camera.lookAt(controls.target)
    frameMainPreview(camera, size.width, size.height, photoPreview ? scene : undefined)
    controls.enablePan = false
    controls.minDistance = 5
    controls.maxDistance = 32 * fit
    controls.maxPolarAngle = photoPreview ? Math.PI * 0.98 : Math.PI * 0.58
    controls.addEventListener('change', () => invalidate())
    controls.update()
    invalidate()
    return () => controls.dispose()
  }, [camera, gl, invalidate, reset, scene, size.height, size.width, photoPreview])
  return null
}

export function RackScene({ plan }: { plan: RackPlan }) {
  const { language } = useLanguage()
  const photoPreview = useContext(TankPhotoPreviewContext)
  const english = language === 'en'
  const [reset, setReset] = useState(0)
  const { expanded, toggleButton } = useScenePreview()
  const [dimensionScope, setDimensionScope] = useState<DimensionScope | 'none'>(photoPreview ? 'none' : 'outer')
  const [webGl] = useState(supportsPresentationWebGL)
  const overlay = useRef<SVGSVGElement>(null)
  const max = Math.max(plan.outer.length, plan.outer.width, plan.outer.height)
  const scale = useMemo(() => (value: number) => value / max * 5.4, [max])
  const guides = useMemo(() => dimensionScope === 'none' ? [] : rackDimensionGuides(plan, dimensionScope), [plan, dimensionScope])
  const center: RackPoint = [plan.outer.length / 2, plan.outer.height / 2, plan.outer.width / 2]
  const canRender = webGl && plan.quantity <= rackPreviewLimit
  const hasZeroStructure = Object.values(plan.structure).some(value => value === 0)

  const content = <section className={`rack-result-card rack-scene${expanded ? ' is-expanded' : ''}`}
    role={expanded ? 'dialog' : 'region'} aria-modal={expanded ? true : undefined}
    aria-label="料架三维示意" data-packaging-portal={expanded || undefined}>
    <header className="rack-scene-heading">
      <div><h2>料架三维示意</h2><p>{plan.layers.length} 层 · {plan.quantity} 件</p></div>
    </header>
    {canRender && <SceneToolbar display={
        <label>尺寸标注
          <select aria-label="尺寸标注" value={dimensionScope} onChange={event => setDimensionScope(event.target.value as typeof dimensionScope)}>
            <option value="outer">料架外尺寸</option>
            <option value="inner">料架内尺寸</option>
            <option value="tank">单件油箱</option>
            <option value="none">关闭</option>
          </select>
        </label>
    } operations={<>
      <button type="button" onClick={() => setReset(value => value + 1)}>重置视角</button>
      {toggleButton}
    </>} />}
    {canRender ? <div className="rack-stage">
      <div className="rack-stage-model" role="img" aria-label={`开放式料架，${plan.layers.length} 层，${plan.quantity} 件油箱示意模型`}>
        <Canvas camera={{ fov: 35, near: 0.1, far: 160 }} frameloop="demand" dpr={[1, 1.5]}>
          <color attach="background" args={['#edf3f9']} />
          <hemisphereLight args={['#ffffff', '#99aab8', 1.6]} />
          <directionalLight position={[-5, 9, 6]} intensity={2.3} />
          <directionalLight position={[6, 3, -5]} intensity={0.7} />
          <RackOrbit reset={reset} />
          {guides.length > 0 && <RackDimensionProjection guides={guides} overlay={overlay} center={center} scale={scale} />}
          <gridHelper args={[13, 26, '#c8d5df', '#e1e8ed']} position={[0, -scale(center[1]) - 0.02, 0]} />
          <group position={[-scale(center[0]), -scale(center[1]), -scale(center[2])]}>
            <RackFrame plan={plan} scale={scale} />
            <RackTankModels plan={plan} scale={scale} />
          </group>
        </Canvas>
      </div>
      {guides.length > 0 && <RackDimensionOverlay guides={guides} overlay={overlay} english={english} />}
    </div> : <div className="rack-stage-fallback">
      <p>{webGl ? '产品数量超过 50,000 件，当前显示分层装载明细。' : '当前环境无法使用 WebGL 2。'}</p>
      <strong>各层件数（自下而上）</strong>
      <p>{plan.layers.map(layer => layer.quantity).join(' + ')} 件</p>
    </div>}
    <div className="rack-scene-caption">
      <span className="rack-legend">框架与层架</span><span className="rack-legend product">油箱示意模型</span>
      {canRender && <span className="rack-scene-gesture">拖动旋转 · 滚轮缩放</span>}
    </div>
    <p>油箱最大外廓和料架占用按计算尺寸绘制。油箱曲面、接头形状及脚轮样式为示意。{hasZeroStructure && canRender && '零占用结构以线框示意。'}</p>
  </section>
  return expanded ? createPortal(content, document.body) : content
}
