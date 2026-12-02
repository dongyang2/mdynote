import { Extension } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import { message } from 'antd'
import { openExternalUrl } from '../core/external'
import { findUrlAt } from './urlText'

function isHttpHref(value: string): boolean {
  return /^https?:\/\//i.test(value)
}

function open(url: string) {
  void openExternalUrl(url).catch((error) => {
    message.error(`打开链接失败：${String(error)}`)
  })
}

/**
 * 按住 Ctrl（macOS 为 Cmd）点击链接直接用系统浏览器打开。
 * 裸链接不走标记，而是在点击位置按文本识别（见 urlText.ts），避免改写正文。
 */
export const LinkClick = Extension.create({
  name: 'mnoteLinkClick',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handleClick(view, pos, event) {
            const target = event.target as HTMLElement | null
            const anchor = target?.closest?.('a[href]') ?? null
            const href = anchor?.getAttribute('href') ?? ''
            const withModifier = event.ctrlKey || event.metaKey

            if (!withModifier) {
              // 普通点击落在链接上：不要触发 WebView 跳转，交给编辑器放光标
              if (anchor) event.preventDefault()
              return false
            }

            if (isHttpHref(href)) {
              event.preventDefault()
              open(href)
              return true
            }

            const $pos = view.state.doc.resolve(pos)
            if (!$pos.parent.isTextblock) return false
            const text = $pos.parent.textContent
            const offset = Math.min(Math.max(0, pos - $pos.start()), text.length)
            const url = findUrlAt(text, offset)
            if (!url) return false
            event.preventDefault()
            open(url)
            return true
          },
        },
      }),
    ]
  },
})
