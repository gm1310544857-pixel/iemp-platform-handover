import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { ko11DemoRequest } from '../domain/config'
import { calculateBoardBox } from '../engine/calculateBoardBox'
import { BoardBoxExportActions } from '../components/BoardBoxExportActions'

afterEach(cleanup)

function readBlob(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsText(blob)
  })
}

describe('board-box export actions', () => {
  it('exports only the selected KO11 candidate and its V2 fixing concepts', async () => {
    const user = userEvent.setup()
    const result = calculateBoardBox({
      ...ko11DemoRequest,
      selectionMode: 'specified-standard',
      specifiedQuantity: 4,
      rules: { ...ko11DemoRequest.rules, verticalPartitionsEnabled: { ...ko11DemoRequest.rules.verticalPartitionsEnabled, value: true } },
    })
    const candidate = result.candidates.find((item) => item.standard.id === 'WB-05' && item.orientation === 90 && item.installedLayerCount === 2)!
    const alternate = result.candidates.find((item) => item.id !== candidate.id)!
    const blobs: Blob[] = []
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const originalClick = HTMLAnchorElement.prototype.click
    URL.createObjectURL = (blob) => { if (blob instanceof Blob) blobs.push(blob); return 'blob:test' }
    URL.revokeObjectURL = () => undefined
    HTMLAnchorElement.prototype.click = () => undefined
    try {
      const { rerender } = render(<BoardBoxExportActions />)
      expect(screen.getByRole('button', { name: '导出围板箱 JSON' })).toBeDisabled()
      rerender(<BoardBoxExportActions result={result} candidate={alternate} />)
      await user.click(screen.getByRole('button', { name: '导出围板箱 JSON' }))
      await user.click(screen.getByRole('button', { name: '导出围板箱 CSV' }))
      await user.click(screen.getByRole('button', { name: '导出围板箱 SVG' }))
      expect(blobs).toHaveLength(3)
      const json = await readBlob(blobs[0])
      expect(json).toContain('placements')
      expect(json).toContain('fixingDevices')
      expect(json).toContain('horizontalBoard')
      expect(json).toContain('verticalBoards')
      expect(json).toContain('usedSpace')
      expect(json).toContain('remainingSpacePosition')
      expect(json).toContain('palletBaseHeight')
      expect(json).toContain(alternate.id)
      expect(json).not.toContain(candidate.id)
      expect(JSON.parse(json).fixingDevices).toHaveLength(alternate.fixingDevices.length)
      const csv = await readBlob(blobs[1])
      expect(csv).toContain(alternate.id)
      expect(csv).toContain('产品 placement')
      expect(csv).toContain('固定装置 fixing-device')
      expect(csv).toContain('隔板 partition')
      expect(csv).toContain('BOM')
      expect(csv).not.toContain('底部定位支撑')
      expect(csv).not.toContain(candidate.id)
      const svg = await readBlob(blobs[2])
      expect(svg).toContain('<svg')
      expect(svg).toContain('fixingDevices')
      expect(svg).toContain('palletBaseHeight')
      expect(svg).not.toContain('底部定位支撑')
    } finally {
      URL.createObjectURL = originalCreate
      URL.revokeObjectURL = originalRevoke
      HTMLAnchorElement.prototype.click = originalClick
    }
  })

  it('exports the 16 actual fixing devices for the selected four-piece KO11 candidate', async () => {
    const user = userEvent.setup()
    const result = calculateBoardBox({ ...ko11DemoRequest, selectionMode: 'specified-standard', specifiedQuantity: 4 })
    const selected = result.candidates.find((item) => item.standard.id === 'WB-05' && item.orientation === 90 && item.installedLayerCount === 2)!
    const blobs: Blob[] = []
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    const originalClick = HTMLAnchorElement.prototype.click
    URL.createObjectURL = (blob) => { if (blob instanceof Blob) blobs.push(blob); return 'blob:test' }
    URL.revokeObjectURL = () => undefined
    HTMLAnchorElement.prototype.click = () => undefined
    try {
      render(<BoardBoxExportActions result={result} candidate={selected} />)
      await user.click(screen.getByRole('button', { name: '导出围板箱 JSON' }))
      const payload = JSON.parse(await readBlob(blobs[0]))
      expect(payload.fixingDevices).toHaveLength(16)
      expect(payload.singleBoxCapacity).toBe(6)
    } finally {
      URL.createObjectURL = originalCreate
      URL.revokeObjectURL = originalRevoke
      HTMLAnchorElement.prototype.click = originalClick
    }
  })
})
