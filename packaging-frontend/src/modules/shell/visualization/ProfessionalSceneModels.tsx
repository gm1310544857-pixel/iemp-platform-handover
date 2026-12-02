import { useEffect, useMemo } from 'react'
import { ArrowHelper, BoxGeometry, CanvasTexture, Sprite, SpriteMaterial, Vector3 } from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { Axis } from '../domain/types'
import type { PresentationBox, PresentationGeometry, PresentationProduct } from './presentationGeometry'

const axisVector = (axis: Axis): [number, number, number] => axis === 'x' ? [1, 0, 0] : axis === 'y' ? [0, 1, 0] : [0, 0, 1]

export function TextSprite({ text, position, size = 0.48, color = '#173d5a', background = '#f7f2e3' }: { text: string; position: [number, number, number]; size?: number; color?: string; background?: string }) {
  const sprite = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 512; canvas.height = 128
    const context = canvas.getContext('2d')!
    context.fillStyle = background; context.fillRect(0, 0, canvas.width, canvas.height)
    context.strokeStyle = '#173d5a'; context.lineWidth = 5; context.strokeRect(3, 3, canvas.width - 6, canvas.height - 6)
    context.font = 'bold 48px sans-serif'; context.textAlign = 'center'; context.textBaseline = 'middle'; context.fillStyle = color
    context.fillText(text, 256, 66)
    return new Sprite(new SpriteMaterial({ map: new CanvasTexture(canvas), depthTest: false, depthWrite: false }))
  }, [background, color, text])
  useEffect(() => () => {
    const material = sprite.material as SpriteMaterial
    material.map?.dispose(); material.dispose()
  }, [sprite])
  sprite.scale.set(size * 3.7, size, 1)
  return <primitive object={sprite} position={position} />
}

function KraftBox({ size, position, rotation = [0, 0, 0], color = '#c99861' }: { size: [number, number, number]; position: [number, number, number]; rotation?: [number, number, number]; color?: string }) {
  return <mesh position={position} rotation={rotation} castShadow receiveShadow>
    <boxGeometry args={size} />
    <meshStandardMaterial color={color} roughness={0.78} metalness={0.01} />
  </mesh>
}

export function OpenCartonModel({ geometry }: { geometry: PresentationGeometry }) {
  const { inner, outer, wallThickness } = geometry.carton
  const [length, height, width] = inner.size
  const [wallX, wallY, wallZ] = wallThickness
  const thickness = Math.max(0.06, wallY || wallX || wallZ)
  const frontBackThickness = Math.max(thickness, wallZ)
  const leftRightThickness = Math.max(thickness, wallX)
  const baseThickness = Math.max(thickness, wallY)
  const sideWallHeight = Math.max(baseThickness * 2, height * 0.42)
  const topY = height + baseThickness
  const flapDepth = Math.min(width * 0.32, Math.max(0.38, width * 0.19))
  const flapLength = Math.min(length * 0.25, Math.max(0.38, length * 0.16))
  return <group>
    <KraftBox size={[outer.size[0], baseThickness, outer.size[2]]} position={[inner.center[0], -baseThickness / 2, inner.center[2]]} color="#b9814d" />
    <KraftBox size={[length + leftRightThickness * 2, height + baseThickness, frontBackThickness]} position={[inner.center[0], (height + baseThickness) / 2, width - frontBackThickness / 2]} />
    <KraftBox size={[leftRightThickness, sideWallHeight, width]} position={[leftRightThickness / 2, sideWallHeight / 2, inner.center[2]]} />
    <KraftBox size={[leftRightThickness, sideWallHeight, width]} position={[length - leftRightThickness / 2, sideWallHeight / 2, inner.center[2]]} />
    <KraftBox size={[length, thickness, flapDepth]} position={[inner.center[0], topY + flapDepth * 0.26, -flapDepth * 0.42]} rotation={[-0.55, 0, 0]} color="#d6a873" />
    <KraftBox size={[length, thickness, flapDepth]} position={[inner.center[0], topY + flapDepth * 0.24, width + flapDepth * 0.42]} rotation={[0.55, 0, 0]} color="#d6a873" />
    <KraftBox size={[flapLength, thickness, width * 0.8]} position={[-flapLength * 0.4, topY + flapLength * 0.2, inner.center[2]]} rotation={[0, 0, 0.55]} color="#d6a873" />
    <KraftBox size={[flapLength, thickness, width * 0.8]} position={[length + flapLength * 0.4, topY + flapLength * 0.2, inner.center[2]]} rotation={[0, 0, -0.55]} color="#d6a873" />
  </group>
}

export function TankEnvelopeModel({ product, axis, explodedOffset, showArrow, showLabel }: { product: PresentationProduct; axis: Axis; explodedOffset: [number, number, number]; showArrow: boolean; showLabel: boolean }) {
  const [length, height, width] = product.size
  const position: [number, number, number] = [product.center[0] + explodedOffset[0], product.center[1] + explodedOffset[1], product.center[2] + explodedOffset[2]]
  const capRadius = Math.max(0.08, Math.min(length, width) * 0.15)
  const ribHeight = Math.max(0.025, height * 0.045)
  const shellGeometry = useMemo(() => new RoundedBoxGeometry(length, height, width, 5, Math.min(length, height, width) * 0.08), [height, length, width])
  useEffect(() => () => shellGeometry.dispose(), [shellGeometry])
  const direction = axisVector(axis)
  const arrowOrigin = new Vector3(position[0], position[1] + height * 0.55, position[2])
  const arrowDirection = new Vector3(direction[0], direction[2], direction[1]).normalize()
  const arrowLength = Math.max(length, height, width) * 0.32
  return <group>
    <mesh position={position} castShadow receiveShadow>
      <primitive object={shellGeometry} attach="geometry" />
      <meshStandardMaterial color="#35495b" roughness={0.36} metalness={0.28} />
    </mesh>
    <lineSegments position={position}>
      <edgesGeometry args={[new BoxGeometry(length, height, width)]} />
      <lineBasicMaterial color="#192835" transparent opacity={0.72} />
    </lineSegments>
    <mesh position={[position[0], position[1] + height / 2 + capRadius * 0.13, position[2]]} rotation={[0, 0, 0]} castShadow>
      <cylinderGeometry args={[capRadius, capRadius * 0.92, capRadius * 0.18, 32]} />
      <meshStandardMaterial color="#17232d" roughness={0.22} metalness={0.55} />
    </mesh>
    {[-0.28, 0, 0.28].map((ratio) => <mesh key={ratio} position={[position[0] + length * ratio, position[1] + height / 2 + ribHeight / 2, position[2]]} castShadow>
      <boxGeometry args={[Math.max(0.12, length * 0.045), ribHeight, width * 0.68]} />
      <meshStandardMaterial color="#4e6274" roughness={0.38} metalness={0.22} />
    </mesh>)}
    {showArrow && <primitive object={new ArrowHelper(arrowDirection, arrowOrigin, arrowLength, '#1976d2', arrowLength * 0.28, arrowLength * 0.15)} />}
    {showLabel && <TextSprite text={`#${product.productIndex}`} size={0.4} position={[position[0], position[1] + height * 0.78, position[2]]} />}
  </group>
}

export function InterlayerBoards({ boards }: { boards: PresentationBox[] }) {
  return <group>{boards.map((board) => <KraftBox key={board.id} size={board.size} position={board.center} color="#b9824c" />)}</group>
}

export function ProtectiveFoamHints({ hints }: { hints: PresentationBox[] }) {
  return <group>{hints.map((hint) => <mesh key={hint.id} position={hint.center} castShadow receiveShadow>
    <boxGeometry args={hint.size} />
    <meshStandardMaterial color="#dfe5e8" roughness={0.9} metalness={0} />
  </mesh>)}</group>
}

export function PalletBase({ pallet }: { pallet: PresentationBox }) {
  const [length, height, width] = pallet.size
  const railHeight = Math.max(height * 0.35, 0.08)
  return <group>
    <KraftBox size={[length, height * 0.58, width]} position={pallet.center} color="#a66e3e" />
    {[-0.32, 0, 0.32].map((ratio) => <KraftBox key={ratio} size={[length * 0.94, railHeight, Math.max(width * 0.1, 0.1)]} position={[pallet.center[0], pallet.center[1] - height * 0.42, pallet.center[2] + width * ratio]} color="#87542d" />)}
  </group>
}
