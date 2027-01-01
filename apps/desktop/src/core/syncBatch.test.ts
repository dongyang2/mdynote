import { describe, expect, it, vi } from 'vitest'
import { processSyncCopies, type Keep } from './syncBatch'
import type { SyncSnapshot } from './syncConflict'

function batch(texts: string[]) {
  let originalText = 'a'
  const paths = texts.map((_, i) => `目录/a.b.sync-conflict-20261222-18300${i}-ABCDEFG.md`)
  const time = Date.now()
  const read = async (copy: string): Promise<SyncSnapshot> => ({
    original: '目录/a.b.md', copy, originalText, copyText: texts[paths.indexOf(copy)],
    originalTime: time, copyTime: time,
  })
  const choose = vi.fn(async (): Promise<Keep | 'later'> => 'later')
  const resolve = vi.fn(async (snapshot: SyncSnapshot, keep: Keep) => {
    if (keep === 'copy') originalText = snapshot.copyText
  })
  const access = { read, choose, resolve, safe: () => true, warn: vi.fn(), sourceExists: vi.fn(async () => true) }
  return { paths, access, current: () => originalText }
}

function configBatch(original: string, initial: string, texts: string[]) {
  let originalText = initial
  const dot = original.lastIndexOf('.')
  const base = original.slice(0, dot)
  const ext = original.slice(dot)
  const paths = texts.map((_, i) => `${base}.sync-conflict-20261222-18300${i}-ABCDEFG${ext}`)
  const time = Date.now()
  const read = async (copy: string): Promise<SyncSnapshot> => ({
    original, copy, originalText, copyText: texts[paths.indexOf(copy)],
    originalTime: time, copyTime: time,
  })
  const choose = vi.fn(async (): Promise<Keep | 'later'> => 'later')
  const resolve = vi.fn(async (snapshot: SyncSnapshot, keep: Keep) => {
    if (keep === 'copy') originalText = snapshot.copyText
  })
  const access = { read, choose, resolve, safe: () => true, warn: vi.fn(), sourceExists: vi.fn(async () => true) }
  return { paths, access, current: () => originalText }
}

function metaBatch(texts: string[]) {
  return configBatch('.mdynote/sync/meta.yaml', 'version: 1\nupdate: 100\nfolders: []\nnotes: []\n', texts)
}

describe('批量同步冲突', () => {
  it('多个副本先找完整增量版本，换位后重读原件，保留原路径', async () => {
    const { paths, access, current } = batch(['a\nb', 'a\nb\nc', 'a'])
    const result = await processSyncCopies(paths, access)
    expect(access.choose).not.toHaveBeenCalled()
    expect(current()).toBe('a\nb\nc')
    expect(access.resolve.mock.calls.map(([s, keep]) => [s.originalText, keep])).toEqual([
      ['a', 'copy'], ['a\nb\nc', 'original'], ['a\nb\nc', 'original'],
    ])
    expect([...result.changed]).toEqual(['目录/a.b.md'])
  })
  it('各自增加不同内容时不按扫描顺序覆盖；稍后保留整组', async () => {
    const { paths, access } = batch(['a\nb', 'a\nc'])
    const result = await processSyncCopies(paths, access)
    expect(access.choose).toHaveBeenCalledOnce()
    expect(access.resolve).not.toHaveBeenCalled()
    expect([...result.pending]).toEqual(['目录/a.b.md'])
  })
  it('手动保留副本，选择后发现本地有编辑则暂缓', async () => {
    const { paths, access } = batch(['b'])
    access.choose.mockResolvedValue('copy')
    access.safe = vi.fn().mockReturnValueOnce(true).mockReturnValue(false)
    await processSyncCopies(paths, access)
    expect(access.resolve).not.toHaveBeenCalled()
    access.safe = () => true
    await processSyncCopies(paths, access)
    expect(access.resolve).toHaveBeenCalledWith(expect.objectContaining({ copy: paths[0] }), 'copy')
  })
  it('原文件不存在时保留副本，不读取、不提示、不替换', async () => {
    const { paths, access, current } = batch(['a\nb'])
    access.sourceExists.mockResolvedValue(false)
    const result = await processSyncCopies(paths, access)
    expect(access.sourceExists).toHaveBeenCalledWith('目录/a.b.md', paths[0])
    expect(access.choose).not.toHaveBeenCalled()
    expect(access.resolve).not.toHaveBeenCalled()
    expect(access.warn).not.toHaveBeenCalled()
    expect([...result.pending]).toEqual(['目录/a.b.md'])
    expect(current()).toBe('a')
  })
  it('meta.yaml 冲突不询问用户，按 update 直接取最新整份', async () => {
    const newer = 'version: 1\nupdate: 300\nfolders: []\nnotes: []\n'
    const middle = 'version: 1\nupdate: 200\nfolders: []\nnotes: []\n'
    const { paths, access, current } = metaBatch([middle, newer])
    const result = await processSyncCopies(paths, access)
    expect(access.choose).not.toHaveBeenCalled()
    expect(access.resolve).toHaveBeenCalled()
    expect(current()).toContain('update: 300')
    expect([...result.changed]).toEqual(['.mdynote/sync/meta.yaml'])
  })
  it('meta.yaml 多个副本 update 和 mtime 都相同也不询问用户', async () => {
    const first = 'version: 1\nupdate: 100\nfolders: []\nnotes:\n  - {path: a.md, title: A}\n'
    const second = 'version: 1\nupdate: 100\nfolders: []\nnotes:\n  - {path: b.md, title: B}\n'
    const { paths, access } = metaBatch([first, second])
    await processSyncCopies(paths, access)
    expect(access.choose).not.toHaveBeenCalled()
  })
  it('images.json 冲突不询问用户，按 update 直接取最新整份', async () => {
    const build = (update: number, note = 'a.md') => JSON.stringify({
      version: 1,
      update,
      images: [{ id: 'hash', filename: 'x.png', path: '.img/x.png', references: [{ note, link: '.img/x.png' }] }],
    })
    const { paths, access, current } = configBatch('.mdynote/sync/images.json', build(100), [build(200), build(300)])
    const result = await processSyncCopies(paths, access)
    expect(access.choose).not.toHaveBeenCalled()
    expect(access.resolve).toHaveBeenCalled()
    expect(current()).toContain('"update":300')
    expect([...result.changed]).toEqual(['.mdynote/sync/images.json'])
  })
  it('images.json 多个副本 update 和 mtime 都相同也不询问用户', async () => {
    const build = (note: string) => JSON.stringify({
      version: 1,
      update: 100,
      images: [{ id: 'hash', filename: 'x.png', path: '.img/x.png', references: [{ note, link: '.img/x.png' }] }],
    })
    const { paths, access } = configBatch('.mdynote/sync/images.json', build('a.md'), [build('b.md'), build('c.md')])
    await processSyncCopies(paths, access)
    expect(access.choose).not.toHaveBeenCalled()
  })
  it('回收站错误只提示，不尝试永久删除', async () => {
    const { paths, access } = batch(['a'])
    access.resolve.mockRejectedValue(new Error('回收失败'))
    const result = await processSyncCopies(paths, access)
    expect(access.warn).toHaveBeenCalledOnce()
    expect(access.resolve).toHaveBeenCalledOnce()
    expect(result.pending.size).toBe(1)
  })
})
