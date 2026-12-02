import { describe, expect, it } from 'vitest'
import { frontCameraDistance } from './frontCamera'

describe('side view camera framing', () => {
  it('keeps a wide carton within a tall viewport', () => {
    const aspect = 0.8
    const fieldOfView = 36
    const distance = frontCameraDistance(8, 6, 3, aspect, fieldOfView)
    const visibleHalfWidthAtFront = (distance - 1.5) * Math.tan(fieldOfView * Math.PI / 360) * aspect
    expect(visibleHalfWidthAtFront).toBeGreaterThanOrEqual(3.75)
  })

  it('keeps the existing distance when a wide viewport already fits', () => {
    expect(frontCameraDistance(12, 6, 3, 2, 36)).toBe(12)
  })
})
