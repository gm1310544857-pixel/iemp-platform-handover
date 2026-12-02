import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { ACESFilmicToneMapping, OrthographicCamera, PMREMGenerator, Vector3 } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { IllustrativeTankModel } from './IllustrativeTankModel'
import { supportsPresentationWebGL } from './webglSupport'

type Size = [number, number, number]
export type TankPreviewDimensions = { length?: number; width?: number; height?: number }
type PreviewAngle = 'iso' | 'front' | 'end' | 'top' | 'bottom'
export type TankPreviewView = { angle: PreviewAngle }

type Props = {
  variant?: 'shell' | 'assembly'
  dimensions?: TankPreviewDimensions
  view?: TankPreviewView
}

const defaultView: TankPreviewView = { angle: 'iso' }
const poses: Record<PreviewAngle, Size> = {
  iso: [-6.7, 4.7, 9.5],
  front: [0, 0, 11],
  end: [11, 0, 0],
  top: [0, 11, 0],
  bottom: [0, -11, 0],
}

function StandaloneRig({ view, modelSize: [length, height, depth] }: { view: TankPreviewView; modelSize: Size }) {
  const { camera, gl, size, invalidate } = useThree()
  const controls = useRef<OrbitControls | null>(null)
  useLayoutEffect(() => {
    if (!(camera instanceof OrthographicCamera) || !size.width || !size.height) return
    camera.up.set(0, 1, 0)
    if (view.angle === 'top') camera.up.set(0, 0, -1)
    if (view.angle === 'bottom') camera.up.set(0, 0, 1)
    camera.position.set(...poses[view.angle])
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld(true)

    // Fit the real product proportions to the card, including tall tanks and narrow screens.
    let projectedWidth = 0, projectedHeight = 0
    const corner = new Vector3()
    for (const x of [-length / 2, length / 2]) {
      for (const y of [-height / 2, height / 2]) {
        for (const z of [-depth / 2, depth / 2]) {
          corner.set(x, y, z).applyMatrix4(camera.matrixWorldInverse)
          projectedWidth = Math.max(projectedWidth, Math.abs(corner.x) * 2)
          projectedHeight = Math.max(projectedHeight, Math.abs(corner.y) * 2)
        }
      }
    }
    camera.zoom = .82 * Math.min(size.width / projectedWidth, size.height / projectedHeight)
    camera.updateProjectionMatrix()
    const orbit = new OrbitControls(camera, gl.domElement)
    orbit.enableDamping = true
    orbit.dampingFactor = 0.08
    orbit.enablePan = false
    orbit.minZoom = camera.zoom * .4
    orbit.maxZoom = camera.zoom * 3.2
    orbit.maxPolarAngle = Math.PI * 0.98
    orbit.target.set(0, 0, 0)
    orbit.addEventListener('change', () => invalidate())
    orbit.update()
    invalidate()
    controls.current = orbit
    return () => { orbit.dispose(); controls.current = null }
  }, [camera, gl, size.width, size.height, view, length, height, depth, invalidate])
  useFrame(() => controls.current?.update())
  return null
}

function StandaloneEnvironment() {
  const { gl, scene, invalidate } = useThree()
  useEffect(() => {
    const room = new RoomEnvironment()
    const generator = new PMREMGenerator(gl)
    const target = generator.fromScene(room)
    scene.environment = target.texture
    scene.environmentIntensity = 0.58
    room.dispose()
    invalidate()
    return () => { scene.environment = null; scene.environmentIntensity = 1; target.dispose(); generator.dispose() }
  }, [gl, scene, invalidate])
  return null
}

export function StandaloneTankPreview({ variant = 'assembly', dimensions, view = defaultView }: Props) {
  const webGl = useMemo(supportsPresentationWebGL, [])
  if (!webGl) {
    return <div className="final-carton-fallback"><p>3D preview unavailable without WebGL.</p></div>
  }
  const { length, width, height } = dimensions ?? {}
  const modelSize: Size = [length ?? 0, height ?? 0, width ?? 0]
  const longest = Math.max(...modelSize)
  const fit: Size = modelSize.every(value => Number.isFinite(value) && value > 0)
    ? [modelSize[0] / longest * 4.6, modelSize[1] / longest * 4.6, modelSize[2] / longest * 4.6]
    : [4.6, 1.38, 2.25]
  return <div className="final-carton-stage final-carton-stage--main">
    <Canvas orthographic camera={{ position: poses.iso, near: 0.1, far: 100 }} frameloop="demand" dpr={[1, 2]}
      onCreated={({ gl }) => { gl.toneMapping = ACESFilmicToneMapping; gl.toneMappingExposure = 1.07 }}>
      <color attach="background" args={['#edf2f6']} />
      <hemisphereLight args={['#ffffff', '#c2cbd3', 1.2]} />
      <directionalLight position={[-5, 8, 7]} intensity={2.5} />
      <directionalLight position={[5, 3, -6]} intensity={1.45} color="#deebff" />
      <directionalLight position={[4, -5, 5]} intensity={1.0} />
      <StandaloneEnvironment />
      <StandaloneRig view={view} modelSize={fit} />
      <IllustrativeTankModel position={[0, 0, 0]} size={fit} variant={variant} />
    </Canvas>
  </div>
}
