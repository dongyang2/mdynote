import { describe, expect, it } from 'vitest'
import {
  buildTemplateFileName,
  TEMPLATE_DIR,
  templatePath,
  templateTitle,
} from './templates'

describe('笔记模板', () => {
  it('模板目录在 .mdynote/mold 下', () => {
    expect(TEMPLATE_DIR).toBe('.mdynote/mold')
    expect(templatePath('会议记录.md')).toBe('.mdynote/mold/会议记录.md')
  })

  it('标题去掉 .md 扩展名', () => {
    expect(templateTitle('会议记录.md')).toBe('会议记录')
    expect(templateTitle('周报.MD')).toBe('周报')
    expect(templateTitle('.md')).toBe('未命名模板')
  })

  it('文件名自动补 .md 并清理非法字符', () => {
    expect(buildTemplateFileName('会议记录')).toBe('会议记录.md')
    expect(buildTemplateFileName('a/b:c*d?')).toBe('abcd.md')
    expect(buildTemplateFileName('  ')).toBe('未命名模板.md')
    expect(buildTemplateFileName('周报.md')).toBe('周报.md')
  })
})
