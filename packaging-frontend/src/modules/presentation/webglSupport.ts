type ContextProbe = { getContext: (type: string) => unknown }

export function supportsWebGl2Context(canvas: ContextProbe): boolean {
  try { return Boolean(canvas.getContext('webgl2')) } catch { return false }
}

export function supportsPresentationWebGL(): boolean {
  if (typeof document === 'undefined' || typeof navigator === 'undefined' || /jsdom/i.test(navigator.userAgent)) return false
  return supportsWebGl2Context(document.createElement('canvas'))
}
