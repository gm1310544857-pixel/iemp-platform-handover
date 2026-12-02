import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { ShellPackagingPage } from '../components/ShellPackagingPage'

afterEach(cleanup)

describe('ShellPackagingPage', () => {
  it('organizes generated details into keyboard-operable result tabs', async () => {
    const user = userEvent.setup()
    render(<ShellPackagingPage />)

    await user.click(screen.getByRole('button', { name: '载入 MIA 壳体参考尺寸' }))
    await user.click(screen.getByRole('button', { name: '生成包装方案' }))

    expect(await screen.findByRole('tablist', { name: '详细结果' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: '尺寸明细' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: '装载排布' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: '约束校验' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: '候选方案' })).toBeInTheDocument()
  })

  it('shows a Chinese validation error rather than calculating the blank default product', async () => {
    const user = userEvent.setup()
    render(<ShellPackagingPage />)

    await user.click(screen.getByRole('button', { name: '生成包装方案' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('产品长度必须为正数。')
    expect(alert).not.toHaveTextContent('请输入产品名称。')
  })

  it('does not expose editable automatic carton increments in the standard form', () => {
    render(<ShellPackagingPage />)

    expect(screen.queryByLabelText('长度增量')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('宽度增量')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('高度增量')).not.toBeInTheDocument()
  })

  it('uses only six carton-wall clearances and shows the 3D clearance guide', () => {
    render(<ShellPackagingPage />)

    expect(screen.getByTestId('six-direction-clearance-guide')).toBeInTheDocument()
    const diagram = within(screen.getByRole('img', { name: '壳体纸箱预留距离三维示意图' }))
    expect(diagram.getAllByTestId('clearance-dimension-arrow')).toHaveLength(6)
    for (const label of ['上方预留距离', '下方预留距离', '前侧预留距离', '后侧预留距离', '左侧预留距离', '右侧预留距离']) {
      expect(diagram.getByText(label, { exact: true })).toBeInTheDocument()
    }
    expect(screen.queryByLabelText('前后相邻间隙')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('左右相邻间隙')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('上下相邻间隙')).not.toBeInTheDocument()
  })

  it('loads the MIA reference only after the user explicitly chooses it and keeps weight blank', async () => {
    const user = userEvent.setup()
    render(<ShellPackagingPage />)

    expect(screen.getByLabelText('产品长度')).toHaveValue(null)
    expect(screen.getByLabelText('单件重量')).toHaveValue(null)

    await user.click(screen.getByRole('button', { name: '载入 MIA 壳体参考尺寸' }))

    expect(screen.getByLabelText('产品长度')).toHaveValue(1085)
    expect(screen.getByLabelText('产品宽度')).toHaveValue(548.1)
    expect(screen.getByLabelText('产品高度')).toHaveValue(296.8)
    expect(screen.getByLabelText('单件重量')).toHaveValue(null)
  })

  it('exposes independent values for every carton-wall direction', () => {
    render(<ShellPackagingPage />)

    for (const label of ['前侧预留距离', '后侧预留距离', '左侧预留距离', '右侧预留距离', '上方预留距离', '下方预留距离']) {
      expect(screen.getByLabelText(label)).toHaveAttribute('step', 'any')
    }
  })

  it('immediately recalculates an existing plan after a six-direction clearance changes', async () => {
    const user = userEvent.setup()
    render(<ShellPackagingPage />)

    await user.click(screen.getByRole('button', { name: '载入 MIA 壳体参考尺寸' }))
    await user.selectOptions(screen.getByLabelText('装载模式'), 'specified')
    await user.clear(screen.getByLabelText('指定件数'))
    await user.type(screen.getByLabelText('指定件数'), '1')
    await user.click(screen.getByRole('button', { name: '生成包装方案' }))
    await user.click(screen.getByRole('tab', { name: '尺寸明细' }))
    await screen.findByRole('heading', { name: '推荐壳体纸箱包装方案' })

    await user.clear(screen.getByLabelText('前侧预留距离'))
    await user.type(screen.getByLabelText('前侧预留距离'), '40')

    expect(screen.queryByText('输入参数已调整，以下是旧参数结果；请重新生成。')).not.toBeInTheDocument()
    expect(screen.getByTestId('printable-report')).toHaveTextContent('前/后/左/右/上/下预留：40 mm')
  })

  it('keeps advanced settings collapsed and displays percentage weights with normalization guidance', async () => {
    const user = userEvent.setup()
    render(<ShellPackagingPage />)

    expect(screen.queryByLabelText('最长边上限')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('搜索预算')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '展开高级设置' }))
    expect(screen.getByLabelText('最长边上限')).toBeInTheDocument()
    expect(screen.getByLabelText('搜索预算')).toBeInTheDocument()
    expect(screen.getByLabelText('装箱数量权重')).toHaveValue(40)
    expect(screen.getByText(/总计 100%.*自动按比例归一化/)).toBeInTheDocument()
  })

  it('uses the V3 worker-facing material inputs and keeps bottom thickness engineering controls advanced', async () => {
    const user = userEvent.setup()
    render(<ShellPackagingPage />)

    expect(screen.getByRole('heading', { name: '壳体纸箱设计' })).toBeInTheDocument()
    expect(screen.getByText('输入参数')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '油箱基本信息' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '装载要求' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '六方向预留距离' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '纸箱材料' })).toBeInTheDocument()
    expect(screen.getByLabelText('装载模式')).toHaveValue('automatic')
    expect(screen.queryByLabelText('纸箱箱型')).not.toBeInTheDocument()
    expect(screen.getByLabelText('纸板层数')).toHaveValue(7)
    expect(screen.getByLabelText('纸板厚度')).toHaveValue(7.5)
    expect(screen.queryByLabelText('箱底有效厚度单独设置')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '展开高级设置' }))
    await user.click(screen.getByLabelText('箱底有效厚度单独设置'))
    expect(screen.getByLabelText('箱底有效厚度')).toHaveValue(7.5)

    await user.clear(screen.getByLabelText('箱底有效厚度'))
    await user.type(screen.getByLabelText('箱底有效厚度'), '10')
    await user.clear(screen.getByLabelText('纸板厚度'))
    await user.type(screen.getByLabelText('纸板厚度'), '9')
    expect(screen.getByLabelText('箱底有效厚度')).toHaveValue(10)
  })

  it('calculates a specified five-piece plan without a product name field and switches the selected candidate', async () => {
    const user = userEvent.setup()
    render(<ShellPackagingPage />)

    expect(screen.queryByLabelText('产品名称')).not.toBeInTheDocument()
    await user.clear(screen.getByLabelText('产品长度'))
    await user.type(screen.getByLabelText('产品长度'), '400')
    await user.clear(screen.getByLabelText('产品宽度'))
    await user.type(screen.getByLabelText('产品宽度'), '300')
    await user.clear(screen.getByLabelText('产品高度'))
    await user.type(screen.getByLabelText('产品高度'), '200')
    await user.selectOptions(screen.getByLabelText('装载模式'), 'specified')
    const quantity = screen.getByLabelText('指定件数')
    await user.clear(quantity)
    await user.type(quantity, '5')
    await user.click(screen.getByRole('button', { name: '生成包装方案' }))

    await user.click(screen.getByRole('tab', { name: '尺寸明细' }))
    expect(await screen.findByTestId('recommended-quantity')).toHaveTextContent('5 件')
    await user.click(screen.getByRole('tab', { name: '候选方案' }))
    const candidateRows = screen.getAllByRole('button', { name: /选择方案 \d+/ })
    expect(candidateRows.length).toBeGreaterThan(1)
    await user.click(candidateRows[1])
    expect(screen.getByTestId('selected-candidate-id')).toHaveAttribute('data-candidate-id', candidateRows[1].getAttribute('data-candidate-id'))
  })

  it('presents the result as a recommendation with parallel inner and outer dimension cards', async () => {
    const user = userEvent.setup()
    render(<ShellPackagingPage />)

    await user.click(screen.getByRole('button', { name: '载入 MIA 壳体参考尺寸' }))
    await user.selectOptions(screen.getByLabelText('装载模式'), 'automatic')
    await user.click(screen.getByRole('button', { name: '生成包装方案' }))

    await user.click(screen.getByRole('tab', { name: '尺寸明细' }))
    expect(await screen.findByRole('heading', { name: '推荐壳体纸箱包装方案' })).toBeInTheDocument()
    expect(screen.getByText(/内尺寸（长×短×高）/)).toBeInTheDocument()
    expect(screen.getAllByText(/箱身外尺寸（不含盖/).length).toBeGreaterThan(0)
    expect(screen.getByText('装箱摆放说明')).toBeInTheDocument()
    expect(screen.getByText('纸箱材料摘要')).toBeInTheDocument()
    expect(screen.getAllByText(/箱盖、完整包装外尺寸及实际包装强度均需人工确认/).length).toBeGreaterThan(0)
    await user.click(screen.getByRole('tab', { name: '约束校验' }))
    expect(screen.getByRole('region', { name: '约束校验' })).toHaveTextContent('箱身长边')
  })
})
