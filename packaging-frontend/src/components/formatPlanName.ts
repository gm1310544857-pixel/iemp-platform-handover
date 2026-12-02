export function formatPlanName(index: number) {
  return `方案 ${String(index + 1).padStart(2, '0')}`
}
