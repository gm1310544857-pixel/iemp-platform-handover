import { Canvas } from '@react-three/fiber'
import { useMemo, useState } from 'react'
import { ViewCamera, type Direction } from '../presentation/ThreeDirectionViews'
import { supportsPresentationWebGL } from '../presentation/webglSupport'
import type { RackPlan } from './calculateRack'
import { RackFrame, RackTankModels, rackPreviewLimit } from './RackScene'
import '../presentation/finalPresentation.css'

const titles = { front: '正视图', side: '侧视图', top: '俯视图' }

function RackDirectionScene({ plan, direction, layer }: { plan: RackPlan; direction: Direction; layer?: number }) {
  const max = Math.max(plan.outer.length, plan.outer.width, plan.outer.height)
  const scale = useMemo(() => (value: number) => value / max * 5.4, [max])
  const length = scale(plan.outer.length)
  const width = scale(plan.outer.width)
  const height = scale(plan.outer.height)

  return <Canvas orthographic camera={{ position: [0, 0, 20], near: 0.1, far: 100 }} frameloop="demand" dpr={[1, 1.25]}>
    <color attach="background" args={['#f5f8fa']} />
    <hemisphereLight args={['#ffffff', '#99aab8', 1.6]} />
    <directionalLight position={[-5, 9, 6]} intensity={2.3} />
    <directionalLight position={[6, 3, 2]} intensity={0.9} />
    <ViewCamera direction={direction} length={length} width={width} height={height} />
    <group position={[-length / 2, 0, -width / 2]}>
      <RackFrame plan={plan} scale={scale} layer={layer} />
      <RackTankModels plan={plan} scale={scale} layer={layer} />
    </group>
  </Canvas>
}

export function RackThreeDirectionViews({ plan }: { plan: RackPlan }) {
  const [webGl] = useState(supportsPresentationWebGL)
  const [selection, setSelection] = useState<{ planId: string; layer: number }>()
  const layer = selection?.planId === plan.id ? selection.layer : plan.layers.length - 1
  const { length, width, height } = plan.outer
  const dimensions = {
    front: `外长 ${length} × 外高 ${height} mm`,
    side: `外宽 ${width} × 外高 ${height} mm`,
    top: `外长 ${length} × 外宽 ${width} mm`,
  }

  return <section className="direction-views" aria-label="料架三视图">
    <div className="direction-views-heading">
      <div><h3>料架三视图</h3><p>正视和侧视可能存在投影重叠；俯视按层查看。</p></div>
      <label>俯视查看层数
        <select aria-label="俯视查看层数" value={layer} onChange={event => setSelection({ planId: plan.id, layer: Number(event.target.value) })}>
          {plan.layers.map(({ quantity }, index) => <option key={index} value={index}>{`第 ${index + 1} 层 · ${quantity} 件`}</option>)}
        </select>
      </label>
    </div>
    <div className="direction-view-grid">{(['front', 'side', 'top'] as const).map(direction => {
      const viewLayer = direction === 'top' ? layer : undefined
      const count = viewLayer === undefined ? plan.quantity : plan.layers[viewLayer].quantity
      const viewLabel = viewLayer === undefined ? titles[direction] : `俯视图第 ${viewLayer + 1} 层`
      return <figure className="direction-view" key={direction}>
        <figcaption><strong>{titles[direction]}</strong><span>{dimensions[direction]}</span></figcaption>
        <div className="direction-render" role="img" aria-label={viewLabel} data-direction={direction} data-layer-index={viewLayer} data-product-count={count}>
          {webGl && count <= rackPreviewLimit ? <RackDirectionScene plan={plan} direction={direction} layer={viewLayer} />
            : <div className="direction-fallback"><p>当前环境无法显示三维视图</p><span>{count} 件</span></div>}
        </div>
      </figure>
    })}</div>
    <p className="direction-views-note">各视图的尺寸和油箱位置取自当前选中的方案。</p>
  </section>
}
