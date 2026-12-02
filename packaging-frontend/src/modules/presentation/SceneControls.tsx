import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Box3, Group, Mesh, PerspectiveCamera, Vector3, type Camera, type Scene } from 'three'

export function SceneToolbar({ display, operations }: { display: ReactNode; operations: ReactNode }) {
  return <div className="scene-toolbar preview-toolbar">
    <div className="preview-toolbar-group" role="group" aria-label="显示模式">{display}</div>
    <div className="preview-toolbar-group" role="group" aria-label="操作工具">{operations}</div>
  </div>
}

export function useScenePreview() {
  const [expanded, setExpanded] = useState(false)
  const previewButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!expanded) return
    const appRoot = document.getElementById('root')
    const wasInert = appRoot?.inert ?? false
    if (appRoot) appRoot.inert = true
    previewButton.current?.focus()
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExpanded(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      window.removeEventListener('keydown', closeOnEscape)
      if (appRoot) appRoot.inert = wasInert
      window.requestAnimationFrame(() => previewButton.current?.focus())
    }
  }, [expanded])

  const toggleButton = <button ref={previewButton} type="button" aria-expanded={expanded}
    onClick={() => setExpanded(value => !value)}>{expanded ? '关闭大图' : '大图预览'}</button>

  return { expanded, toggleButton }
}

export function frameMainPreview(camera: Camera, width: number, height: number, scene?: Scene) {
  if (!(camera instanceof PerspectiveCamera)) return
  // Leave room for dimension labels on narrow canvases.
  const aspect = width / Math.max(height, 1)
  const desiredZoom = 1 + 0.17 * Math.max(0, Math.min(1, (aspect - 0.9) / 0.65))
  let extent = 0
  if (scene) {
    camera.zoom = 1
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    const bounds = new Box3()
    const corner = new Vector3()
    for (const child of scene.children) {
      // Ground shadows extend beyond the package and should not drive framing.
      if (!(child instanceof Group) && !(child instanceof Mesh && child.geometry.type !== 'PlaneGeometry')) continue
      bounds.setFromObject(child)
      if (bounds.isEmpty()) continue
      const { min, max } = bounds
      for (const x of [min.x, max.x]) {
        for (const y of [min.y, max.y]) {
          for (const z of [min.z, max.z]) {
            corner.set(x, y, z).project(camera)
            extent = Math.max(extent, Math.abs(corner.x), Math.abs(corner.y))
          }
        }
      }
    }
  }
  camera.zoom = extent > 0 ? Math.min(desiredZoom, 0.93 / extent) : desiredZoom
  camera.updateProjectionMatrix()
}
