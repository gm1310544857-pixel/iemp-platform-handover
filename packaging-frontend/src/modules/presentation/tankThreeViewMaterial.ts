import { CanvasTexture, MeshStandardMaterial, SRGBColorSpace, Vector2, Vector3 } from 'three'
import { buildSeamlessTankFace, makeCanvas, tintTankPhoto } from './tankPhotoImage'
import { tankPhotoColor } from './tankPhotoSolid'

export type RawTankViewCanvases = {
  top: HTMLCanvasElement
  front: HTMLCanvasElement
  end: HTMLCanvasElement
  bottom?: HTMLCanvasElement
}

export type TankViewAtlas = {
  texture: CanvasTexture
  padTop: [number, number]
  padFront: [number, number]
  padEnd: [number, number]
  padBottom: [number, number]
  hasBottom: boolean
}

function sampleMatchedColor(canvas: HTMLCanvasElement) {
  const scale = Math.min(1, 120 / Math.max(canvas.width, canvas.height))
  const reduced = makeCanvas(Math.max(1, Math.round(canvas.width * scale)), Math.max(1, Math.round(canvas.height * scale)))
  const ctx = reduced.getContext('2d')!
  ctx.drawImage(canvas, 0, 0, reduced.width, reduced.height)
  return tankPhotoColor(ctx.getImageData(0, 0, reduced.width, reduced.height))
}

/**
 * Builds a high-resolution 2x2 seamless texture atlas for tri-planar projection.
 * Each view is tinted (when a preset shell color is selected) and wrapped with a seamless
 * edge-bleed margin matching the rendered face color so silhouettes never pick up dark alpha fringes.
 */
export function makeTankViewAtlas(views: RawTankViewCanvases, presetHex?: string): TankViewAtlas {
  const tint = (source: HTMLCanvasElement) => (presetHex ? tintTankPhoto(source, presetHex) : source)
  const topTinted = tint(views.top)
  const frontTinted = tint(views.front)
  const endTinted = tint(views.end)
  const bottomTinted = views.bottom ? tint(views.bottom) : topTinted

  const matchedColor = sampleMatchedColor(topTinted)
  const seamlessTop = buildSeamlessTankFace(topTinted, matchedColor, 0.06)
  const seamlessFront = buildSeamlessTankFace(frontTinted, matchedColor, 0.06)
  const seamlessEnd = buildSeamlessTankFace(endTinted, matchedColor, 0.06)
  const seamlessBottom = views.bottom ? buildSeamlessTankFace(bottomTinted, matchedColor, 0.06) : seamlessTop

  const tiles = [seamlessTop, seamlessFront, seamlessEnd, seamlessBottom]
  const tileSize = Math.min(768, Math.max(384, ...tiles.map(item => Math.max(item.canvas.width, item.canvas.height))))
  const canvas = makeCanvas(tileSize * 2, tileSize * 2)
  const context = canvas.getContext('2d')!
  context.fillStyle = matchedColor
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  tiles.forEach((item, index) => {
    context.drawImage(item.canvas, (index % 2) * tileSize, Math.floor(index / 2) * tileSize, tileSize, tileSize)
  })

  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  return {
    texture,
    padTop: [seamlessTop.padU, seamlessTop.padV],
    padFront: [seamlessFront.padU, seamlessFront.padV],
    padEnd: [seamlessEnd.padU, seamlessEnd.padV],
    padBottom: [seamlessBottom.padU, seamlessBottom.padV],
    hasBottom: Boolean(views.bottom),
  }
}

export function makeTankViewMaterial(
  atlas: TankViewAtlas,
  boxMin: [number, number, number],
  boxSize: [number, number, number],
) {
  const material = new MeshStandardMaterial({
    color: '#949494',
    roughness: 0.46,
    metalness: 0.05,
  })
  material.customProgramCacheKey = () => 'tank-three-projections-v2'
  material.onBeforeCompile = shader => {
    shader.uniforms.tankAtlas = { value: atlas.texture }
    shader.uniforms.tankBoxMin = { value: new Vector3(...boxMin) }
    shader.uniforms.tankBoxSize = { value: new Vector3(...boxSize) }
    shader.uniforms.tankPadTop = { value: new Vector2(...atlas.padTop) }
    shader.uniforms.tankPadFront = { value: new Vector2(...atlas.padFront) }
    shader.uniforms.tankPadEnd = { value: new Vector2(...atlas.padEnd) }
    shader.uniforms.tankPadBottom = { value: new Vector2(...atlas.padBottom) }
    shader.uniforms.tankHasBottom = { value: Number(atlas.hasBottom) }
    shader.uniforms.tankEmissiveStrength = { value: 0.34 }

    // Project in the model's local coordinate system so rotated and instanced rack tanks stay aligned.
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `
        #include <common>
        varying vec3 tankPosition;
        varying vec3 tankNormal;
      `)
      .replace('#include <begin_vertex>', `
        #include <begin_vertex>
        tankPosition = position;
        tankNormal = normalize(normal);
      `)

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `
        #include <common>
        varying vec3 tankPosition;
        varying vec3 tankNormal;
        uniform sampler2D tankAtlas;
        uniform vec3 tankBoxMin;
        uniform vec3 tankBoxSize;
        uniform vec2 tankPadTop;
        uniform vec2 tankPadFront;
        uniform vec2 tankPadEnd;
        uniform vec2 tankPadBottom;
        uniform float tankHasBottom;
        uniform float tankEmissiveStrength;

        vec3 tankSampleTile(vec2 uv, vec2 tile, vec2 pad) {
          vec2 localUv = pad + clamp(uv, 0.0, 1.0) * (1.0 - 2.0 * pad);
          vec2 coord = (tile + localUv) * 0.5;
          return texture2D(tankAtlas, vec2(coord.x, 1.0 - coord.y)).rgb;
        }
      `)
      .replace('#include <map_fragment>', `
        #include <map_fragment>
        vec3 triUvw = clamp((tankPosition - tankBoxMin) / max(tankBoxSize, vec3(0.0001)), 0.0, 1.0);
        vec3 triN = normalize(tankNormal);
        vec3 triAxis = pow(abs(triN), vec3(6.0));
        triAxis /= max(triAxis.x + triAxis.y + triAxis.z, 0.0001);
        vec3 triVert = triN.y >= 0.0
          ? tankSampleTile(vec2(triUvw.x, triUvw.z), vec2(0.0, 0.0), tankPadTop)
          : tankSampleTile(vec2(triUvw.x, tankHasBottom > 0.5 ? (1.0 - triUvw.z) : triUvw.z), vec2(1.0, 1.0), tankPadBottom);
        vec3 triFront = tankSampleTile(vec2(triUvw.x, 1.0 - triUvw.y), vec2(1.0, 0.0), tankPadFront);
        vec3 triEnd = tankSampleTile(vec2(1.0 - triUvw.z, 1.0 - triUvw.y), vec2(0.0, 1.0), tankPadEnd);
        vec3 triProjected = triEnd * triAxis.x + triVert * triAxis.y + triFront * triAxis.z;
        diffuseColor.rgb *= triProjected;
      `)
      .replace('#include <emissivemap_fragment>', `
        #include <emissivemap_fragment>
        totalEmissiveRadiance += triProjected * tankEmissiveStrength;
      `)
  }
  material.needsUpdate = true
  return material
}
