/**
 * 开发期交互延迟采集器（仅 dev 构建）。
 *
 * 采集内容：
 *  - caret-after-click：在正文里按下鼠标 → 编辑器选区真正变化的延迟（"点不中"）
 *  - tab-switch：点标签页 → 活动标签 DOM 更新的延迟
 *  - type-tx / type-paint：按键 → 事务 / 下一帧的延迟
 *  - longtask：主线程长任务（>50ms）
 *  - frame-gap：相邻两帧间隔（掉帧）
 *
 * 数据放在 window.__perfMetrics（数组，按需 splice 取走）和 window.__perfSummary。
 */
import type { Editor } from '@tiptap/core'

interface PerfSample {
  kind: string
  ms: number
  t: number
  detail?: string
  x?: number
  y?: number
}

const MAX_SAMPLES = 20000

export function installPerfMonitor(editor: Editor): void {
  if (!import.meta.env.DEV) return
  const win = window as unknown as {
    __perfMetrics?: PerfSample[]
    __perfInstalled?: boolean
    __perfReset?: () => void
    __perfSummary?: () => Record<string, { count: number; p50: number; p95: number; max: number }>
  }
  if (win.__perfInstalled) return
  win.__perfInstalled = true

  const samples: PerfSample[] = []
  win.__perfMetrics = samples
  const push = (sample: PerfSample) => {
    samples.push(sample)
    if (samples.length > MAX_SAMPLES) samples.splice(0, samples.length - MAX_SAMPLES)
  }
  const now = () => performance.now()

  // 编辑器卸载后（如测试结束）定时器仍可能触发，访问 view 会抛错
  const safeFrom = () => {
    try {
      return editor.isDestroyed ? null : editor.state.selection.from
    } catch {
      return null
    }
  }
  const safeFocus = () => {
    try {
      return !editor.isDestroyed && editor.view.hasFocus()
    } catch {
      return false
    }
  }

  // ---- 记录最近一次点击（标签/文件树），供 App 计算"从点击到笔记可用" ----
  document.addEventListener(
    'pointerdown',
    (event) => {
      const target = event.target as HTMLElement | null
      const tab = target?.closest('[data-tab-path]') as HTMLElement | null
      const tree = target?.closest('[data-tree-path]') as HTMLElement | null
      const path = tab?.dataset.tabPath ?? tree?.dataset.treePath ?? ''
      ;(window as unknown as { __lastNavClick?: { t: number; path: string } }).__lastNavClick = {
        t: performance.now(),
        path,
      }
    },
    true,
  )

  // ---- 输入延迟：事件产生到 handler 执行的间隔（主线程被占用时会变大）----
  const recordInputLag = (kind: string, timeStamp: number, detail?: string) => {
    const lag = now() - timeStamp
    if (lag < 0 || lag > 30000) return
    push({ kind, ms: +lag.toFixed(1), t: Date.now(), detail })
  }

  // ---- 点击 → 选区变化 ----
  let pendingClick: {
    t: number
    ts: number
    x: number
    y: number
    timer: number
  } | null = null
  const describePoint = (x: number, y: number) => {
    const element = document.elementFromPoint(x, y) as HTMLElement | null
    if (!element) return 'none'
    return `${element.tagName}.${(element.className || '').toString().slice(0, 30)}`
  }
  document.addEventListener(
    'pointerdown',
    (event) => {
      const target = event.target as HTMLElement | null
      if (!target?.closest('.mdynote-prosemirror')) {
        // 点到别处（标签、侧栏、工具栏）就放弃这次"点正文"的待定记录
        if (pendingClick) window.clearTimeout(pendingClick.timer)
        pendingClick = null
        return
      }
      recordInputLag('input-lag-pointer', event.timeStamp, 'editor')
      const x = event.clientX
      const y = event.clientY
      const current = {
        t: now(),
        ts: event.timeStamp,
        x,
        y,
        timer: window.setTimeout(() => {
          // 120ms 内没产生选区变化：记下点击位置和命中的元素，方便定位"点不中"
          if (!pendingClick) return
          const from = safeFrom()
          if (from === null) {
            pendingClick = null
            return
          }
          push({
            kind: 'click-no-selection',
            ms: 120,
            t: Date.now(),
            x,
            y,
            detail: `${describePoint(x, y)} | sel=${from} | editable=${editor.isEditable} | focus=${safeFocus()}`,
          })
          pendingClick = null
        }, 120),
      }
      if (pendingClick) window.clearTimeout(pendingClick.timer)
      pendingClick = current
    },
    true,
  )
  editor.on('selectionUpdate', () => {
    if (!pendingClick) return
    const { t, ts, x, y, timer } = pendingClick
    window.clearTimeout(timer)
    pendingClick = null
    const elapsed = now() - t
    push({ kind: 'caret-after-click', ms: +elapsed.toFixed(1), t: Date.now(), x, y })
    push({ kind: 'caret-total', ms: +(now() - ts).toFixed(1), t: Date.now() })
    window.requestAnimationFrame(() => {
      push({ kind: 'caret-paint', ms: +(now() - ts).toFixed(1), t: Date.now() })
    })
  })

  // ---- 点标签 → 活动标签更新 ----
  let pendingTab: { t: number; path: string } | null = null
  document.addEventListener(
    'pointerdown',
    (event) => {
      const target = event.target as HTMLElement | null
      const tab = target?.closest('[data-tab-path]') as HTMLElement | null
      if (tab) {
        recordInputLag('input-lag-tab', event.timeStamp, tab.dataset.tabPath ?? '')
        pendingTab = { t: now(), path: tab.dataset.tabPath ?? '' }
      }
    },
    true,
  )
  const tabObserver = new MutationObserver(() => {
    if (!pendingTab) return
    const active = document.querySelector('.tab.active')?.getAttribute('data-tab-path') ?? ''
    if (active === pendingTab.path) {
      push({ kind: 'tab-switch', ms: +(now() - pendingTab.t).toFixed(1), t: Date.now(), detail: active })
      pendingTab = null
    }
  })
  tabObserver.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] })

  // ---- 按键 → 事务 / 下一帧 ----
  let pendingKey: { t: number; key: string } | null = null
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key.length !== 1 && event.key !== 'Backspace' && event.key !== 'Enter') return
      const target = event.target as HTMLElement | null
      if (!target?.closest('.mdynote-prosemirror')) return
      recordInputLag('input-lag-key', event.timeStamp, event.key)
      pendingKey = { t: now(), key: event.key }
    },
    true,
  )
  editor.on('transaction', () => {
    if (!pendingKey) return
    const { t: keyTime, key } = pendingKey
    pendingKey = null
    push({ kind: 'type-tx', ms: +(now() - keyTime).toFixed(1), t: Date.now(), detail: key })
    window.requestAnimationFrame(() => {
      push({ kind: 'type-paint', ms: now() - keyTime, t: Date.now(), detail: key })
    })
  })

  // App 里记录的切换耗时（switch-sync / switch-frame）并入统一缓冲
  window.setInterval(() => {
    const win2 = window as unknown as { __perfSamples?: Array<{ kind: string; ms: number }> }
    const extra = win2.__perfSamples
    if (!extra || extra.length === 0) return
    for (const sample of extra.splice(0, extra.length)) {
      push({ kind: sample.kind, ms: sample.ms, t: Date.now() })
    }
  }, 200)

  // ---- 所有 mousedown：目标元素 + 是否落在正文/滚动容器/大纲 + 选区是否变化 ----
  document.addEventListener(
    'mousedown',
    (event) => {
      const target = event.target as HTMLElement | null
      const before = safeFrom() ?? 0
      push({
        kind: 'mousedown',
        ms: 0,
        t: Date.now(),
        x: event.clientX,
        y: event.clientY,
        detail:
          `${target?.tagName}.${(target?.className || '').toString().slice(0, 24)}` +
          ` pm=${Boolean(target?.closest('.mdynote-prosemirror'))}` +
          ` scroll=${Boolean(target?.closest('.editor-scroll'))}` +
          ` outline=${Boolean(target?.closest('.outline'))}` +
          ` before=${before}`,
      })
      window.setTimeout(() => {
        const after = safeFrom()
        if (after === null) return
        push({
          kind: 'mousedown-after',
          ms: 200,
          t: Date.now(),
          x: event.clientX,
          y: event.clientY,
          detail: `after=${after} changed=${after !== before} focus=${safeFocus()}`,
        })
      }, 200)
    },
    true,
  )

  // ---- 选区变化（用于抓"选中一个字符后又弹回竖线"）----
  editor.on('selectionUpdate', () => {
    try {
      if (editor.isDestroyed) return
      const { from, to, empty } = editor.state.selection
      const stack = new Error().stack ?? ''
      const frames = stack
        .split('\n')
        .slice(1, 6)
        .map((line) => line.trim().replace(/^at /, '').replace(/http:\/\/localhost:5173\/src\//, ''))
        .join(' <- ')
      push({
        kind: 'selection',
        ms: 0,
        t: Date.now(),
        detail: `from=${from} to=${to} empty=${empty} | ${frames}`,
      })
    } catch {
      // 忽略
    }
  })

  // ---- 点击（拖选后浏览器还会补发 click，可能把选区收掉）----
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target as HTMLElement | null
      push({
        kind: 'click',
        ms: 0,
        t: Date.now(),
        x: event.clientX,
        y: event.clientY,
        detail: `${target?.tagName}.${(target?.className || '').toString().slice(0, 24)} detail=${event.detail}`,
      })
    },
    true,
  )

  // ---- 长任务 ----
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        push({ kind: 'longtask', ms: Math.round(entry.duration), t: Date.now() })
      }
    }).observe({ entryTypes: ['longtask'] })
  } catch {
    // 不支持就跳过
  }

  // ---- 帧间隔 ----
  let last = now()
  const frame = () => {
    const current = now()
    const gap = current - last
    last = current
    if (gap > 32) push({ kind: 'frame-gap', ms: Math.round(gap), t: Date.now() })
    window.requestAnimationFrame(frame)
  }
  window.requestAnimationFrame(frame)

  win.__perfReset = () => {
    samples.length = 0
  }
  win.__perfSummary = () => {
    const byKind: Record<string, number[]> = {}
    for (const sample of samples) {
      ;(byKind[sample.kind] ??= []).push(sample.ms)
    }
    const result: Record<string, { count: number; p50: number; p95: number; max: number }> = {}
    for (const [kind, list] of Object.entries(byKind)) {
      const sorted = [...list].sort((a, b) => a - b)
      const pick = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]
      result[kind] = {
        count: sorted.length,
        p50: +pick(0.5).toFixed(1),
        p95: +pick(0.95).toFixed(1),
        max: +sorted[sorted.length - 1].toFixed(1),
      }
    }
    return result
  }
}
