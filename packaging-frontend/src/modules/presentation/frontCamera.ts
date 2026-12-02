/** Fit the carton width, its side flaps and depth into the current front view. */
export function frontCameraDistance(base: number, width: number, depth: number, aspect: number, fieldOfView: number): number {
  const halfVerticalFov = fieldOfView * Math.PI / 360
  const distanceForWidth = width * 0.78 / (Math.tan(halfVerticalFov) * Math.max(aspect, 0.01)) + depth / 2
  return Math.max(base, distanceForWidth)
}
