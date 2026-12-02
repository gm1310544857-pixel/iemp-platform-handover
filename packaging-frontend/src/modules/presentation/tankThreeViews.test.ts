import { expect, test } from 'vitest'
import { Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { buildTankThreeViews } from './tankThreeViews'

function view(paint: (x: number, y: number) => boolean) {
  const width = 48, height = 48
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (paint(x / width, y / height)) data.set([112, 160, 204, 255], (y * width + x) * 4)
    }
  }
  return { data, width, height }
}

test('front and end views constrain thickness, and a detached mark is outside the body', () => {
  const top = view((x, y) => x > .04 && x < .90 && y > .1 && y < .9 || x > .95 && y > .01 && y < .06)
  const flat = view((x, y) => x > .04 && x < .96 && y > .35 && y < .65)
  const tall = view((x, y) => x > .04 && x < .96 && y > .12 && y < .88)
  const thick = buildTankThreeViews({ top, front: tall, end: tall })
  const shallow = buildTankThreeViews({ top, front: flat, end: tall })
  expect(thick.boundingBox!.getSize(thick.boundingBox!.max.clone()).y).toBeGreaterThan(.65)
  expect(shallow.boundingBox!.getSize(shallow.boundingBox!.max.clone()).y).toBeLessThan(.36)
  expect(thick.boundingBox!.max.x).toBeLessThan(.45)
  thick.dispose()
  shallow.dispose()
})

test('incompatible aligned silhouettes do not generate an unrelated fallback solid', () => {
  const top = view((x, y) => x < .25 && y > .1 && y < .9)
  const front = view((x, y) => x > .75 && y > .1 && y < .9)
  const end = view((x, y) => x > .1 && x < .9 && y > .1 && y < .9)
  expect(() => buildTankThreeViews({ top, front, end })).toThrow()
})

test('preserves the full silhouette of a tightly cropped tank', () => {
  const longView = view((_, y) => y > .14 && y < .86)
  const end = view((x, y) => x > .14 && x < .86 && y > .14 && y < .86)
  const geometry = buildTankThreeViews({ top: longView, front: longView, end })
  const box = geometry.boundingBox!
  expect(box.max.x - box.min.x).toBeGreaterThan(.98)
  geometry.dispose()
})

test('closes gaps inside the shell and keeps the mesh independent of photo detail and colors', () => {
  const body = (x: number, y: number) => x > .1 && x < .9 && y > .12 && y < .88
  const top = view((x, y) => body(x, y) && !(x > .44 && x < .56 && y > .44 && y < .56))
  const front = view(body)
  const end = view(body)
  const geometry = buildTankThreeViews({ top, front, end })
  // The transparent mark within the photographed face must not leave a hole in the 3D surface.
  const mesh = new Mesh(geometry, new MeshBasicMaterial())
  expect(new Raycaster(new Vector3(0, 2, 0), new Vector3(0, -1, 0)).intersectObject(mesh)[0]?.point.y)
    .toBeGreaterThan(.3)
  // Projection images are sampled by the material. Vertex interpolation must not blur the texture.
  expect(geometry.getAttribute('color')).toBeUndefined()
  geometry.dispose()
  mesh.material.dispose()
})
