import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { KeyResultSummary } from './KeyResultSummary'

describe('KeyResultSummary', () => {
  it('places a consistent key-output grid in its labelled summary region', () => {
    render(<KeyResultSummary title="方案 S-01" subtitle="推荐方案概览" facts={[
      { label: '装箱数量', value: '4 件' },
      { label: '内尺寸', value: '100 × 80 × 60 mm' },
      { label: '外尺寸', value: '120 × 100 × 80 mm' },
      { label: '约束状态', value: '满足' },
    ]} />)

    expect(screen.getByRole('region', { name: '关键输出信息' })).toBeInTheDocument()
    expect(screen.getByText('方案 S-01')).toBeInTheDocument()
    expect(screen.getByText('内尺寸')).toBeInTheDocument()
    expect(screen.getByText('100 × 80 × 60 mm')).toBeInTheDocument()
  })
})
