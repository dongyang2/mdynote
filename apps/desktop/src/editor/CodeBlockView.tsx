import { useEffect, useRef, useState } from 'react'
import { NodeViewContent, NodeViewWrapper, type NodeViewProps } from '@tiptap/react'
import { Button, Select, Tooltip } from 'antd'
import { CheckOutlined, CopyOutlined } from '@ant-design/icons'
import { CODE_LANGUAGES } from './codeBlock'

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

async function copyText(text: string): Promise<void> {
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

export function CodeBlockView({ node, updateAttributes }: NodeViewProps) {
  const [copied, setCopied] = useState(false)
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
    await copyText(node.textContent)
    setCopied(true)
    if (timerRef.current) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => setCopied(false), 1400)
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
