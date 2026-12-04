// 从 WebView2 调试端口持续采集 window.__perfMetrics，写 JSONL 并打印汇总。
// 用法：node scripts/collect-perf.mjs [输出文件] [端口]
import { appendFileSync } from 'node:fs'

const outFile = process.argv[2] ?? 'research/perf-live.jsonl'
const port = Number(process.argv[3] ?? 9224)

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function targets() {
  const response = await fetch(`http://127.0.0.1:${port}/json`)
  return response.json()
}

async function main() {
  let ws
  let id = 0
  const pending = new Map()
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const list = await targets()
      const page = list.find((item) => item.type === 'page')
      if (page) {
        ws = new WebSocket(page.webSocketDebuggerUrl)
        break
      }
    } catch {
      // 客户端还没起来
    }
    await sleep(1000)
  }
  if (!ws) {
    console.error('没有找到可调试的页面')
    process.exit(1)
  }
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data)
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message)
      pending.delete(message.id)
    }
  }
  await new Promise((resolve, reject) => {
    ws.onopen = resolve
    ws.onerror = reject
  })
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const mid = ++id
      pending.set(mid, resolve)
      ws.send(JSON.stringify({ id: mid, method, params }))
    })
  const evaluate = async (expression) => {
    const message = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })
    return message.result?.result?.value
  }

  await send('Runtime.enable')
  console.log(`[perf] 已连接，写入 ${outFile}`)
  const byKind = new Map()
  let total = 0
  for (;;) {
    let raw
    try {
      raw = await evaluate(
        `(() => { const m = window.__perfMetrics || []; const out = m.splice(0, m.length); return JSON.stringify(out) })()`,
      )
    } catch (error) {
      console.log('[perf] evaluate 失败（窗口可能已关闭）', String(error))
      break
    }
    if (typeof raw === 'string' && raw.length > 2) {
      const samples = JSON.parse(raw)
      for (const sample of samples) {
        appendFileSync(outFile, `${JSON.stringify(sample)}\n`)
        total += 1
        const entry = byKind.get(sample.kind) ?? { count: 0, max: 0, sum: 0 }
        entry.count += 1
        entry.max = Math.max(entry.max, sample.ms)
        entry.sum += sample.ms
        byKind.set(sample.kind, entry)
        if (sample.kind === 'longtask' && sample.ms > 200) {
          console.log(`[perf] 长任务 ${sample.ms}ms`)
        }
      }
    }
    if (total > 0 && total % 20 === 0) {
      const summary = [...byKind.entries()]
        .map(([kind, value]) => `${kind}: n=${value.count} max=${Math.round(value.max)} avg=${Math.round(value.sum / value.count)}`)
        .join(' | ')
      console.log(`[perf] 已采集 ${total} 条 | ${summary}`)
    }
    await sleep(300)
  }
}

main()
