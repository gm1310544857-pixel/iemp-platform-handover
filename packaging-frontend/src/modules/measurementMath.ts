export const packagingDimensionStep = 5

export function roundUpPackagingDimension(value: number): number {
  return Math.ceil(value / packagingDimensionStep) * packagingDimensionStep
}

/** Scale decimal millimeters to integers before exact-fit counting. */
export function decimalScale(...values: number[]): number {
  const places = values.reduce((maximum, value) => {
    const [mantissa, exponent = '0'] = String(value).split('e')
    const fractionalDigits = mantissa.split('.')[1]?.length ?? 0
    return Math.max(maximum, Math.max(0, fractionalDigits - Number(exponent)))
  }, 0)
  return 10 ** Math.min(9, places)
}
