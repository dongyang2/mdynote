/**
 * 存储自检面板（Android 移植期用）。
 *
 * 验证目标：能在 SAF 下选一个文件夹，递归扫描出条目。
 * 桌面端同样可用（走 rfd 对话框 + 路径扫描），方便对照。
 */
import { useState } from 'react'
import { invoke } from '@tauri-apps/api/core'

interface Entry {
  path: string
  name: string
  title: string
  kind: string
  id: string | null
}

interface NotebookData {
  root: string
  name: string
  entries: Entry[]
}

const S = {
  card: {
    background: '#fff',
    border: '1px solid #e2dbcd',
    borderRadius: 10,
    padding: 10,
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  } as const,
  btn: {
    minHeight: 40,
    padding: '8px 12px',
    borderRadius: 8,
    border: '1px solid #b08a5a',
    background: '#b08a5a',
    color: '#fff',
    fontSize: 13,
    fontWeight: 700,
  } as const,
  btnGhost: {
    minHeight: 36,
    padding: '6px 10px',
    borderRadius: 8,
    border: '1px solid #c9c0ae',
    background: '#fff',
    color: '#3f3a33',
    fontSize: 12,
    fontWeight: 600,
  } as const,
  row: {
    display: 'flex',
    gap: 6,
    alignItems: 'center',
    fontSize: 12,
    lineHeight: 1.4,
  } as const,
} as const

export default function StoragePanel() {
  const [data, setData] = useState<NotebookData | null>(null)
  const [status, setStatus] = useState('未开始')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const pickAndScan = async () => {
    setBusy(true)
    setError('')
    try {
      setStatus('打开目录选择器…')
      const root = await invoke<string | null>('pick_folder')
      if (!root) {
        setStatus('已取消')
        return
      }
      localStorage.setItem('spikeRoot', root)
      setStatus('扫描中…')
      const started = performance.now()
      const notebook = await invoke<NotebookData>('scan_notebook', { root })
      const cost = Math.round(performance.now() - started)
      setData(notebook)
      setStatus(`扫描完成：${notebook.entries.length} 项，耗时 ${cost}ms`)
    } catch (e) {
      setError(String(e))
      setStatus('失败')
    } finally {
      setBusy(false)
    }
  }

  const rescan = async () => {
    const root = localStorage.getItem('spikeRoot')
    if (!root) {
      setError('没有保存过的笔记区根，先选一次')
      return
    }
    setBusy(true)
    setError('')
    try {
      setStatus('扫描中…')
      const started = performance.now()
      const notebook = await invoke<NotebookData>('scan_notebook', { root })
      const cost = Math.round(performance.now() - started)
      setData(notebook)
      setStatus(`扫描完成：${notebook.entries.length} 项，耗时 ${cost}ms`)
    } catch (e) {
      setError(String(e))
      setStatus('失败')
    } finally {
      setBusy(false)
    }
  }

  const notes = data?.entries.filter((entry) => entry.kind === 'note') ?? []
  const folders = data?.entries.filter((entry) => entry.kind === 'folder') ?? []

  return (
    <div style={S.card}>
      <div style={{ fontWeight: 700, fontSize: 13 }}>存储自检（SAF）</div>
      <div style={S.row}>
        <span style={{ color: '#a39a8b' }}>状态</span>
        <span>{status}</span>
      </div>
      {error ? (
        <div style={{ ...S.row, color: '#a33a2c', wordBreak: 'break-all' }}>{error}</div>
      ) : null}
      <div style={{ display: 'flex', gap: 8 }}>
        <button style={S.btn} disabled={busy} onClick={pickAndScan}>
          选一个笔记区
        </button>
        <button style={S.btnGhost} disabled={busy} onClick={rescan}>
          重新扫描
        </button>
      </div>

      {data ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ ...S.row, wordBreak: 'break-all', color: '#6b6459' }}>
            <b>名称</b>
            <span>{data.name}</span>
          </div>
          <div style={{ ...S.row, wordBreak: 'break-all', color: '#a39a8b', fontSize: 11 }}>
            <b>root</b>
            <span>{data.root.length > 160 ? `${data.root.slice(0, 160)}…` : data.root}</span>
          </div>
          <div style={S.row}>
            <span>文件夹 {folders.length}</span>
            <span>·</span>
            <span>笔记 {notes.length}</span>
            <span>·</span>
            <span>总计 {data.entries.length}</span>
          </div>
          <div style={{ maxHeight: 220, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 2 }}>
            {data.entries.slice(0, 40).map((entry) => (
              <div key={entry.path} style={{ fontSize: 11, color: '#3f3a33', lineHeight: 1.5 }}>
                <span
                  style={{
                    display: 'inline-block',
                    minWidth: 30,
                    padding: '0 4px',
                    marginRight: 4,
                    borderRadius: 4,
                    background:
                      entry.kind === 'note' ? '#eef4ea' : entry.kind === 'folder' ? '#f4efe4' : '#f0f0f0',
                    color: '#6b6459',
                  }}
                >
                  {entry.kind}
                </span>
                {entry.path}
                {entry.title !== entry.name ? `  (标题: ${entry.title})` : ''}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
