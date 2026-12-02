import { Canvas, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { ACESFilmicToneMapping, BoxGeometry, EdgesGeometry, OrthographicCamera } from 'three'
import { IllustrativeTankModel } from './IllustrativeTankModel'
import type { PresentationPlacement, PresentationSpec } from './presentationSpec'
import { supportsPresentationWebGL } from './webglSupport'

export type Direction = 'front' | 'side' | 'top'
type Size = [number, number, number]

export function ViewCamera({ direction, length, width, height }: { direction: Direction; length: number; width: number; height: number }) {
  const { camera, size, invalidate } = useThree()
  useLayoutEffect(() => {
    const orthographic = camera as OrthographicCamera
    const horizontal = direction === 'side' ? width : length
    const vertical = direction === 'top' ? width : height
    orthographic.zoom = Math.min(size.width / Math.max(horizontal * 1.2, 0.01), size.height / Math.max(vertical * 1.2, 0.01))
    orthographic.up.set(0, direction === 'top' ? 0 : 1, direction === 'top' ? -1 : 0)
    if (direction === 'top') orthographic.position.set(0, height / 2 + 20, 0)
    else if (direction === 'side') orthographic.position.set(20, height / 2, 0)
    else orthographic.position.set(0, height / 2, 20)
    orthographic.lookAt(0, height / 2, 0)
    orthographic.updateProjectionMatrix()
    invalidate()
  }, [camera, direction, height, invalidate, length, size.height, size.width, width])
  return null
}

function PackageOutline({ length, width, height }: { length: number; width: number; height: number }) {
  const edges = useMemo(() => {
    const box = new BoxGeometry(length, height, width)
    const result = new EdgesGeometry(box)
    box.dispose()
    return result
  }, [height, length, width])
  useEffect(() => () => edges.dispose(), [edges])
  return <lineSegments position={[0, height / 2, 0]} geometry={edges}><lineBasicMaterial color="#223b50" /></lineSegments>
}

function DirectionScene({ spec, direction, products, layer }: { spec: PresentationSpec; direction: Direction; products: PresentationPlacement[]; layer: number }) {
  const outer = spec.outerDimensions
  const scale = 6 / Math.max(outer.length, outer.width, outer.height, 1)
  const length = outer.length * scale
  const width = outer.width * scale
  const height = outer.height * scale
  const inner = spec.innerDimensions ?? outer
  return <Canvas orthographic camera={{ position: [0, 0, 20], near: 0.1, far: 100 }} frameloop="demand" dpr={[1, 1.25]} onCreated={({ gl }) => { gl.toneMapping = ACESFilmicToneMapping; gl.toneMappingExposure = 1.15 }}>
    <color attach="background" args={['#f5f8fa']} />
    <ambientLight intensity={0.65} />
    <hemisphereLight args={['#ffffff', '#a8b0b9', 0.75]} />
    <directionalLight position={[-5, 10, 9]} intensity={1.5} />
    <directionalLight position={[6, 5, -5]} intensity={0.45} />
    {direction === 'side' && <directionalLight position={[10, 5, 0]} intensity={1.1} />}
    <ViewCamera direction={direction} length={length} width={width} height={height} />
    <PackageOutline length={length} width={width} height={height} />
    {direction !== 'top' && spec.dividers.map((item) => <mesh key={item.id} position={[(item.x ?? (outer.length - inner.length) / 2) * scale + (item.length ?? inner.length) * scale / 2 - length / 2, item.y * scale, (item.z ?? (outer.width - inner.width) / 2) * scale + (item.width ?? inner.width) * scale / 2 - width / 2]}>
      <boxGeometry args={[(item.length ?? inner.length) * scale, Math.max(0.025, height * 0.008), (item.width ?? inner.width) * scale]} />
      <meshStandardMaterial color="#7398b4" roughness={0.85} />
    </mesh>)}
    {(spec.verticalDividers ?? []).filter((item) => direction !== 'top' || item.layerIndex === layer).map((item) => <mesh key={item.id} position={[(item.x + item.length / 2 - outer.length / 2) * scale, (item.y + item.height / 2) * scale, (item.z + item.width / 2 - outer.width / 2) * scale]}>
      <boxGeometry args={[item.length * scale, item.height * scale, item.width * scale]} />
      <meshStandardMaterial color="#9baebc" roughness={0.9} />
    </mesh>)}
    {products.map((item) => {
      const position: Size = [(item.x + item.length / 2 - outer.length / 2) * scale, (item.y + item.height / 2) * scale, (item.z + item.width / 2 - outer.width / 2) * scale]
      const size: Size = [item.length * scale, item.height * scale, item.width * scale]
      return <IllustrativeTankModel key={item.id} position={position} size={size} orientation={item.orientation} variant={spec.kind === 'assembly' ? 'assembly' : 'shell'} />
    })}
  </Canvas>
}

function DirectionFigure({ spec, direction, layer, webGl }: { spec: PresentationSpec; direction: Direction; layer: number; webGl: boolean }) {
  const products = direction === 'top' ? spec.placements.filter((item) => item.layerIndex === layer) : spec.placements
  const panels = (spec.verticalDividers ?? []).filter((item) => direction !== 'top' || item.layerIndex === layer)
  const titles = { front: '正视图', side: '侧视图', top: '俯视图' }
  const outer = spec.outerDimensions
  const dimensions = direction === 'front' ? `外长 ${outer.length} × 外高 ${outer.height} mm` : direction === 'side' ? `外宽 ${outer.width} × 外高 ${outer.height} mm` : `外长 ${outer.length} × 外宽 ${outer.width} mm`
  return <figure className="direction-view">
    <figcaption><strong>{titles[direction]}</strong><span>{dimensions}</span></figcaption>
    <div className="direction-render" role="img" aria-label={`${spec.title}${titles[direction]}${direction === 'top' ? `第 ${layer + 1} 层` : ''}`} data-direction={direction} data-product-count={products.length} data-panel-count={panels.length} data-device-count="0" data-layer-index={direction === 'top' ? layer : undefined}>
      {webGl ? <DirectionScene spec={spec} direction={direction} products={products} layer={layer} /> : <div className="direction-fallback"><p>当前环境无法显示三维视图</p>{products.map((item, index) => <span key={item.id} data-testid="direction-fallback-product">产品 {index + 1} · 第 {item.layerIndex + 1} 层</span>)}{panels.map((item) => <span key={item.id} data-testid="direction-fallback-panel">竖向隔板 · 第 {item.layerIndex + 1} 层</span>)}</div>}
    </div>
  </figure>
}

export function ThreeDirectionViews({ spec }: { spec: PresentationSpec }) {
  const layers = useMemo(() => [...new Set(spec.placements.map((item) => item.layerIndex))].sort((a, b) => a - b), [spec.placements])
  const [chosenLayer, setChosenLayer] = useState(() => layers[layers.length - 1] ?? 0)
  const layer = layers.includes(chosenLayer) ? chosenLayer : (layers[layers.length - 1] ?? 0)
  const webGl = useMemo(supportsPresentationWebGL, [])
  const count = spec.placements.filter((item) => item.layerIndex === layer).length
  return <section className="direction-views" aria-label="三个方向的装箱视图">
    <div className="direction-views-heading"><div><h3>三个方向的装箱视图</h3><p>正视和侧视可能存在投影重叠；俯视按层查看。</p></div>
      {layers.length > 1 ? <label>俯视查看层数 <select aria-label="俯视查看层数" value={layer} onChange={(event) => setChosenLayer(Number(event.target.value))}>{layers.map((index) => <option key={index} value={index}>第 {index + 1} 层 · {spec.placements.filter((item) => item.layerIndex === index).length} 件</option>)}</select></label> : <span>俯视：第 {layer + 1} 层 · {count} 件</span>}
    </div>
    <div className="direction-view-grid">{(['front', 'side', 'top'] as const).map((direction) => <DirectionFigure key={direction} spec={spec} direction={direction} layer={layer} webGl={webGl} />)}</div>
    <p className="direction-views-note">产品外形为展示模型，尺寸为当前箱体外尺寸；隔板厚度未定时按示意显示，缓冲与承载需工程确认。</p>
  </section>
}
