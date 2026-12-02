import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import App from '../App'

afterEach(cleanup)

const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement

describe('decimal measurement inputs across packaging plans', () => {
  it('accepts fractional shell weight and dimension limits in the browser form', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: '载入 MIA 壳体参考尺寸' }))
    await user.click(screen.getByRole('button', { name: '展开高级设置' }))

    fireEvent.change(input('单件重量'), { target: { value: '13.875' } })
    fireEvent.change(input('最长边上限'), { target: { value: '1999.5' } })
    fireEvent.change(input('首选外高'), { target: { value: '999.25' } })
    fireEvent.change(input('前侧预留距离'), { target: { value: '10.125' } })
    fireEvent.change(input('装箱数量权重'), { target: { value: '40.125' } })

    expect(input('单件重量').checkValidity()).toBe(true)
    expect(input('最长边上限').checkValidity()).toBe(true)
    expect(input('首选外高').checkValidity()).toBe(true)
    expect(input('前侧预留距离').checkValidity()).toBe(true)
    expect(input('装箱数量权重').checkValidity()).toBe(true)
    expect(input('装箱数量权重')).toHaveValue(40.125)
    await user.click(screen.getByRole('button', { name: '生成包装方案' }))
    expect(await screen.findByTestId('printable-report')).toHaveTextContent('10.125 mm')
    expect(screen.getByTestId('printable-report')).toHaveTextContent('13.875 kg')
  })

  it('keeps fractional assembly dimensions and gaps in the calculated carton', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: '总成纸箱包装' }))
    await user.click(screen.getByRole('button', { name: '载入 MIA 总成参考尺寸' }))

    fireEvent.change(input('产品长度'), { target: { value: '1248.25' } })
    fireEvent.change(input('前侧预留距离'), { target: { value: '4.125' } })

    expect(input('产品长度').checkValidity()).toBe(true)
    expect(input('前侧预留距离').checkValidity()).toBe(true)
    await user.click(screen.getByRole('tab', { name: '尺寸明细' }))
    expect(input('产品长度')).toHaveValue(1248.25)
    expect(input('前侧预留距离')).toHaveValue(4.125)
    expect(screen.getByTestId('assembly-outer-dimensions')).toHaveTextContent('1275 × 570 × 335 mm')
  })

  it('accepts independent fractional board-box fixing values in the browser form', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: '围板箱包装' }))
    await user.click(screen.getByRole('button', { name: '载入 KO11 演示参数' }))
    await user.click(screen.getByText('包装结构', { selector: 'summary' }))
    await user.click(screen.getByText('结构细节', { selector: 'summary' }))

    fireEvent.change(input('前侧固定件厚度'), { target: { value: '20.25' } })
    fireEvent.change(input('后侧固定件厚度'), { target: { value: '20.125' } })
    fireEvent.change(input('水平层板厚度'), { target: { value: '2.5' } })

    expect(input('前侧固定件厚度')).toHaveValue(20.25)
    expect(input('后侧固定件厚度')).toHaveValue(20.125)
    expect(input('前侧固定件厚度').checkValidity()).toBe(true)
    expect(input('后侧固定件厚度').checkValidity()).toBe(true)
    expect(input('水平层板厚度').checkValidity()).toBe(true)
    await user.click(screen.getByRole('button', { name: '生成围板箱方案' }))
    expect(await screen.findByRole('heading', { name: '围板箱包装推荐结果' })).toBeInTheDocument()
  })

  it('shows a fractional board-box unit weight without rounding it to hundredths', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: '围板箱包装' }))
    await user.click(screen.getByRole('button', { name: '载入 KO11 演示参数' }))
    await user.selectOptions(screen.getByLabelText('装载模式'), 'specified')
    fireEvent.change(input('产品重量（kg，可选）'), { target: { value: '13.875' } })
    await user.click(screen.getByRole('button', { name: '生成围板箱方案' }))
    await user.click(screen.getByRole('tab', { name: '尺寸明细' }))

    expect(await screen.findByText('总产品重量：13.875 kg')).toBeInTheDocument()
  })
})
