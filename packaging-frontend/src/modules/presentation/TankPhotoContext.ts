import { createContext, useEffect, useMemo, useState } from 'react'
import { CanvasTexture, SRGBColorSpace, type BufferGeometry, type MeshStandardMaterial } from 'three'
import { buildSeamlessTankFace, decodeTankPhoto, makeCanvas, tintTankPhoto } from './tankPhotoImage'
import { buildTankPhotoSolid, tankPhotoColor, type TankPhotoBounds } from './tankPhotoSolid'
import { buildTankThreeViews, type TankThreeViewBounds, type ThreeViewImages } from './tankThreeViews'
import { makeTankViewAtlas, makeTankViewMaterial, type RawTankViewCanvases, type TankViewAtlas } from './tankThreeViewMaterial'

export type TankPhotoColorOption = 'black' | 'gray' | 'gold' | 'white' | 'blue' | 'original'
export const defaultTankPhotoColor: TankPhotoColorOption = 'black'
export const tankPhotoColorPresets: readonly {
  id: TankPhotoColorOption
  zh: string
  en: string
  hex?: string
}[] = [
  { id: 'black', zh: '黑色', en: 'Black', hex: '#363c44' },
  { id: 'gray', zh: '工程灰', en: 'Gray', hex: '#868f98' },
  { id: 'gold', zh: '米金', en: 'Sand', hex: '#dabd7e' },
  { id: 'white', zh: '工程白', en: 'White', hex: '#e0e5ea' },
  { id: 'blue', zh: '工业蓝', en: 'Blue', hex: '#4a769e' },
  { id: 'original', zh: '原图本色', en: 'Original' },
]

export type TankPhoto = { src: string; rotation: number; zoom: number; color?: TankPhotoColorOption; views?: ThreeViewImages }
type TankPhotoAsset = {
  geometry: BufferGeometry
  color: string
  aspect: number
  bounds?: TankPhotoBounds
  bounds3d?: TankThreeViewBounds
  boxMin?: [number, number, number]
  boxSize?: [number, number, number]
  map?: CanvasTexture
  rawViews?: RawTankViewCanvases
  multi?: true
}
type PhotoModelRequest = { inputs: string[]; singleColor?: string }
export type TankPhotoMap = TankPhotoAsset & Pick<TankPhoto, 'rotation' | 'zoom'> & { projectionMaterial?: MeshStandardMaterial }

export const TankPhotoContext = createContext<TankPhotoMap | undefined>(undefined)
export const TankPhotoPreviewContext = createContext(false)

const isPng = (src: unknown): src is string => typeof src === 'string' && src.length <= 6_000_000 && src.startsWith('data:image/png;base64,')
const isColorOption = (value: unknown): value is TankPhotoColorOption =>
  typeof value === 'string' && tankPhotoColorPresets.some(preset => preset.id === value)

export function readTankPhoto(value: unknown): TankPhoto | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { src, rotation, zoom, color, views } = value as Partial<TankPhoto>
  if (!isPng(src)
      || typeof rotation !== 'number' || !Number.isFinite(rotation) || Math.abs(rotation) > 180
      || typeof zoom !== 'number' || !Number.isFinite(zoom) || zoom < 25 || zoom > 120
      || (color !== undefined && !isColorOption(color))) return undefined
  const normalizedColor = color ?? defaultTankPhotoColor
  if (views === undefined) return { src, rotation, zoom, color: normalizedColor }
  if (!views || !isPng(views.front) || !isPng(views.end) || (views.bottom !== undefined && !isPng(views.bottom))) return undefined
  return { src, rotation, zoom, color: normalizedColor, views: { front: views.front, end: views.end, bottom: views.bottom } }
}

export function useTankPhotoModel(photo: TankPhoto | undefined) {
  const [loaded, setLoaded] = useState<{ request: PhotoModelRequest; asset?: TankPhotoAsset }>()
  const src = photo?.src
  const front = photo?.views?.front
  const end = photo?.views?.end
  const bottom = photo?.views?.bottom
  const colorOption: TankPhotoColorOption = photo?.color ?? defaultTankPhotoColor
  const presetHex = tankPhotoColorPresets.find(item => item.id === colorOption)?.hex
  const singleColor = front && end ? undefined : presetHex
  const inputs = useMemo(() => src ? [src, ...(front && end ? [front, end, ...(bottom ? [bottom] : [])] : [])] : [], [src, front, end, bottom])
  // A three-view color change only replaces the material; the input silhouettes and mesh are unchanged.
  const request = useMemo(() => ({ inputs, singleColor }), [inputs, singleColor])
  useEffect(() => {
    const { inputs, singleColor } = request
    if (!inputs.length) { setLoaded(undefined); return }
    let disposed = false
    let asset: TankPhotoAsset | undefined
    void Promise.all(inputs.map(decodeTankPhoto)).then(([image, frontImage, endImage, bottomImage]) => {
      if (disposed) return
      const { width, height } = image
      const sampleScale = Math.min(1, 120 / Math.max(width, height))
      const sample = makeCanvas(Math.max(1, Math.round(width * sampleScale)), Math.max(1, Math.round(height * sampleScale)))
      const sampleContext = sample.getContext('2d')!
      sampleContext.drawImage(image, 0, 0, sample.width, sample.height)
      const samplePixels = sampleContext.getImageData(0, 0, sample.width, sample.height)
      if (frontImage && endImage) {
        const pixels = (source: HTMLCanvasElement) => {
          const scale = Math.min(1, 320 / Math.max(source.width, source.height))
          const reduced = makeCanvas(Math.max(1, Math.round(source.width * scale)), Math.max(1, Math.round(source.height * scale)))
          const context = reduced.getContext('2d')!
          context.imageSmoothingQuality = 'high'
          context.drawImage(source, 0, 0, reduced.width, reduced.height)
          return context.getImageData(0, 0, reduced.width, reduced.height)
        }
        const color = tankPhotoColor(samplePixels)
        const geometry = buildTankThreeViews({
          top: pixels(image),
          front: pixels(frontImage),
          end: pixels(endImage),
          bottom: bottomImage && pixels(bottomImage),
        })
        const box = geometry.boundingBox
        const bounds3d: TankThreeViewBounds = box ? {
          centerX: (box.min.x + box.max.x) / 2,
          centerY: (box.min.y + box.max.y) / 2,
          centerZ: (box.min.z + box.max.z) / 2,
          spanX: Math.max(1e-4, box.max.x - box.min.x),
          spanY: Math.max(1e-4, box.max.y - box.min.y),
          spanZ: Math.max(1e-4, box.max.z - box.min.z),
        } : { centerX: 0, centerY: 0, centerZ: 0, spanX: 1, spanY: 1, spanZ: 1 }
        const boxMin: [number, number, number] = box ? [box.min.x, box.min.y, box.min.z] : [-0.5, -0.5, -0.5]
        const boxSize: [number, number, number] = [bounds3d.spanX, bounds3d.spanY, bounds3d.spanZ]
        asset = {
          geometry,
          color,
          aspect: width / height,
          bounds3d,
          boxMin,
          boxSize,
          rawViews: { top: image, front: frontImage, end: endImage, bottom: bottomImage },
          multi: true,
        }
        setLoaded({ request, asset })
        return
      }
      const faceSource = singleColor ? tintTankPhoto(image, singleColor) : image
      const faceSample = makeCanvas(sample.width, sample.height)
      const faceSampleContext = faceSample.getContext('2d')!
      faceSampleContext.drawImage(faceSource, 0, 0, faceSample.width, faceSample.height)
      const faceSamplePixels = faceSampleContext.getImageData(0, 0, faceSample.width, faceSample.height)
      // Extract the seamless margin color directly from the rendered (tinted or original) face so
      // the sidewall matches the exact visual brightness and hue of the top/bottom photo.
      const matchedColor = tankPhotoColor(faceSamplePixels)
      const seamless = buildSeamlessTankFace(faceSource, matchedColor, 0.14)
      const solid = buildTankPhotoSolid(samplePixels, matchedColor, { padU: seamless.padU, padV: seamless.padV })
      const map = new CanvasTexture(seamless.canvas)
      map.colorSpace = SRGBColorSpace
      asset = { ...solid, map, aspect: width / height }
      setLoaded({ request, asset })
    }).catch(() => {
      if (!disposed) setLoaded({ request })
    })
    return () => {
      disposed = true
      asset?.map?.dispose()
      asset?.geometry.dispose()
    }
  }, [request])
  const rotation = photo?.rotation ?? 0
  const zoom = photo?.zoom ?? 100
  const current = loaded?.request === request ? loaded : undefined
  const asset = current?.asset
  const threeViewPack = useMemo(() => {
    if (!asset?.rawViews || !asset.boxMin || !asset.boxSize) return undefined
    const atlas: TankViewAtlas = makeTankViewAtlas(asset.rawViews, colorOption === 'original' ? undefined : presetHex)
    const material = makeTankViewMaterial(atlas, asset.boxMin, asset.boxSize)
    return { atlas, material }
  }, [asset, presetHex, colorOption])
  useEffect(() => () => {
    threeViewPack?.material.dispose()
    threeViewPack?.atlas.texture.dispose()
  }, [threeViewPack])
  const projectionMaterial = threeViewPack?.material
  return useMemo(() => ({
    model: asset ? { ...asset, projectionMaterial, rotation, zoom } : undefined,
    failed: current !== undefined && !asset,
  }), [current, asset, projectionMaterial, rotation, zoom])
}

export function useTankPhotoMap(photo: TankPhoto | undefined): TankPhotoMap | undefined {
  return useTankPhotoModel(photo).model
}
