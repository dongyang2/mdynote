import { describe, expect, it, vi } from 'vitest'

const io = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn() }))
vi.mock('./notebook', () => ({
  readWorkspaceFile: io.read,
  writeWorkspaceFile: io.write,
}))

import { registerImage, syncImageReferences } from './imageIndex'

describe('images.json update', () => {
  it('registerImage 只在索引变化时写入并推进 update', async () => {
    let stored = JSON.stringify({ version: 1, update: 0, images: [] })
    io.read.mockImplementation(async () => stored)
    io.write.mockImplementation(async (_root: string, _path: string, text: string) => {
      stored = text
    })

    await registerImage('root', 'a.md', '.img/x.png', 'x.png', 'id', '.img/x.png')
    expect(io.write).toHaveBeenCalledTimes(1)
    const first = JSON.parse(stored)
    expect(first.update).toBeGreaterThan(0)
    expect(first.images).toHaveLength(1)

    io.write.mockClear()
    await registerImage('root', 'a.md', '.img/x.png', 'x.png', 'id', '.img/x.png')
    expect(io.write).not.toHaveBeenCalled()

    await registerImage('root', 'b.md', '.img/x.png', 'x.png', 'id', '.img/x.png')
    expect(io.write).toHaveBeenCalledTimes(1)
    expect(JSON.parse(stored).update).toBeGreaterThan(first.update)
  })

  it('syncImageReferences 只在引用变化时写入并推进 update', async () => {
    let stored = JSON.stringify({
      version: 1,
      update: 0,
      images: [{
        id: 'id', filename: 'x.png', path: '.img/x.png',
        references: [{ note: 'a.md', link: '.img/x.png' }],
      }],
    })
    io.read.mockImplementation(async () => stored)
    io.write.mockImplementation(async (_root: string, _path: string, text: string) => {
      stored = text
    })

    await syncImageReferences('root', 'b.md', ['.img/x.png'])
    expect(io.write).toHaveBeenCalledTimes(1)
    const first = JSON.parse(stored)
    expect(first.update).toBeGreaterThan(0)

    io.write.mockClear()
    await syncImageReferences('root', 'b.md', ['.img/x.png'])
    expect(io.write).not.toHaveBeenCalled()
  })
})
