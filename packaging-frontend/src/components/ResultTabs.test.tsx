import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { ResultTabs } from './ResultTabs'

describe('ResultTabs', () => {
  it('switches detailed content by click and ArrowRight keyboard navigation', async () => {
    const user = userEvent.setup()
    render(<ResultTabs tabs={[
      { id: 'dimensions', label: '尺寸明细', content: <p>尺寸内容</p> },
      { id: 'layout', label: '装箱排布', content: <p>排布内容</p> },
    ]} />)

    expect(screen.getByRole('tab', { name: '尺寸明细' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel')).toHaveTextContent('尺寸内容')

    await user.click(screen.getByRole('tab', { name: '装箱排布' }))
    expect(screen.getByRole('tabpanel')).toHaveTextContent('排布内容')

    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('tabpanel')).toHaveTextContent('尺寸内容')
  })
})
