import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import App from '../../../App'
import { ko11DemoRequest } from '../domain/config'
import { calculateBoardBox } from '../engine/calculateBoardBox'

afterEach(cleanup)
const openResultTab = (user: ReturnType<typeof userEvent.setup>, name: string) => user.click(screen.getByRole('tab', { name }))

describe('board-box packaging module', () => {
  it('shows six directional structure inputs and keeps detailed rules editable', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: '围板箱包装' }))
    const structure = screen.getByText('包装结构', { selector: 'summary' })
    await user.click(structure)
    await user.click(screen.getByText('间隙参数', { selector: 'summary' }))
    await user.click(screen.getByText('高级约束', { selector: 'summary' }))

    const primary = structure.parentElement!.querySelector(':scope > .form-section')!
    expect(within(primary as HTMLElement).getAllByRole('spinbutton').map(input => input.getAttribute('aria-label'))).toEqual([
      '前侧固定件厚度', '后侧固定件厚度', '左侧固定件厚度', '右侧固定件厚度', '上方缓冲厚度', '下方底座高度',
    ])
    expect(screen.getByLabelText('前侧固定件厚度')).toHaveValue(20)
    expect(screen.getByLabelText('后侧固定件厚度')).toHaveValue(20)
    expect(screen.getByLabelText('左侧固定件厚度')).toHaveValue(20)
    expect(screen.getByLabelText('右侧固定件厚度')).toHaveValue(20)
    expect(screen.getByLabelText('长度方向箱壁安装余量')).toHaveValue(0)
    expect(screen.getByLabelText('宽度方向箱壁安装余量')).toHaveValue(0)
    expect(screen.getByLabelText('下方底座高度')).toHaveValue(120)
    expect(screen.getByLabelText('上方缓冲厚度')).toHaveValue(0)
    const details = screen.getByText('结构细节', { selector: 'summary' })
    expect(details.parentElement).not.toHaveAttribute('open')
    await user.click(details)
    expect(details.parentElement).toHaveAttribute('open')
    expect(screen.getByLabelText('水平层板厚度')).toHaveValue(0)
    expect(screen.getByLabelText('层间支撑结构高度')).toHaveValue(0)
    expect(screen.getByLabelText('顶部净空')).toHaveValue(0)
    expect(screen.getByLabelText('顶盖结构增量')).toHaveValue(0)
    expect(screen.getByLabelText('启用竖向隔板')).toBeChecked()
    expect(screen.getByLabelText('竖向隔板厚度')).toHaveValue(5)
    expect(screen.getByLabelText('竖向隔板安装间隙')).toHaveValue(5)
    expect(screen.getByLabelText('层数搜索上限')).toHaveAttribute('max', '3')
    expect(screen.getByLabelText('水平层板材料（可选）')).toHaveValue('')
    expect(screen.getByLabelText('竖向隔板材料（可选）')).toHaveValue('')
    expect(screen.queryByLabelText(/产品边距|产品相邻间隙|底部支撑|层间隔离/)).not.toBeInTheDocument()
  })

  it('explains the KO11 six-piece three-layer candidate using V2 installed layers', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: '围板箱包装' }))
    await user.click(screen.getByRole('button', { name: '载入 KO11 演示参数' }))
    await user.selectOptions(screen.getByLabelText('装载模式'), 'specified')
    const quantity = screen.getByLabelText('实际产品数量')
    await user.clear(quantity)
    await user.type(quantity, '6')
    await user.click(screen.getByRole('button', { name: '生成围板箱方案' }))

    await openResultTab(user, '候选方案')
    const table = screen.getByRole('table', { name: '围板箱候选方案' })
    const sixPieceRows = within(table).getAllByRole('row').filter(row => row.textContent?.includes('6 件 · 3 层'))
    expect(sixPieceRows.length).toBeGreaterThan(0)
    expect(sixPieceRows[0]).toHaveTextContent('2 件/层')
    expect(sixPieceRows[0]).toHaveTextContent('WLH+')
    await openResultTab(user, '尺寸明细')
    expect(screen.getByText('单层网格 2 列 × 1 排，每层装载 2 件')).toBeInTheDocument()
  })

  it.each([['9', '6 + 3'], ['5', '4 + 1']])('shows KO11 split advice for %s pieces', async (count, split) => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: '围板箱包装' }))
    await user.click(screen.getByRole('button', { name: '载入 KO11 演示参数' }))
    await user.selectOptions(screen.getByLabelText('装载模式'), 'specified')
    const quantity = screen.getByLabelText('实际产品数量')
    await user.clear(quantity)
    await user.type(quantity, count)
    await user.click(screen.getByRole('button', { name: '生成围板箱方案' }))

    expect((await screen.findAllByText(`建议拆分：${split} 件/箱`)).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/单箱最大容量 6 件/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/不构成工程批准/).length).toBeGreaterThan(0)
    await openResultTab(user, '候选方案')
    expect(screen.queryByText('当前硬约束未产生可行围板箱候选，请检查尺寸、数量或筛选条件。')).not.toBeInTheDocument()
  })

  it('uses one in-page navigation and routes through all four modules', async () => {
    const user = userEvent.setup()
    render(<App />)

    expect(screen.queryByRole('navigation', { name: '模块切换' })).not.toBeInTheDocument()
    let navigation = screen.getByRole('navigation', { name: '包装模块' })
    expect(within(navigation).getAllByRole('button')).toHaveLength(4)
    expect(within(navigation).getByRole('button', { name: '壳体纸箱包装' })).toHaveAttribute('aria-current', 'page')

    await user.click(within(navigation).getByRole('button', { name: '围板箱包装' }))
    expect(screen.getByRole('heading', { name: '围板箱包装设计' })).toBeInTheDocument()
    navigation = screen.getByRole('navigation', { name: '包装模块' })
    expect(within(navigation).getByRole('button', { name: '围板箱包装' })).toHaveAttribute('aria-current', 'page')

    await user.click(within(navigation).getByRole('button', { name: '总成纸箱包装' }))
    expect(screen.getByRole('heading', { name: '总成纸箱设计' })).toBeInTheDocument()
    navigation = screen.getByRole('navigation', { name: '包装模块' })
    expect(within(navigation).getByRole('button', { name: '总成纸箱包装' })).toHaveAttribute('aria-current', 'page')

    await user.click(within(navigation).getByRole('button', { name: '料架包装' }))
    expect(screen.getByRole('heading', { name: '料架包装设计' })).toBeInTheDocument()
    navigation = screen.getByRole('navigation', { name: '包装模块' })
    expect(within(navigation).getByRole('button', { name: '料架包装' })).toHaveAttribute('aria-current', 'page')

    await user.click(within(navigation).getByRole('button', { name: '壳体纸箱包装' }))
    expect(screen.getByRole('heading', { name: '壳体纸箱设计' })).toBeInTheDocument()
  })

  it('opens the third navigation module and loads clearly-labelled KO11 demo parameters', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: '围板箱包装' }))
    expect(screen.getByRole('heading', { name: '围板箱包装设计' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '载入 KO11 演示参数' }))
    expect(screen.getByLabelText('产品长度')).toHaveValue(976)
    expect(screen.getByText(/仅用于演示/)).toBeInTheDocument()
  })

  it('calculates a specified four-piece KO11 result and keeps its engineering status pending', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: '围板箱包装' }))
    await user.click(screen.getByRole('button', { name: '载入 KO11 演示参数' }))
    await user.selectOptions(screen.getByLabelText('装载模式'), 'specified')
    const quantity = screen.getByLabelText('实际产品数量')
    await user.clear(quantity)
    await user.type(quantity, '4')
    await user.click(screen.getByRole('button', { name: '生成围板箱方案' }))

    expect(await screen.findByRole('heading', { name: '围板箱包装推荐结果' })).toBeInTheDocument()
    await openResultTab(user, '尺寸明细')
    expect(screen.getByText(/末层实际装载数量：/)).toBeInTheDocument()
    expect(screen.getByText(/固定装置：\d+ 个/)).toBeInTheDocument()
    expect(screen.queryByText(/无 R3F\/SVG/)).not.toBeInTheDocument()
    await openResultTab(user, '候选方案')
    const table = screen.getByRole('table', { name: '围板箱候选方案' })
    expect(within(table).getAllByText('WB-05').length).toBeGreaterThan(0)
    const currentRow = within(table).getByRole('button', { name: '选择候选', pressed: true }).closest('tr')!
    expect(currentRow).toHaveAttribute('data-current', 'true')
    await openResultTab(user, '约束校验')
    expect(within(screen.getByRole('tabpanel')).getAllByText('待确认', { exact: true }).length).toBeGreaterThan(0)
    await openResultTab(user, '尺寸明细')
    const candidateDetails = screen.getByRole('tabpanel')
    expect(within(candidateDetails).getByText('几何预选，工程待验证')).toBeVisible()
    expect(within(candidateDetails).getByText(/实际产品数量：4；/)).toBeVisible()
  })

  it('does not expose a preset four-piece structural demo entry', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: '围板箱包装' }))

    expect(screen.queryByRole('button', { name: '查看四件两层结构图示例' })).not.toBeInTheDocument()
    expect(screen.queryByText('先看三维结构效果')).not.toBeInTheDocument()
  })

  it('supports automatic mode, manual height validation, advanced options and candidate switching', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: '围板箱包装' }))
    await user.click(screen.getByRole('button', { name: '载入 KO11 演示参数' }))
    expect(screen.getByLabelText('装载模式')).toHaveValue('automatic')

    await user.click(screen.getByLabelText('手动外高'))
    const height = screen.getByLabelText('外部高度（mm）')
    await user.clear(height)
    await user.type(height, '1082')
    await user.click(screen.getByRole('button', { name: '生成围板箱方案' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('加工档位')

    await user.click(screen.getByText('高级约束', { selector: 'summary' }))
    expect(screen.getByLabelText('仅使用已实测内净尺寸')).toBeInTheDocument()
    expect(screen.queryByLabelText(/螺栓坐标|捆扎坐标|管路坐标|隔板位置/)).not.toBeInTheDocument()

    await user.clear(height)
    await user.type(height, '1100')
    await user.click(screen.getByRole('button', { name: '生成围板箱方案' }))
    await openResultTab(user, '候选方案')
    const alternatives = screen.getAllByRole('button', { name: '选择候选' })
    await user.click(alternatives[alternatives.length - 1])
    expect(screen.getByTestId('board-box-selected-candidate')).toHaveAttribute('data-candidate-id', expect.stringMatching(/^WB-/))
  })

  it('shows missing product weight as a pending result rather than inventing a total', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: '围板箱包装' }))
    await user.click(screen.getByRole('button', { name: '载入 KO11 演示参数' }))
    const weight = screen.getByLabelText('产品重量（kg，可选）')
    await user.clear(weight)
    await user.click(screen.getByRole('button', { name: '生成围板箱方案' }))

    await openResultTab(user, '尺寸明细')
    expect(await screen.findByText('总产品重量：待提供')).toBeInTheDocument()
    expect(screen.getAllByText(/待确认|待验证/).length).toBeGreaterThan(0)
  })

  it('marks an existing result stale after a V2 rule update', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: '围板箱包装' }))
    await user.click(screen.getByRole('button', { name: '载入 KO11 演示参数' }))
    await user.click(screen.getByRole('button', { name: '生成围板箱方案' }))
    await user.click(screen.getByText('间隙参数', { selector: 'summary' }))

    const topClearance = screen.getByLabelText('顶部净空')
    await user.clear(topClearance)
    await user.type(topClearance, '10')

    await openResultTab(user, '尺寸明细')
    expect(screen.getByText('输入已修改，以下结果已过期；请重新生成后用于决策。')).toBeInTheDocument()
  })

  it('does not render candidate rejection rows when input validation fails', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: '围板箱包装' }))
    await user.click(screen.getByRole('button', { name: '生成围板箱方案' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('产品长、宽、高必须为正数。')
    expect(screen.queryByLabelText('围板箱候选结果')).not.toBeInTheDocument()
    expect(screen.queryByText('没有满足当前硬约束的候选')).not.toBeInTheDocument()
  })

  it('renders each engine candidate as a selectable orientation and layer result', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: '围板箱包装' }))
    await user.click(screen.getByRole('button', { name: '载入 KO11 演示参数' }))
    await user.click(screen.getByRole('button', { name: '生成围板箱方案' }))

    const expected = calculateBoardBox(ko11DemoRequest).candidates
    await openResultTab(user, '候选方案')
    const selectButtons = await screen.findAllByRole('button', { name: '选择候选' })
    expect(selectButtons).toHaveLength(expected.length)
    await user.click(selectButtons[selectButtons.length - 1])
    expect(screen.getByTestId('board-box-selected-candidate')).toHaveAttribute('data-candidate-id', expected[expected.length - 1].id)
  })

  it('labels standards excluded by measured-inner-only filtering with the filter reason', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: '围板箱包装' }))
    await user.click(screen.getByRole('button', { name: '载入 KO11 演示参数' }))
    await user.click(screen.getByText('高级约束', { selector: 'summary' }))
    await user.click(screen.getByLabelText('仅使用已实测内净尺寸'))
    await user.click(screen.getByRole('button', { name: '生成围板箱方案' }))

    await openResultTab(user, '候选方案')
    expect((await screen.findAllByText(/因“仅使用已实测内净尺寸”筛选，未生成候选/)).length).toBe(7)
    expect(screen.getAllByText('WB-05')).toHaveLength(7)
  })
})
