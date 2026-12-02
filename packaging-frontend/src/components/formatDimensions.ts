type Dimensions = { length: number; width: number; height: number }

/** Orders display values only; named axes in the calculation and drawings stay intact. */
export function longSideFirst(dimensions: Dimensions): Dimensions
export function longSideFirst(dimensions: Partial<Dimensions>): Partial<Dimensions>
export function longSideFirst(dimensions: Partial<Dimensions>): Partial<Dimensions> {
  const { length, width } = dimensions
  return typeof length === 'number' && Number.isFinite(length)
    && typeof width === 'number' && Number.isFinite(width) && width > length
    ? { ...dimensions, length: width, width: length }
    : dimensions
}

export function formatDimensions(dimensions?: Partial<Dimensions>) {
  const { length, width, height } = longSideFirst(dimensions ?? {})
  const values = [length, width, height].map(value =>
    typeof value === 'number' && Number.isFinite(value) ? value : '-',
  )
  return values.every(value => value === '-') ? '-' : `${values.join(' × ')} mm`
}
