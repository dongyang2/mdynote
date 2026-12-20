import { describe, expect, it } from 'vitest'
import { markdownImageSources } from './pathMoveSync'

describe('Markdown 图片地址提取', () => {
  it('普通图片、带 title、尖括号写法都取地址部分', () => {
    expect(
      markdownImageSources('![a](x.png)\n![b](y.png "t")\n![c](<z.png>)\n<img src="no.png">'),
    ).toEqual(['x.png', 'y.png', 'z.png'])
  })

  it('alt 里有转义方括号也能解析', () => {
    expect(markdownImageSources('![a\\]b](pic.png)')).toEqual(['pic.png'])
  })

  it('没有图片时返回空', () => {
    expect(markdownImageSources('# 标题\n\n[链接](x.md)')).toEqual([])
  })
})
