import { describe, expect, it } from 'vitest'
import { decideSyncConflict, type SyncSnapshot } from './syncConflict'

const now = 1_800_000_000_000
const idle = now - 600_000
function decide(originalText: string, copyText: string, options: Partial<SyncSnapshot> = {}) {
  return decideSyncConflict({
    original: '目录/我的日记.md', copy: '目录/我的日记.sync-conflict-20261222-190102-ABCDEFG.md',
    originalText, copyText, originalTime: now, copyTime: now - 1, ...options,
  }, now)
}

describe('Syncthing 版本选择', () => {
  it('同内容也先判闲置：较旧一方闲置满十分钟就由较新者胜出', () => {
    expect(decide('a\r\nb', 'a\nb', { originalTime: idle - 1, copyTime: idle })).toBe('copy')
    expect(decide('a', 'a', { originalTime: idle, copyTime: idle - 1 })).toBe('original')
    expect(decide('a\r\nb', 'a\nb')).toBe('original')
    expect(decide('', '')).toBe('original')
  })

  it('新增整行可以在中间、开头或末尾，保留更多的一份，保留重复行的数量和顺序', () => {
    expect(decide('A\nA\nB', 'A\nX\nA\nB')).toBe('copy')
    expect(decide('X\nA\nB\nC', 'A\nB', { original: 'x.txt' })).toBe('original')
    expect(decide('A\nA\nB', 'A\nX\nB\nC')).toBe('manual')
    expect(decide('A\nB', 'B\nC\nA')).toBe('manual')
    expect(decide('A', 'ABC')).toBe('manual')
  })

  it('闲置优先于增量：即使增量版本更旧，也让较新的版本取代', () => {
    expect(decide('A\nB\nC', 'A\nB', { originalTime: idle - 1, copyTime: idle })).toBe('copy')
    expect(decide('A\nB', 'A\nB\nC', { originalTime: idle, copyTime: idle - 1 })).toBe('original')
  })

  it('只要较旧一方闲置满十分钟，修改差异就由较新者胜出', () => {
    expect(decide('A', 'B', { originalTime: idle - 1, copyTime: idle })).toBe('copy')
    expect(decide('A', 'B', { originalTime: idle, copyTime: idle - 1 })).toBe('original')
    expect(decide('A', 'B', { originalTime: idle - 100, copyTime: idle })).toBe('copy')
    expect(decide('A', 'B', { originalTime: idle, copyTime: now })).toBe('copy')
    expect(decide('A', 'B', { originalTime: now, copyTime: idle })).toBe('original')
  })

  it('修改时间未知、相等或都未闲置时不自动处理', () => {
    expect(decide('A', 'B')).toBe('manual')
    expect(decide('A', 'B', { originalTime: idle, copyTime: idle })).toBe('manual')
    expect(decide('A', 'B', { originalTime: idle - 1, copyTime: 0 })).toBe('manual')
    expect(decide('A', 'B', { originalTime: idle - 1, copyTime: NaN })).toBe('manual')
  })

  it('笔记头都有 modified 时，直接取较新的整份（不看 mtime、ID、空白或正文差异）', () => {
    const older = '---\nid: a\nmodified: 2026-12-25T13:00:00+08:00\n---\n\n正文'
    const newer = '---\nid: b\nmodified: 2026-12-25T14:00:00+08:00\n---\n\n'
    expect(decide(older, newer, { originalTime: now, copyTime: idle })).toBe('copy')
    expect(decide(newer, older, { originalTime: idle, copyTime: now })).toBe('original')
  })

  it('笔记 modified 缺失或相等时退回原有内容冲突规则', () => {
    const base = '---\nid: a\nmodified: 2026-12-25T13:00:00+08:00\n---\n\nA'
    const later = base.replace('13:00:00', '14:00:00')
    expect(decide(base, base + '\n追加')).toBe('copy')
    expect(decide(base, later.replace('\nA', '\nB'))).toBe('copy')
    expect(decide(base, base.replace(/modified: .*\n/, ''))).toBe('manual')
    expect(decide(later, base)).toBe('original')
  })

  it('拒绝自动丢弃不同 ID、无法解析的头部或单边空白版本', () => {
    const older = { originalTime: idle - 1, copyTime: idle }
    const md = '---\nid: a\n---\n\n正文'
    expect(decide(md, md + '\n新内容')).toBe('copy')
    expect(decide(md, md.replace('id: a', 'id: b'), older)).toBe('manual')
    expect(decide('正文', md, older)).toBe('manual')
    expect(decide('---\nid: [\n---\n正文', md, older)).toBe('manual')
    expect(decide(md, md.replace('正文', ''), older)).toBe('manual')
    expect(decide('', 'A', older)).toBe('manual')
  })
})

describe('meta.yaml 版本控制', () => {
  const meta = { original: '.mdynote\\sync\\meta.yaml' }
  const text = (update: number | undefined, extra = 'folders: []\nnotes: []\n') =>
    `version: 1\n${update === undefined ? '' : `update: ${update}\n`}${extra}`

  it('update 更大的整份 meta 胜出，与文件 mtime 和 entries 无关', () => {
    expect(decide(text(200), text(100), { ...meta, originalTime: idle - 100, copyTime: idle })).toBe('original')
    expect(decide(text(100), text(200), { ...meta, originalTime: idle, copyTime: idle - 100 })).toBe('copy')
    expect(
      decide(
        text(100, 'folders: []\nnotes:\n  - {id: a, path: A.md, title: A}\n'),
        text(200, 'folders: []\nnotes:\n  - {id: b, path: B.md, title: B}\n'),
        meta,
      ),
    ).toBe('copy')
  })

  it('缺少 update 时按 meta 文件 mtime 选择，同 mtime 留原文件', () => {
    const plain = text(undefined)
    expect(decide(plain, plain, { ...meta, originalTime: idle - 100, copyTime: idle })).toBe('copy')
    expect(decide(plain, plain, { ...meta, originalTime: idle, copyTime: idle - 100 })).toBe('original')
    expect(decide(plain, plain, { ...meta, originalTime: idle, copyTime: idle })).toBe('original')
  })

  it('只有一边有 update 时由有 update 的一边胜出，update 相等再回退 mtime', () => {
    expect(decide(text(undefined), text(1), { ...meta, originalTime: idle, copyTime: idle - 100 })).toBe('copy')
    expect(decide(text(1), text(undefined), { ...meta, originalTime: idle - 100, copyTime: idle })).toBe('original')
    expect(decide(text(10), text(10), { ...meta, originalTime: idle - 100, copyTime: idle })).toBe('copy')
  })

  it('损坏的 meta 不进入人工选择，只按 update 或 mtime 取整份', () => {
    expect(decide('{', text(5), { ...meta, originalTime: idle, copyTime: idle - 100 })).toBe('copy')
    expect(decide('{', '{bad', { ...meta, originalTime: idle - 100, copyTime: idle })).toBe('copy')
    expect(decide('{', '{bad', { ...meta, originalTime: idle, copyTime: idle - 100 })).toBe('original')
  })
})

describe('images.json 版本控制', () => {
  const images = { original: '.mdynote/sync/images.json' }
  const text = (update: number | undefined, note = 'a.md') =>
    JSON.stringify({
      version: 1,
      ...(update === undefined ? {} : { update }),
      images: [{
        id: 'hash',
        filename: 'x.png',
        path: '.img/x.png',
        references: [{ note, link: '.img/x.png' }],
      }],
    })

  it('update 更大的整份 images.json 胜出，与 mtime 和引用内容无关', () => {
    expect(decide(text(200), text(100), { ...images, originalTime: idle - 100, copyTime: idle })).toBe('original')
    expect(decide(text(100), text(200), { ...images, originalTime: idle, copyTime: idle - 100 })).toBe('copy')
    expect(decide(text(100, 'a.md'), text(200, 'b.md'), images)).toBe('copy')
  })

  it('缺少 update 时按文件 mtime 选择，同 mtime 留原文件', () => {
    const plain = text(undefined)
    expect(decide(plain, plain, { ...images, originalTime: idle - 100, copyTime: idle })).toBe('copy')
    expect(decide(plain, plain, { ...images, originalTime: idle, copyTime: idle - 100 })).toBe('original')
    expect(decide(plain, plain, { ...images, originalTime: idle, copyTime: idle })).toBe('original')
  })

  it('只有一边有 update 时由有 update 的一边胜出，update 相等再回退 mtime', () => {
    expect(decide(text(undefined), text(1), { ...images, originalTime: idle, copyTime: idle - 100 })).toBe('copy')
    expect(decide(text(1), text(undefined), { ...images, originalTime: idle - 100, copyTime: idle })).toBe('original')
    expect(decide(text(10), text(10), { ...images, originalTime: idle - 100, copyTime: idle })).toBe('copy')
  })

  it('损坏的 images.json 不进入人工选择', () => {
    expect(decide('{', text(5), { ...images, originalTime: idle, copyTime: idle - 100 })).toBe('copy')
    expect(decide('{', '{bad', { ...images, originalTime: idle - 100, copyTime: idle })).toBe('copy')
    expect(decide('{', '{bad', { ...images, originalTime: idle, copyTime: idle - 100 })).toBe('original')
  })
})
