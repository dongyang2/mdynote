import { describe, expect, it } from 'vitest'
import { classifyCommit, diffInsert } from './imeProbe'

/**
 * 判定逻辑是整个自检页里最不能出错的部分：
 * 判错一次，真机结论就不可信。所以先单测，再上设备。
 */
describe('diffInsert', () => {
  it('识别纯插入', () => {
    expect(diffInsert('abc', 'abc你好')).toEqual({ index: 3, inserted: '你好', removed: '' })
  })

  it('识别插入在中间', () => {
    expect(diffInsert('abcd', 'abXcd')).toEqual({ index: 2, inserted: 'X', removed: '' })
  })

  it('识别替换（既是插入也是删除）', () => {
    expect(diffInsert('abXcd', 'abYcd')).toEqual({ index: 2, inserted: 'Y', removed: 'X' })
  })

  it('无变化', () => {
    expect(diffInsert('abc', 'abc')).toEqual({ index: 3, inserted: '', removed: '' })
  })
})

describe('classifyCommit', () => {
  it('正常提交判 OK', () => {
    expect(classifyCommit('abc', 'abc你好', '你好').code).toBe('OK')
  })

  it('重复字符判 DUP（已知的加粗边界问题）', () => {
    // 输入法提交一个「好」，文档里变成两个「好好」
    expect(classifyCommit('加粗', '加粗好好', '好').code).toBe('DUP')
  })

  it('重复整词也判 DUP', () => {
    expect(classifyCommit('a', 'a你好你好', '你好').code).toBe('DUP')
  })

  it('吞字判 LOST', () => {
    expect(classifyCommit('abc', 'abc你', '你好').code).toBe('LOST')
  })

  it('完全没进文档、结构也没变 → 真吞字，判 LOST', () => {
    expect(classifyCommit('abc', 'abc', '你好').code).toBe('LOST')
  })

  it('文档文本没变但结构变了 → Markdown 输入规则消费，判 INPUT_RULE', () => {
    expect(classifyCommit('abc', 'abc', '- ', { structureChanged: true }).code).toBe(
      'INPUT_RULE',
    )
  })

  it('内容对不上判 MISMATCH', () => {
    expect(classifyCommit('abc', 'abcdef', 'xyz').code).toBe('MISMATCH')
  })

  it('取消组合（没提交内容、文档也没变）判 OK', () => {
    expect(classifyCommit('abc', 'abc', '').code).toBe('OK')
  })
})
