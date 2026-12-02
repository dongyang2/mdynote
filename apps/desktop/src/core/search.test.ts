import { describe, expect, it } from 'vitest'
import { renderedPlainText, searchWorkspace, SEARCHABLE_EXTENSIONS } from './search'
import type { WorkspaceItem } from './mockWorkspace'

const items: WorkspaceItem[] = [
  {
    path: '随笔/第一篇.md',
    kind: 'note',
    title: '颜色与字号',
    created: '2020-01-01',
    modified: '2020-01-01',
  },
  {
    path: '随笔/示例.txt',
    kind: 'note',
    title: '纯文本示例',
    created: '2020-01-02',
    modified: '2020-01-02',
  },
]

const bodies: Record<string, string> = {
  '随笔/第一篇.md': '这是 **加粗** 文字，公式 $\\forall i \\in I$，结尾。',
  '随笔/示例.txt': '纯文本里也能搜索 hello。',
}

describe('search', () => {
  it('uses rendered text, not markdown syntax or formula source', () => {
    const text = renderedPlainText(bodies['随笔/第一篇.md'])
    expect(text).toContain('加粗')
    expect(text).not.toContain('**')
    expect(text).not.toContain('$')
    expect(text).toContain('\\forall')
    expect(text).toContain('∀')
  })

  it('searches titles and content, including txt', () => {
    const body = (path: string) => bodies[path] ?? ''
    expect(searchWorkspace(items, body, '颜色')[0]?.match).toBe('title')
    expect(searchWorkspace(items, body, '加粗')[0]?.match).toBe('content')
    expect(searchWorkspace(items, body, 'hello')[0]?.title).toBe('纯文本示例')
    expect(searchWorkspace(items, body, 'forall')[0]?.match).toBe('content')
    expect(searchWorkspace(items, body, '∀')[0]?.match).toBe('content')
  })

  it('does not match markdown markers or math delimiters', () => {
    const body = (path: string) => bodies[path] ?? ''
    expect(searchWorkspace(items, body, '**')).toHaveLength(0)
    expect(searchWorkspace(items, body, '$')).toHaveLength(0)
  })

  it('uses precomputed search text when provided', () => {
    const body = () => ''
    const hits = searchWorkspace(
      items,
      body,
      'prepared',
      40,
      (path) => (path.endsWith('.md') ? 'prepared text' : undefined),
    )
    expect(hits[0]?.path).toBe('随笔/第一篇.md')
  })

  it('keeps an explicit extension list for future file types', () => {
    expect(SEARCHABLE_EXTENSIONS).toContain('.md')
    expect(SEARCHABLE_EXTENSIONS).toContain('.txt')
  })
})
