import { describe, expect, it } from 'vitest'
import { previewConflict } from './diff'

describe('冲突位置预览', () => {
  it('内容相同返回 null', () => {
    expect(previewConflict('a\nb\n', 'a\nb\n')).toBeNull()
  })

  it('中间某行被改，能定位到行号', () => {
    const mine = '标题\n第一行\n我的修改\n第三行\n'
    const theirs = '标题\n第一行\n远端修改\n第三行\n'
    const preview = previewConflict(mine, theirs)!
    expect(preview.startLine).toBe(3)
    expect(preview.mine).toEqual(['我的修改'])
    expect(preview.theirs).toEqual(['远端修改'])
    expect(preview.mineRemaining).toBe(0)
    expect(preview.theirsRemaining).toBe(0)
  })

  it('插入多行时给出剩余行数', () => {
    const mine = 'a\nb\n'
    const theirs = 'a\nx1\nx2\nx3\nx4\nx5\nx6\nx7\nb\n'
    const preview = previewConflict(mine, theirs, 3)!
    expect(preview.startLine).toBe(2)
    expect(preview.mine).toEqual([])
    expect(preview.theirs).toEqual(['x1', 'x2', 'x3'])
    expect(preview.theirsRemaining).toBe(4)
  })

  it('只有换行符不同（CRLF vs LF）不算冲突', () => {
    expect(previewConflict('a\r\nb\r\n', 'a\nb\n')).toBeNull()
  })

  it('只差结尾换行也能识别', () => {
    const preview = previewConflict('a\nb\n', 'a\nb')
    expect(preview).not.toBeNull()
  })
})
