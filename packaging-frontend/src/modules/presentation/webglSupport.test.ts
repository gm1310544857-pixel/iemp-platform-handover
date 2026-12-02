import { describe, expect, it } from 'vitest'
import { supportsWebGl2Context } from './webglSupport'

describe('presentation WebGL support', () => {
  it('rejects a WebGL1-only canvas and accepts WebGL2', () => {
    expect(supportsWebGl2Context({ getContext: (type: string) => type === 'webgl' ? {} : null })).toBe(false)
    expect(supportsWebGl2Context({ getContext: (type: string) => type === 'webgl2' ? {} : null })).toBe(true)
  })
})
