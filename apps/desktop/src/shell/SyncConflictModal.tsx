import { useMemo, useRef, useState } from 'react'
import { Button, Modal } from 'antd'
import { ArrowDownOutlined, ArrowUpOutlined } from '@ant-design/icons'
import type { SyncSnapshot } from '../core/syncConflict'
import './SyncConflictModal.css'

interface Props {
  snapshot: SyncSnapshot
  busy: boolean
  onChoose: (keep: 'original' | 'copy') => void
  onLater: () => void
}

interface Match {
  left: number
  right: number
  previous?: Match
}

/** 最长递增匹配链。高频空行、括号等只按出现序号配对，避免重复行引起平方级开销。
 * 仅影响显示对齐，不参与版本选择，也不会截掉任何一侧的文本。 */
function lineMatches(left: string[], right: string[]) {
  const positions = new Map<string, number[]>()
  right.forEach((line, i) => {
    const list = positions.get(line)
    if (list) list.push(i)
    else positions.set(line, [i])
  })
  const occurrences = new Map<string, number>()
  const tails: Match[] = []
  left.forEach((line, i) => {
    const list = positions.get(line)
    if (!list) return
    const frequent = list.length > 12
    const occurrence = occurrences.get(line) ?? 0
    if (frequent) occurrences.set(line, occurrence + 1)
    for (let k = frequent ? occurrence : list.length - 1; k >= (frequent ? occurrence : 0); k--) {
      const j = list[k]
      if (j === undefined) continue
      let lo = 0
      let hi = tails.length
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (tails[mid].right < j) lo = mid + 1
        else hi = mid
      }
      if (tails[lo]?.right !== j) tails[lo] = { left: i, right: j, previous: tails[lo - 1] }
    }
  })
  const matches: Match[] = []
  for (let m: Match | undefined = tails[tails.length - 1]; m; m = m.previous) matches.push(m)
  return matches.reverse()
}

/** 差异块共用一个纵向滚动区。相同部分批量渲染，长文档也无需每行创建 DOM。 */
export function compareSyncText(original: string, copy: string) {
  const lines = (text: string) => text ? text.split(/\r?\n/) : []
  const left = lines(original)
  const right = lines(copy)
  const digits = String(Math.max(left.length, right.length)).length
  const blocks: { left: string; right: string; change: number }[] = []
  let count = 0
  let i = 0
  let j = 0
  const format = (values: string[], start: number, end: number) => values.slice(start, end)
    .map((line, offset) => `${String(start + offset + 1).padStart(digits)}  ${line}`)
    .join('\n')
  const append = (endLeft: number, endRight: number, change: number) => {
    while (i < endLeft || j < endRight) {
      const x = Math.min(i + 96, endLeft)
      const y = Math.min(j + 96, endRight)
      blocks.push({ left: format(left, i, x), right: format(right, j, y), change })
      i = x
      j = y
    }
  }
  const matches = lineMatches(left, right)
  for (let k = 0; k < matches.length; k++) {
    const first = matches[k]
    if (i !== first.left || j !== first.right) append(first.left, first.right, ++count)
    while (matches[k + 1]?.left === matches[k].left + 1 && matches[k + 1].right === matches[k].right + 1) k++
    append(matches[k].left + 1, matches[k].right + 1, 0)
  }
  if (i < left.length || j < right.length) append(left.length, right.length, ++count)
  return { blocks, count }
}

function FileHeader({ label, path, time }: { label: string; path: string; time: number }) {
  return <div className="sync-compare-file">
    <strong>{label}</strong>
    <span>{time > 0 ? new Date(time).toLocaleString('zh-CN', { hour12: false }) : '修改时间未知'}</span>
    <div title={path}>{path}</div>
  </div>
}

export function SyncConflictModal(props: Props) {
  const { original, copy, originalTime, copyTime } = props.snapshot
  return <Comparison key={JSON.stringify([original, copy, originalTime, copyTime])} {...props} />
}

function Comparison({ snapshot, busy, onChoose, onLater }: Props) {
  const { original, copy, originalText, copyText, originalTime, copyTime } = snapshot
  const { blocks, count } = useMemo(() => compareSyncText(originalText, copyText), [originalText, copyText])
  const viewer = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(1)
  const jump = (n: number) => {
    if (!count) return
    const index = (n - 1 + count) % count + 1
    setActive(index)
    const pane = viewer.current
    const target = pane?.querySelector<HTMLElement>(`[data-change="${index}"]`)
    if (pane && target) pane.scrollTop = Math.max(0, target.offsetTop - 48)
  }
  return (
    <Modal open centered width="min(1260px, 95vw)" zIndex={1500} title="同步冲突 · 选择保留的版本"
      className="sync-compare" closable={!busy} keyboard={!busy} mask={{ closable: false }}
      onCancel={() => { if (!busy) onLater() }} afterOpenChange={(open) => { if (open) jump(1) }}
      footer={
        <div className="sync-compare-actions">
          <span>舍弃的版本将移入系统回收站。</span>
          <Button disabled={busy} onClick={onLater}>稍后处理</Button>
          <Button disabled={busy} onClick={() => onChoose('original')}>保留原文件</Button>
          <Button disabled={busy} onClick={() => onChoose('copy')}>保留冲突副本</Button>
        </div>
      }
    >
      <div className="sync-compare-nav">
        <span>完整内容对比</span>
        <span aria-live="polite">{count ? `第 ${active} / ${count} 处差异` : '没有文本差异'}</span>
        <Button size="small" disabled={!count} icon={<ArrowUpOutlined />} onClick={() => jump(active - 1)}>上一处</Button>
        <Button size="small" disabled={!count} icon={<ArrowDownOutlined />} onClick={() => jump(active + 1)}>下一处</Button>
      </div>
      <div className="sync-compare-pair sync-compare-header">
        <FileHeader label="原文件" path={original} time={originalTime} />
        <FileHeader label="冲突副本" path={copy} time={copyTime} />
      </div>
      <div className="sync-compare-view" ref={viewer} tabIndex={0} aria-label="文件内容对比">
        {blocks.map((block, k) => (
          <div className="sync-compare-pair" data-change={block.change || undefined}
            aria-current={block.change === active || undefined} key={k}>
            <pre>{block.left}</pre><pre>{block.right}</pre>
          </div>
        ))}
      </div>
    </Modal>
  )
}
