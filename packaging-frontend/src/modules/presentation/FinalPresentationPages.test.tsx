import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import App from '../../App'
import { calculateBoardBox } from '../board-box/engine/calculateBoardBox'
import { createKo11DemoRequest } from '../board-box/components/BoardBoxForm'

afterEach(cleanup)

async function generateFourPieceBoardBox(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: '围板箱包装' }))
  await user.click(screen.getByRole('button', { name: '载入 KO11 演示参数' }))
  await user.selectOptions(screen.getByLabelText('装载模式'), 'specified')
  const quantity = screen.getByLabelText('实际产品数量')
  await user.clear(quantity)
  await user.type(quantity, '4')
  await user.click(screen.getByRole('button', { name: '生成围板箱方案' }))
}

describe('three final package result pages', () => {
  it('shows the current shell candidate after calculation', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: '载入 MIA 壳体参考尺寸' }))
    await user.click(screen.getByRole('button', { name: '生成包装方案' }))

    const board = screen.getByRole('region', { name: '壳体纸箱包装最终展示' })
    expect(board).toBeVisible()
    expect(screen.getByTestId('selected-candidate-id')).toBeVisible()
    await user.click(screen.getByRole('tab', { name: '装载排布' }))
    expect(within(screen.getByRole('img', { name: '壳体纸箱包装正视图' })).getAllByTestId('direction-fallback-product').length).toBeGreaterThan(0)
    expect(screen.queryByText('查看三维操作与三视图工程图')).not.toBeInTheDocument()
    expect(within(board).queryByText('查看坐标示意')).not.toBeInTheDocument()
  })

  it('shows an assembly placement only after a valid result exists', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: '总成纸箱包装' }))
    expect(screen.queryByRole('region', { name: '总成纸箱包装最终展示' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '载入 MIA 总成参考尺寸' }))
    await user.click(screen.getByRole('button', { name: '生成总成纸箱方案' }))

    const board = screen.getByRole('region', { name: '总成纸箱包装最终展示' })
    await user.click(screen.getByRole('tab', { name: '装载排布' }))
    expect(within(screen.getByRole('img', { name: '总成纸箱包装正视图' })).getAllByTestId('direction-fallback-product')).toHaveLength(1)
    expect(within(board).queryByText('查看坐标示意')).not.toBeInTheDocument()
    expect(within(screen.getByRole('tabpanel')).getByText('产品按箱内空间居中摆位示意')).toBeInTheDocument()
  })

  it('shows the four-placement board-box demonstration in the same result layout', async () => {
    const user = userEvent.setup()
    render(<App />)
    await generateFourPieceBoardBox(user)

    const board = screen.getByRole('region', { name: '围板箱包装最终展示' })
    await user.click(screen.getByRole('tab', { name: '装载排布' }))
    expect(within(screen.getByRole('img', { name: '围板箱包装正视图' })).getAllByTestId('direction-fallback-product')).toHaveLength(4)
    expect(within(board).queryByText('查看坐标示意')).not.toBeInTheDocument()
    expect(within(board).getByText('围板箱三维结构图')).toBeInTheDocument()
  })

  it('updates board-box presentation geometry when another candidate is selected', async () => {
    const user = userEvent.setup()
    render(<App />)
    await generateFourPieceBoardBox(user)
    await user.click(screen.getByRole('tab', { name: '候选方案' }))
    const buttons = screen.getAllByRole('button', { name: '选择候选' })
    const candidates = calculateBoardBox({
      ...createKo11DemoRequest(),
      selectionMode: 'specified-standard',
      specifiedQuantity: 4,
    }).candidates
    const expected = candidates[candidates.length - 1]
    await user.click(buttons[buttons.length - 1])

    expect(screen.getByTestId('board-box-selected-candidate')).toHaveAttribute('data-candidate-id', expected.id)
    await user.click(screen.getByRole('tab', { name: '装载排布' }))
    const front = screen.getByRole('img', { name: '围板箱包装正视图' })
    expect(within(front).getAllByTestId('direction-fallback-product')).toHaveLength(expected.placements.length)
    expect(front).toHaveAttribute('data-product-count', String(expected.placements.length))
  })
})
