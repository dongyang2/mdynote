/**
 * 安卓输入法自检探针。
 *
 * 核心思想：不靠肉眼判断「吞字 / 重复 / 光标跳」，而是用一条不变量机器判定——
 *
 *   输入法在 compositionend / beforeinput 里会明确告知它提交了哪串字符；
 *   文档内容的变化量必须恰好等于这串字符。多出来是重复，少了是吞字，
 *   光标位置没跟着前进是跳变。
 *
 * 这条判据不依赖用户输入了什么字、选了哪个候选词，所以对所有 IME 通用。
 *
 * 另外用一个 requestAnimationFrame 心跳做卡死看门狗：超过 FREEZE_MS 没有帧，
 * 说明主线程被同步任务占死了（已知问题：移动端进入代码块可能永久卡死）。
 */

import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { SPIKE_CASES } from './spikeDoc'

export type Severity = 'fail' | 'warn'

/** 判定码。UI 和导出 JSON 都按这个分类统计。 */
export type CommitCode = 'OK' | 'DUP' | 'LOST' | 'INPUT_RULE' | 'MISMATCH'

export interface Finding {
  t: number
  severity: Severity
  code: string
  caseId: string
  message: string
  detail: Record<string, unknown>
}

export interface RawEvent {
  t: number
  kind: string
  inputType?: string
  data?: string
  from?: number
  to?: number
  extra?: string
}

export interface SpikeMeta {
  model: string
  ime: string
  note: string
}

interface Pending {
  /** 组合开始前的文档纯文本快照 */
  text: string
  /** 组合开始时的选区（ProseMirror 坐标） */
  from: number
  to: number
  /** 输入法声明它提交的内容（compositionend.data 或 beforeinput.data） */
  committed?: string
  /** 组合来源，用于区分键盘组字和语音/手写的一次性提交 */
  source: 'composition' | 'insertText'
  /** 组合开始前的文档 nodeSize，用来判断结构是否变化（输入规则） */
  size: number
}

const FREEZE_MS = 1200
const MAX_EVENTS = 4000

/** 文档纯文本视图：按顶层块拼接，块之间用 \n 分隔。 */
export function textOf(doc: PMNode): string {
  const parts: string[] = []
  doc.forEach((block) => {
    parts.push(block.textContent)
  })
  return parts.join('\n')
}

/** 单次插入的最小区间：去掉公共前缀和后缀后剩下的部分。 */
export function diffInsert(
  before: string,
  after: string,
): { index: number; inserted: string; removed: string } {
  const max = Math.min(before.length, after.length)
  let prefix = 0
  while (prefix < max && before[prefix] === after[prefix]) prefix += 1
  let suffix = 0
  while (
    suffix < max - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix += 1
  }
  return {
    index: prefix,
    inserted: after.slice(prefix, after.length - suffix),
    removed: before.slice(prefix, before.length - suffix),
  }
}

/**
 * 判定一次提交是否正常。
 * 纯函数，方便单测——这是整个探针里最需要保证正确的一段。
 */
export function classifyCommit(
  before: string,
  after: string,
  committed: string,
  opts: { structureChanged?: boolean } = {},
): { code: CommitCode; inserted: string; removed: string; index: number } {
  const { inserted, removed, index } = diffInsert(before, after)

  if (!committed) {
    return { code: inserted ? 'MISMATCH' : 'OK', inserted, removed, index }
  }
  if (inserted === committed) {
    return { code: 'OK', inserted, removed, index }
  }
  // 文本没变化但提交了内容：两种可能，必须靠文档结构区分
  //   - 结构变了 → Markdown 输入规则生效（"1. " 变列表），正常，降级为 warn
  //   - 结构也没变 → 字符彻底没进文档，是真正的吞字，必须算 fail
  if (inserted === '') {
    return {
      code: opts.structureChanged ? 'INPUT_RULE' : 'LOST',
      inserted,
      removed,
      index,
    }
  }
  // 多出来的字符，且包含提交内容 → 重复
  if (inserted.length > committed.length && inserted.includes(committed)) {
    return { code: 'DUP', inserted, removed, index }
  }
  // 提交内容残缺 → 吞字
  if (committed.includes(inserted) || inserted.length < committed.length) {
    return { code: 'LOST', inserted, removed, index }
  }
  return { code: 'MISMATCH', inserted, removed, index }
}

export class ImeProbe {
  findings: Finding[] = []
  events: RawEvent[] = []
  activeCase = ''
  /** 最近一次判定的结果，UI 用来给即时反馈 */
  lastResult: { code: CommitCode; committed: string; inserted: string; t: number } | null = null
  /** 是否处于「正在记录」状态（用户点过某个用例） */
  recording = false

  onChange: () => void = () => {}

  /** 页面上的机型/输入法信息，随日志一起落盘，方便事后归属 */
  meta: SpikeMeta = { model: '', ime: '', note: '' }
  /** 实时落盘状态，UI 上给个可见反馈 */
  reportState: 'idle' | 'ok' | 'error' = 'idle'
  reportedEvents = 0

  private editor: Editor | null = null
  private pending: Pending | null = null
  private startedAt = performance.now()
  private lastFrame = performance.now()
  private rafId = 0
  private bootAt = performance.now()
  private detachers: Array<() => void> = []
  private reportTimer = 0
  private fallbackTimer = 0
  private heartbeatTimer = 0
  /** 页面是否已经上报过一次（用于区分「没连上」和「没打字」） */
  hello: string | null = null
  private reportedEventIdx = 0
  private reportedFindingIdx = 0

  attach(editor: Editor): void {
    this.detach()
    this.editor = editor
    this.startedAt = performance.now()
    this.bootAt = performance.now()
    this.lastFrame = performance.now()

    const dom = editor.view.dom
    const add = (type: string, handler: EventListener, target: EventTarget = dom) => {
      target.addEventListener(type, handler, true)
      this.detachers.push(() => target.removeEventListener(type, handler, true))
    }

    const onTransaction = () => this.onTransaction()
    editor.on('transaction', onTransaction)
    this.detachers.push(() => editor.off('transaction', onTransaction))

    add('compositionstart', this.onCompositionStart as EventListener)
    add('compositionend', this.onCompositionEnd as EventListener)
    add('beforeinput', this.onBeforeInput as EventListener)

    const onVisibility = () => {
      // 切后台回来时 rAF 会停，最后一段间隔是假的，重置掉
      this.lastFrame = performance.now()
      this.log({ kind: 'visibility', extra: document.visibilityState })
    }
    document.addEventListener('visibilitychange', onVisibility)
    this.detachers.push(() =>
      document.removeEventListener('visibilitychange', onVisibility),
    )

    const onError = (e: ErrorEvent) => {
      this.push('warn', 'ERROR', `脚本错误：${e.message}`, {
        source: `${e.filename}:${e.lineno}`,
      })
    }
    const onRejection = (e: PromiseRejectionEvent) => {
      this.push('warn', 'REJECTION', `未处理的 Promise 拒绝：${String(e.reason)}`, {})
    }
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRejection)
    this.detachers.push(() => {
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRejection)
    })

    this.lastFrame = performance.now()
    this.rafId = requestAnimationFrame(this.frame)

    // 立刻报到一次：这样即使一个字都没打，也能确认页面装载的是新代码
    this.hello = new Date().toISOString()
    void this.flushReport(true)
    this.heartbeatTimer = window.setInterval(() => {
      void this.flushReport(true)
    }, 5000)
  }

  detach(): void {
    if (this.fallbackTimer) {
      window.clearTimeout(this.fallbackTimer)
      this.fallbackTimer = 0
    }
    if (this.reportTimer) {
      window.clearTimeout(this.reportTimer)
      this.reportTimer = 0
      void this.flushReport()
    }
    if (this.heartbeatTimer) {
      window.clearInterval(this.heartbeatTimer)
      this.heartbeatTimer = 0
    }
    if (this.rafId) cancelAnimationFrame(this.rafId)
    this.rafId = 0
    this.detachers.forEach((fn) => fn())
    this.detachers = []
    this.editor = null
    this.pending = null
  }

  setCase(id: string): void {
    this.activeCase = id
    this.recording = true
    this.log({ kind: 'case', extra: id })
    this.onChange()
  }

  reset(): void {
    this.findings = []
    this.events = []
    this.reportedEventIdx = 0
    this.reportedFindingIdx = 0
    this.reportedEvents = 0
    this.lastResult = null
    this.activeCase = ''
    this.recording = false
    this.startedAt = performance.now()
    this.onChange()
  }

  failCount(): number {
    return this.findings.filter((f) => f.severity === 'fail').length
  }

  warnCount(): number {
    return this.findings.filter((f) => f.severity === 'warn').length
  }

  toJson(meta: SpikeMeta): string {
    return JSON.stringify(
      {
        meta,
        ua: navigator.userAgent,
        screen: {
          width: window.screen.width,
          height: window.screen.height,
          dpr: window.devicePixelRatio,
        },
        startedAt: new Date(Date.now() - (performance.now() - this.startedAt)).toISOString(),
        counts: {
          fail: this.failCount(),
          warn: this.warnCount(),
          events: this.events.length,
        },
        findings: this.findings,
        events: this.events,
      },
      null,
      2,
    )
  }

  setMeta(meta: SpikeMeta): void {
    this.meta = meta
    this.scheduleReport()
  }

  /** 事件和判定都只在内存里，这里防抖后整批 POST 给 dev server 落盘 */
  private scheduleReport(): void {
    if (this.reportTimer) return
    this.reportTimer = window.setTimeout(() => {
      this.reportTimer = 0
      void this.flushReport()
    }, 600)
  }

  private async flushReport(force = false): Promise<void> {
    if (typeof window === 'undefined') return
    if (!window.location.protocol.startsWith('http')) return
    if (typeof fetch !== 'function') return

    const events = this.events.slice(this.reportedEventIdx)
    const findings = this.findings.slice(this.reportedFindingIdx)
    if (!force && events.length === 0 && findings.length === 0) return

    const payload = {
      at: new Date().toISOString(),
      beat: force && events.length === 0,
      hello: this.hello,
      meta: this.meta,
      ua: navigator.userAgent,
      counts: { fail: this.failCount(), warn: this.warnCount() },
      lastResult: this.lastResult,
      findings,
      events,
    }

    try {
      // 用绝对地址：打包后的页面跑在 tauri://localhost 下，相对路径打不到 dev server。
      // 浏览器里则是同源请求，一样能通。手机上配合 adb reverse tcp:5173 tcp:5173。
      const res = await fetch('http://localhost:5173/__spike/log', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (res.status !== 204 && !res.ok) throw new Error(`HTTP ${res.status}`)
      this.reportedEventIdx = this.events.length
      this.reportedFindingIdx = this.findings.length
      this.reportedEvents = this.events.length
      this.reportState = 'ok'
    } catch {
      this.reportState = 'error'
    }
    this.onChange()
  }

  // ---- 事件 ----

  private onCompositionStart = (e: CompositionEvent) => {
    const editor = this.editor
    if (!editor) return
    this.pending = {
      text: textOf(editor.state.doc),
      from: editor.state.selection.from,
      to: editor.state.selection.to,
      source: 'composition',
      size: editor.state.doc.nodeSize,
    }
    this.log({ kind: 'compositionstart', data: e.data ?? '', from: this.pending.from })
    this.onChange()
  }

  private onCompositionEnd = (e: CompositionEvent) => {
    const pending = this.pending
    if (!pending) return
    const data = e.data ?? ''
    this.log({ kind: 'compositionend', data })

    // 空提交不是「提交了空字符串」，而是「组合结束但没有提交」——
    // Windows/安卓输入法重排候选时会这样，此时文档里变动的是 preedit 文本。
    // 拿它做判定会误报 MISMATCH，所以保留原快照，等真正带内容的那次 compositionend。
    if (!data) return

    pending.committed = data
    const editor = this.editor
    // 有些输入法在 compositionend 之前就把最终文本写进了文档
    if (editor && textOf(editor.state.doc) !== pending.text) {
      this.evaluate()
    } else {
      this.scheduleEvaluate()
    }
  }

  private onBeforeInput = (e: InputEvent) => {
    this.log({
      kind: 'beforeinput',
      inputType: e.inputType,
      data: e.data ?? undefined,
    })
    const type = e.inputType
    const oneShot = type === 'insertText' || type === 'insertReplacementText'

    // 上一次组合只留下了「空提交」、始终没等到真正的提交内容时会卡住这里，
    // 直接把陈旧快照丢掉，否则后面所有 insertText 都进不来。
    if (this.pending && !this.pending.committed && oneShot) {
      this.pending = null
    }

    // 语音 / 手写 / 部分输入法没有 composition 阶段，直接一次性 insertText。
    if (this.pending) return
    if (!oneShot) return
    if (e.data == null) return
    const editor = this.editor
    if (!editor) return
    this.pending = {
      text: textOf(editor.state.doc),
      from: editor.state.selection.from,
      to: editor.state.selection.to,
      committed: e.data,
      source: 'insertText',
      size: editor.state.doc.nodeSize,
    }
    this.scheduleEvaluate()
  }

  // ---- 判定 ----

  /**
   * 判定时机是这个探针最容易出错的地方，踩过一次坑：
   * 早先用「定时重试 40ms 看文档变了没」来判断事务是否落地，
   * 结果快速打字时下一个字符先落了地，diff 把两个键合成一个插入，
   * 于是「提交 1 / 实际 15」被误判成重复字符。
   *
   * 正确做法是让 ProseMirror 自己告诉我们：监听 transaction，
   * 文档一变就判定。这样判定发生在同一事务内，不可能被下一个键抢先。
   * 定时器只作为兜底——用来发现「事务根本没发生」的真吞字。
   */
  private scheduleEvaluate(): void {
    if (!this.pending) return
    if (this.fallbackTimer) window.clearTimeout(this.fallbackTimer)
    this.fallbackTimer = window.setTimeout(() => {
      this.fallbackTimer = 0
      // 兜底：过了这么久文档还是没动静，才认定是被吞了
      if (this.pending) this.evaluate()
    }, 300)
  }

  private onTransaction(): void {
    const pending = this.pending
    const editor = this.editor
    if (!pending || !editor || editor.isDestroyed) return
    // 组字过程中的 preedit 事务不算，只认「已经拿到提交内容」之后的那次
    if (!pending.committed) return
    if (textOf(editor.state.doc) === pending.text) return
    this.evaluate()
  }

  private evaluate(): void {
    if (this.fallbackTimer) {
      window.clearTimeout(this.fallbackTimer)
      this.fallbackTimer = 0
    }
    const editor = this.editor
    const pending = this.pending
    if (!editor || !pending) return
    this.pending = null

    const committed = pending.committed ?? ''
    const after = textOf(editor.state.doc)
    const structureChanged = editor.state.doc.nodeSize !== pending.size
    const result = classifyCommit(pending.text, after, committed, { structureChanged })
    const ctx = (text: string) => {
      const start = Math.max(0, result.index - 12)
      const end = Math.min(text.length, result.index + 24)
      return text.slice(start, end)
    }
    const caseId = this.activeCase || '未归类'

    this.lastResult = {
      code: result.code,
      committed,
      inserted: result.inserted,
      t: this.rel(),
    }

    if (result.code === 'DUP') {
      this.push(
        'fail',
        'DUP',
        `重复字符：输入法提交「${committed}」，文档里变成「${result.inserted}」`,
        {
          committed,
          inserted: result.inserted,
          via: pending.source,
          before: ctx(pending.text),
          after: ctx(after),
        },
      )
    } else if (result.code === 'LOST') {
      this.push(
        'fail',
        'LOST',
        `吞字：输入法提交「${committed}」，文档里只有「${result.inserted}」`,
        { committed, inserted: result.inserted, via: pending.source },
      )
    } else if (result.code === 'MISMATCH') {
      this.push(
        'fail',
        'MISMATCH',
        `提交不一致：输入法提交「${committed}」，文档变化「${result.inserted}」`,
        { committed, inserted: result.inserted, removed: result.removed, via: pending.source },
      )
    } else if (result.code === 'INPUT_RULE') {
      // 可能只是 Markdown 输入规则生效，降级成 warn，避免误判
      this.push('warn', 'INPUT_RULE', `提交「${committed}」被输入规则消费，文档未变化`, {
        committed,
        via: pending.source,
      })
    }

    // 光标检查只在「开着一个用例」时记录，否则英文逐键输入会刷出大量噪声
    if (this.recording && pending.from === pending.to && committed) {
      const expected = pending.from + committed.length
      const actual = editor.state.selection.from
      if (actual !== expected) {
        this.push(
          'warn',
          'CARET',
          `光标偏移 ${actual - expected}（期望 ${expected}，实际 ${actual}）`,
          { expected, actual, committed, caseId },
        )
      }
    }

    this.onChange()
  }

  /** 卡死看门狗 */
  private frame = () => {
    const now = performance.now()
    const gap = now - this.lastFrame
    this.lastFrame = now
    if (
      gap > FREEZE_MS &&
      document.visibilityState === 'visible' &&
      now - this.bootAt > 1500
    ) {
      this.push('fail', 'FREEZE', `疑似卡死 ${Math.round(gap)}ms（主线程无帧）`, {
        gap: Math.round(gap),
      })
    }
    this.rafId = requestAnimationFrame(this.frame)
  }

  // ---- 日志 ----

  private rel(): number {
    return Math.round(performance.now() - this.startedAt)
  }

  private log(e: Omit<RawEvent, 't'>): void {
    this.events.push({ t: this.rel(), ...e })
    if (this.events.length > MAX_EVENTS) {
      this.events.splice(0, 500)
      this.reportedEventIdx = Math.max(0, this.reportedEventIdx - 500)
    }
    this.scheduleReport()
  }

  private push(
    severity: Severity,
    code: string,
    message: string,
    detail: Record<string, unknown>,
  ): void {
    this.findings.push({
      t: this.rel(),
      severity,
      code,
      caseId: this.activeCase || '未归类',
      message,
      detail,
    })
    if (this.findings.length > 500) {
      this.findings.splice(0, 100)
      this.reportedFindingIdx = Math.max(0, this.reportedFindingIdx - 100)
    }
    this.scheduleReport()
    this.onChange()
  }
}

export function caseTitle(id: string): string {
  const found = SPIKE_CASES.find((c) => c.id === id)
  return found ? found.title : id
}
