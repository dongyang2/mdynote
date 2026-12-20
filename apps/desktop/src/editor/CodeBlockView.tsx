import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { NodeViewContent, NodeViewWrapper, type NodeViewProps } from '@tiptap/react'
import { Button, Select, Tooltip } from 'antd'
import { CheckOutlined, CopyOutlined, DownOutlined } from '@ant-design/icons'
import { CODE_LANGUAGES } from './codeBlock'
import AnchoredPicker, { type AnchoredPickerState } from './AnchoredPicker'

const MOBILE_TRIGGER = {
  height: 26,
  maxWidth: 118,
  padding: '0 6px',
  borderRadius: 3,
  border: '1px solid #d8d2c4',
  background: '#fbfaf8',
  color: '#3f3a33',
  fontSize: 11,
  display: 'flex',
  alignItems: 'center',
  flexShrink: 0,
  whiteSpace: 'nowrap' as const,
} as const

const MOBILE_COPY = {
  width: 32,
  height: 26,
  marginLeft: 6,
  padding: 0,
  border: 'none',
  borderRadius: 3,
  background: 'transparent',
  color: '#6f6555',
  fontSize: 13,
  flexShrink: 0,
} as const

/** 给 ReactNodeViewRenderer 用的包装：把 mobile 标志带进节点视图。 */
export function createCodeBlockView(mobile: boolean) {
  return function CodeBlockViewWrapper(props: NodeViewProps) {
    return <CodeBlockView {...props} mobile={mobile} />
  }
}

const LANGUAGE_LABELS: Record<string, string> = {
  bash: 'Bash',
  sh: 'Shell',
  shell: 'Shell',
  ts: 'TypeScript',
  js: 'JavaScript',
  py: 'Python',
  yml: 'YAML',
  md: 'Markdown',
  c: 'C',
  cpp: 'C++',
  csharp: 'C#',
  css: 'CSS',
  go: 'Go',
  java: 'Java',
  javascript: 'JavaScript',
  json: 'JSON',
  kotlin: 'Kotlin',
  markdown: 'Markdown',
  php: 'PHP',
  plaintext: 'Plain text',
  python: 'Python',
  ruby: 'Ruby',
  rust: 'Rust',
  sql: 'SQL',
  swift: 'Swift',
  typescript: 'TypeScript',
  xml: 'XML',
  yaml: 'YAML',
}

async function copyText(text: string, mobile = false): Promise<void> {
  // 移动端走原生剪贴板：WebView 77 的 navigator.clipboard 不可靠，
  // 而下面的隐藏 textarea 兜底会抢焦点，把输入法顶出来再收回去。
  if (mobile) {
    try {
      await invoke('copy_text', { text })
      return
    } catch {
      /* 落回通用路径 */
    }
  }
  try {
    await navigator.clipboard.writeText(text)
    return
  } catch {
    // Tauri/WebView2 下 clipboard API 可能被权限拒绝，回退到 execCommand。
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.select()
    document.execCommand('copy')
    textarea.remove()
  }
}

export function CodeBlockView({
  node,
  updateAttributes,
  mobile = false,
}: NodeViewProps & { mobile?: boolean }) {
  const [copied, setCopied] = useState(false)
  // 语言浮层（移动端）：锚在语言按钮上方，和编辑工具栏同款
  const [languagePicker, setLanguagePicker] = useState<AnchoredPickerState | null>(null)
  const timerRef = useRef<number | null>(null)
  const language = typeof node.attrs.language === 'string' ? node.attrs.language : ''
  const value = language || 'auto'

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current)
    }
  }, [])

  const options = [
    { value: 'auto', label: '自动' },
    ...CODE_LANGUAGES.map((item) => ({
      value: item,
      label: LANGUAGE_LABELS[item] ?? item,
    })),
    ...(language && !CODE_LANGUAGES.includes(language)
      ? [{ value: language, label: language }]
      : []),
  ]

  const handleCopy = async () => {
    await copyText(node.textContent, mobile)
    setCopied(true)
    if (timerRef.current) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => setCopied(false), 1400)
  }

  // 移动端走原生控件：antd 6 的样式表用了 :where()/@layer，Chrome 77 的 WebView
  // 整片不认，Select 会塌成「文字 + 空白框 + 大箭头」三截。
  if (mobile) {
    return (
      <NodeViewWrapper className="code-block-shell">
        <div className="code-block-header" contentEditable={false}>
          <button
            type="button"
            aria-label="代码语言"
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect()
              setLanguagePicker({
                left: rect.left,
                bottom: window.innerHeight - rect.top + 6,
                options,
                value,
                // 39 种语言，贴按钮会被屏幕顶切掉，改用底部面板
                variant: 'sheet',
                onPick: (next) => updateAttributes({ language: next === 'auto' ? null : next }),
              })
            }}
            style={MOBILE_TRIGGER}
          >
            {options.find((option) => option.value === value)?.label ?? value}
            <DownOutlined style={{ marginLeft: 4, fontSize: 9, color: '#a39a8b' }} />
          </button>
          <button
            type="button"
            aria-label={copied ? '已复制' : '复制代码'}
            onClick={() => {
              void handleCopy()
            }}
            style={MOBILE_COPY}
          >
            {copied ? <CheckOutlined /> : <CopyOutlined />}
          </button>
        </div>
        <pre>
          <NodeViewContent<'code'>
            as="code"
            className={language ? `language-${language}` : undefined}
          />
        </pre>
        <AnchoredPicker state={languagePicker} onClose={() => setLanguagePicker(null)} />
      </NodeViewWrapper>
    )
  }

  return (
    <NodeViewWrapper className="code-block-shell">
      <div className="code-block-header" contentEditable={false}>
        <Select
          size="small"
          value={value}
          options={options}
          className="code-language-select"
          popupMatchSelectWidth={false}
          onChange={(next) => updateAttributes({ language: next === 'auto' ? null : next })}
        />
        <Tooltip title={copied ? '已复制' : '复制代码'}>
          <Button
            size="small"
            type="text"
            icon={copied ? <CheckOutlined /> : <CopyOutlined />}
            onClick={() => {
              void handleCopy()
            }}
          />
        </Tooltip>
      </div>
      <pre>
        <NodeViewContent<'code'>
          as="code"
          className={language ? `language-${language}` : undefined}
        />
      </pre>
    </NodeViewWrapper>
  )
}
