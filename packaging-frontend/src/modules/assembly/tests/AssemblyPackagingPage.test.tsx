import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import App from '../../../App'

afterEach(cleanup)

describe('Tank ASSY carton module', () => {
  it('opens from the second module and calculates the MIA reference dimensions', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: '总成纸箱包装' }))
    expect(screen.getByRole('heading', { name: '总成纸箱设计' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '载入 MIA 总成参考尺寸' }))
    await user.click(screen.getByRole('button', { name: '生成总成纸箱方案' }))
    await user.click(screen.getByRole('tab', { name: '尺寸明细' }))

    expect(await screen.findByRole('heading', { name: '总成纸箱包装推荐结果' })).toBeInTheDocument()
    expect(screen.getByText('新推荐总成纸箱')).toBeInTheDocument()
    expect(screen.getByTestId('assembly-outer-dimensions')).toHaveTextContent('1270 × 570 × 335 mm')
    expect(screen.getByText('13.8 kg')).toBeInTheDocument()
  })

  it('uses the shared six-direction clearance illustration for the assembly carton', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: '总成纸箱包装' }))

    expect(screen.getByTestId('six-direction-clearance-guide')).toBeInTheDocument()
    const diagram = within(screen.getByRole('img', { name: '总成纸箱预留距离三维示意图' }))
    expect(diagram.getAllByTestId('clearance-dimension-arrow')).toHaveLength(6)
    expect(diagram.getByText('上方预留距离', { exact: true })).toBeInTheDocument()
    expect(diagram.getByText('下方预留距离', { exact: true })).toBeInTheDocument()
  })

  it('blocks invalid dimensions but lets an empty optional weight calculate', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: '总成纸箱包装' }))
    await user.click(screen.getByRole('button', { name: '生成总成纸箱方案' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('产品长度必须为正数。')

    await user.type(screen.getByLabelText('产品长度'), '1400')
    await user.type(screen.getByLabelText('产品宽度'), '600')
    await user.type(screen.getByLabelText('产品高度'), '400')
    await user.click(screen.getByRole('button', { name: '生成总成纸箱方案' }))
    await user.click(screen.getByRole('tab', { name: '尺寸明细' }))

    expect((await screen.findAllByText('推荐新箱：尺寸已计算，箱型结构待确认。')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('重量：未提供').length).toBeGreaterThan(0)
    expect(screen.getByTestId('assembly-outer-dimensions')).toHaveTextContent('1425 × 625 × 430 mm')
  })

  it('recalculates immediately from six editable gaps without displaying a gap scheme selector', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: '总成纸箱包装' }))
    expect(screen.queryByLabelText('间隙方案')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '恢复 MIA 参考间隙' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '载入 MIA 总成参考尺寸' }))
    await user.click(screen.getByRole('tab', { name: '尺寸明细' }))
    expect(await screen.findByText('新推荐总成纸箱')).toBeInTheDocument()
    expect(screen.getByLabelText('前侧预留距离')).toHaveValue(3.5)

    const setValue = async (label: string, value: string) => {
      const input = screen.getByLabelText(label)
      await user.clear(input)
      await user.type(input, value)
    }
    await setValue('前侧预留距离', '10')
    await setValue('后侧预留距离', '15')
    await setValue('左侧预留距离', '12')
    await setValue('右侧预留距离', '12')
    await setValue('下方预留距离', '20')
    await setValue('上方预留距离', '25')

    expect((await screen.findAllByText('推荐新箱：尺寸已计算，箱型结构待确认。')).length).toBeGreaterThan(0)
    expect(screen.getByTestId('assembly-required-inner-dimensions')).toHaveTextContent('1275 × 575 × 355 mm')
    expect(screen.getByTestId('assembly-outer-dimensions')).toHaveTextContent('1290 × 590 × 370 mm')
  })

  it('exposes isolated structural reference parameters only in advanced settings and recalculates on change', async () => {
    const user = userEvent.setup()
    render(<App />)

    await user.click(screen.getByRole('button', { name: '总成纸箱包装' }))
    expect(screen.queryByLabelText('有效纸板厚度')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '展开纸箱结构参数' }))
    expect(screen.getByLabelText('纸板层数')).toHaveValue(7)
    expect(screen.getByLabelText('有效纸板厚度')).toHaveValue(7.5)
    expect(screen.queryByLabelText('高度结构增量')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '载入 MIA 总成参考尺寸' }))
    await user.clear(screen.getByLabelText('前侧预留距离'))
    await user.type(screen.getByLabelText('前侧预留距离'), '10')
    await user.clear(screen.getByLabelText('后侧预留距离'))
    await user.type(screen.getByLabelText('后侧预留距离'), '15')
    await user.clear(screen.getByLabelText('有效纸板厚度'))
    await user.type(screen.getByLabelText('有效纸板厚度'), '8')

    await user.click(screen.getByRole('tab', { name: '尺寸明细' }))
    expect(await screen.findByTestId('assembly-outer-dimensions')).toHaveTextContent('1295 × 575 × 340 mm')
  })
})
