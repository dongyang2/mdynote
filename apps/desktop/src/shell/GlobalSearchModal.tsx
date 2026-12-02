import { useDeferredValue, useMemo, useState } from 'react'
import { Input, Modal } from 'antd'
import { FileTextOutlined, SearchOutlined } from '@ant-design/icons'
import { searchWorkspace } from '../core/search'
import type { WorkspaceItem } from '../core/mockWorkspace'

interface GlobalSearchModalProps {
  open: boolean
  items: WorkspaceItem[]
  getBody: (path: string) => string
  getSearchText?: (path: string) => string | undefined
  onOpenNote: (path: string, query: string, match: 'title' | 'content') => void
  onClose: () => void
}

export function GlobalSearchModal({
  open,
  items,
  getBody,
  getSearchText,
  onOpenNote,
  onClose,
}: GlobalSearchModalProps) {
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const results = useMemo(
    () => searchWorkspace(items, getBody, deferredQuery, 40, getSearchText),
    [items, getBody, getSearchText, deferredQuery],
  )
  const searching = query !== deferredQuery

  return (
    <Modal
      open={open}
      title="全局搜索"
      footer={null}
      width={640}
      onCancel={onClose}
      destroyOnHidden
    >
      <Input
        autoFocus
        allowClear
        size="large"
        prefix={<SearchOutlined />}
        placeholder="搜索所有 txt / markdown 的文件标题和正文"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />

      <div className="global-search-hint">
        {searching
          ? '搜索中…'
          : `共 ${results.length} 个文件命中；搜索的是渲染后的文字，不匹配 Markdown 标记和公式源码。`}
      </div>

      <div className="global-search-results">
        {query.trim() === '' ? (
          <div className="global-search-empty">输入关键词开始搜索</div>
        ) : results.length === 0 ? (
          <div className="global-search-empty">没有匹配的文件</div>
        ) : (
          results.map((result) => (
            <button
              key={result.path}
              type="button"
              className="global-search-item"
              onClick={() => {
                onOpenNote(result.path, deferredQuery, result.match)
                onClose()
              }}
            >
              <FileTextOutlined className="global-search-icon" />
              <span className="global-search-body">
                <span className="global-search-title">
                  {result.title}
                  <span className="global-search-badge">
                    {result.match === 'title' ? '标题' : result.path.split('.').pop()}
                  </span>
                </span>
                <span className="global-search-path">{result.path}</span>
                <span className="global-search-snippet">{result.snippet}</span>
              </span>
            </button>
          ))
        )}
      </div>
    </Modal>
  )
}
