import { useContext, useEffect, useMemo } from 'react'
import { CatmullRomCurve3, ExtrudeGeometry, Matrix4, Quaternion, Shape, TubeGeometry, Vector3 } from 'three'
import type { TankOrientation } from '../../components/TankPlacementThumbnail'
import { TankPhotoContext, type TankPhotoMap } from './TankPhotoContext'

type Props = {
  position: [number, number, number]
  size: [number, number, number]
  variant?: 'shell' | 'assembly'
  compact?: boolean
  orientation?: TankOrientation
}
const upright = new Quaternion()

function AssemblyHardware({ length, height, width, top }: { length: number; height: number; width: number; top: number }) {
  const tubes = useMemo(() => [
    [[-0.36, 0.05, -0.28], [-0.2, 0.07, -0.27], [0.02, 0.06, -0.3], [0.21, 0.05, -0.23], [0.33, 0.02, -0.13]],
    [[-0.19, 0.04, 0.27], [-0.05, 0.08, 0.25], [0.14, 0.08, 0.24], [0.31, 0.04, 0.16]],
  ].map((points) => new TubeGeometry(new CatmullRomCurve3(points.map(([x, y, z]) => new Vector3(x * length, top + y * height, z * width))), 32, height * 0.016, 8, false)), [length, height, width, top])
  useEffect(() => () => tubes.forEach((tube) => tube.dispose()), [tubes])
  return <>
    {tubes.map((geometry, index) => <mesh key={index} geometry={geometry} castShadow><meshStandardMaterial color={index ? '#7f8b90' : '#22292e'} roughness={0.36} metalness={0.48} /></mesh>)}
    <mesh position={[length * 0.32, top + height * 0.045, -width * 0.13]} castShadow>
      <boxGeometry args={[length * 0.13, height * 0.085, width * 0.2]} />
      <meshStandardMaterial color="#252d32" roughness={0.46} metalness={0.12} />
    </mesh>
    <mesh position={[-length * 0.29, top + height * 0.05, width * 0.24]} castShadow>
      <cylinderGeometry args={[height * 0.065, height * 0.075, height * 0.1, 20]} />
      <meshStandardMaterial color="#bbc4c9" roughness={0.34} metalness={0.42} />
    </mesh>
  </>
}

/** Illustrative molded tank. Its group stays inside a placement envelope; it is not production CAD. */
export function IllustrativeTankModel({ position, size, orientation = 'LWH+', ...props }: Props) {
  const photo = useContext(TankPhotoContext)
  const frame = useMemo(() => {
    if (orientation === 'LWH+') return undefined
    // Orientation names describe the source dimension on world X, Z and Y respectively.
    const axes = [orientation[0], orientation[2], orientation[1]]
    const indices = ['L', 'H', 'W'].map(axis => axes.indexOf(axis))
    const basis = indices.map(index => new Vector3().setComponent(index, 1))
    if (basis[0].clone().cross(basis[1]).dot(basis[2]) < 0) basis[2].negate()
    return {
      size: indices.map(index => size[index]) as Props['size'],
      rotation: new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(basis[0], basis[1], basis[2])),
    }
  }, [orientation, size])
  const oriented = photo ? frame : undefined
  return <group position={position} quaternion={oriented?.rotation ?? upright}>
    {photo ? <TankPhotoBody size={oriented?.size ?? size} photo={photo} /> : <TankBody size={size} {...props} />}
  </group>
}

function TankBody({ size, variant = 'shell', compact = false }: Pick<Props, 'size' | 'variant' | 'compact'>) {
  // Keep a small visual margin for the illustrative default CAD body's external flanges/ports.
  const [length, height, width] = [size[0] * 0.9, size[1] * 0.91, size[2] * 0.9]
  const bodyHeight = height * 0.64
  const bevel = height * 0.045
  const longAxisX = length >= width
  const flangeRadius = Math.min(length, width) * 0.145
  const top = bodyHeight / 2 + bevel
  const body = useMemo(() => {
    const outline = new Shape()
    const x = length * 0.46
    const z = width * 0.45
    outline.moveTo(-x * 0.82, -z)
    outline.lineTo(x * 0.58, -z)
    outline.quadraticCurveTo(x, -z, x, -z * 0.62)
    outline.lineTo(x * 0.94, -z * 0.1)
    outline.lineTo(x, z * 0.62)
    outline.quadraticCurveTo(x, z, x * 0.58, z)
    outline.lineTo(x * 0.26, z * 0.98)
    outline.quadraticCurveTo(x * 0.16, z * 0.82, x * 0.07, z * 0.89)
    outline.lineTo(-x * 0.16, z * 0.89)
    outline.quadraticCurveTo(-x * 0.25, z * 0.82, -x * 0.35, z * 0.98)
    outline.lineTo(-x * 0.56, z * 0.96)
    outline.quadraticCurveTo(-x, z * 0.91, -x, z * 0.58)
    outline.lineTo(-x * 0.94, z * 0.02)
    outline.lineTo(-x, -z * 0.65)
    outline.quadraticCurveTo(-x, -z, -x * 0.82, -z)
    const geometry = new ExtrudeGeometry(outline, {
      depth: bodyHeight,
      steps: 1,
      bevelEnabled: !compact,
      bevelThickness: bevel,
      bevelSize: Math.min(length, width) * 0.027,
      bevelSegments: 3,
      curveSegments: compact ? 1 : 8,
    })
    geometry.rotateX(-Math.PI / 2)
    geometry.translate(0, -bodyHeight / 2, 0)
    geometry.computeVertexNormals()
    return geometry
  }, [bodyHeight, bevel, length, width, compact])
  useEffect(() => () => body.dispose(), [body])

  if (compact) return <group>
    <mesh geometry={body}><meshStandardMaterial color="#394047" roughness={0.53} metalness={0.04} /></mesh>
  </group>

  const ridgeLength = longAxisX ? length * 0.055 : length * 0.58
  const ridgeWidth = longAxisX ? width * 0.58 : width * 0.055
  const portPosition: [number, number, number] = longAxisX
    ? [length * 0.46, height * 0.08, -width * 0.13]
    : [length * 0.31, height * 0.12, width * 0.46]
  const faceFlangeRadius = Math.min(length, height) * 0.17
  const frontFace = width * 0.455

  return <group>
    <mesh geometry={body} castShadow receiveShadow>
      <meshPhysicalMaterial color="#394047" roughness={0.47} metalness={0.04} clearcoat={0.14} clearcoatRoughness={0.42} />
    </mesh>
    {[-0.24, 0.24].map((offset) => <mesh key={offset} position={longAxisX ? [length * offset, top - bevel * 0.05, 0] : [0, top - bevel * 0.05, width * offset]} castShadow>
      <boxGeometry args={[ridgeLength, height * 0.045, ridgeWidth]} />
      <meshStandardMaterial color="#4a5159" roughness={0.53} metalness={0.03} />
    </mesh>)}
    <mesh position={[0, top + height * 0.018, 0]} castShadow>
      <cylinderGeometry args={[flangeRadius, flangeRadius * 1.08, height * 0.065, 40]} />
      <meshStandardMaterial color="#1c2227" roughness={0.34} metalness={0.18} />
    </mesh>
    <mesh position={[0, top + height * 0.054, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <torusGeometry args={[flangeRadius * 0.78, flangeRadius * 0.065, 8, 40]} />
      <meshStandardMaterial color="#7b858d" roughness={0.4} metalness={0.36} />
    </mesh>
    {Array.from({ length: 8 }, (_, index) => {
      const angle = index * Math.PI / 4
      return <mesh key={index} position={[Math.cos(angle) * flangeRadius * 0.9, top + height * 0.058, Math.sin(angle) * flangeRadius * 0.9]} castShadow>
        <cylinderGeometry args={[flangeRadius * 0.055, flangeRadius * 0.055, height * 0.022, 8]} />
        <meshStandardMaterial color="#a1a9af" roughness={0.32} metalness={0.6} />
      </mesh>
    })}
    {variant === 'assembly' && <AssemblyHardware length={length} height={height} width={width} top={top} />}
    <mesh position={[-length * 0.08, -height * 0.07, frontFace]} rotation={[Math.PI / 2, 0, 0]} castShadow>
      <cylinderGeometry args={[faceFlangeRadius, faceFlangeRadius * 1.03, height * 0.045, 40]} />
      <meshStandardMaterial color="#20272d" roughness={0.42} metalness={0.14} />
    </mesh>
    <mesh position={[-length * 0.08, -height * 0.07, frontFace + height * 0.028]}>
      <torusGeometry args={[faceFlangeRadius * 0.75, faceFlangeRadius * 0.055, 8, 40]} />
      <meshStandardMaterial color="#7b858d" roughness={0.38} metalness={0.42} />
    </mesh>
    {Array.from({ length: 8 }, (_, index) => {
      const angle = index * Math.PI / 4
      return <mesh key={`face-${index}`} position={[-length * 0.08 + Math.cos(angle) * faceFlangeRadius * 0.88, -height * 0.07 + Math.sin(angle) * faceFlangeRadius * 0.88, frontFace + height * 0.028]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[faceFlangeRadius * 0.046, faceFlangeRadius * 0.046, height * 0.01, 8]} />
        <meshStandardMaterial color="#a0a9b0" roughness={0.34} metalness={0.55} />
      </mesh>
    })}
    {[-0.34, 0.29].map((x) => <mesh key={x} position={[length * x, -height * 0.04, frontFace]} castShadow>
      <boxGeometry args={[length * 0.11, height * 0.23, width * 0.012]} />
      <meshStandardMaterial color="#475159" roughness={0.48} metalness={0.05} />
    </mesh>)}
    <mesh position={portPosition} rotation={longAxisX ? [0, 0, Math.PI / 2] : [Math.PI / 2, 0, 0]} castShadow>
      <cylinderGeometry args={[Math.min(length, width) * 0.065, Math.min(length, width) * 0.08, Math.min(length, width) * 0.1, 24]} />
      <meshStandardMaterial color="#22282e" roughness={0.48} metalness={0.08} />
    </mesh>
  </group>
}

function TankPhotoBody({ size: [length, height, width], photo }: { size: Props['size']; photo: TankPhotoMap }) {
  if (photo.multi) {
    const bounds3d = photo.bounds3d ?? { centerX: 0, centerY: 0, centerZ: 0, spanX: 1, spanY: 1, spanZ: 1 }
    const rad = photo.rotation * Math.PI / 180
    const cosine = Math.abs(Math.cos(rad))
    const sine = Math.abs(Math.sin(rad))
    const rotatedW = length * cosine + width * sine
    const rotatedD = length * sine + width * cosine
    const fitRatio = Math.min(1, length / Math.max(rotatedW, 1e-6), width / Math.max(rotatedD, 1e-6))
    const zoomScale = fitRatio * photo.zoom / 100
    // Align the reconstructed three-view solid 1:1 to the actual plan placement [length, height, width].
    const scaleX = (length / bounds3d.spanX) * zoomScale
    const scaleY = (height / bounds3d.spanY) * Math.min(1, photo.zoom / 100)
    const scaleZ = (width / bounds3d.spanZ) * zoomScale
    return <group rotation={[0, -rad, 0]}>
      <mesh
        geometry={photo.geometry}
        material={photo.projectionMaterial}
        position={[-bounds3d.centerX * scaleX, -bounds3d.centerY * scaleY, -bounds3d.centerZ * scaleZ]}
        scale={[scaleX, scaleY, scaleZ]}
        castShadow
        receiveShadow
      />
    </group>
  }
  const bounds = photo.bounds ?? { centerX: 0, centerZ: 0, spanX: 1, spanZ: 1 }
  const solidAspect = (bounds.spanX * photo.aspect) / bounds.spanZ
  const autoRotate = (solidAspect >= 1) !== (length >= width) ? 90 : 0
  const angle = (autoRotate + photo.rotation) * Math.PI / 180
  // Align the extracted solid bounding box 1:1 to the actual plan placement [length, height, width].
  const baseScaleX = (autoRotate === 0 ? length : width) / bounds.spanX
  const baseScaleZ = (autoRotate === 0 ? width : length) / bounds.spanZ
  const extraRad = photo.rotation * Math.PI / 180
  const cosine = Math.abs(Math.cos(extraRad))
  const sine = Math.abs(Math.sin(extraRad))
  const rotatedW = length * cosine + width * sine
  const rotatedD = length * sine + width * cosine
  const fitRatio = Math.min(1, length / Math.max(rotatedW, 1e-6), width / Math.max(rotatedD, 1e-6))
  const zoomScale = fitRatio * photo.zoom / 100
  const scaleX = baseScaleX * zoomScale
  const scaleZ = baseScaleZ * zoomScale
  return <group rotation={[0, -angle, 0]}>
    <mesh
      geometry={photo.geometry}
      position={[-bounds.centerX * scaleX, 0, -bounds.centerZ * scaleZ]}
      scale={[scaleX, height, scaleZ]}
      castShadow
      receiveShadow
    >
      <meshStandardMaterial color="#949494" map={photo.map} emissive="#ffffff" emissiveMap={photo.map} emissiveIntensity={0.34} roughness={0.48} metalness={0.05} />
    </mesh>
  </group>
}
