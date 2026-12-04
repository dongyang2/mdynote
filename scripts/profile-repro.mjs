// 采集用户操作期间的 WebView2 CPU 采样，归因到具体函数。
import { writeFileSync } from 'node:fs'

const seconds = Number(process.argv[2] ?? 40)
const port = Number(process.argv[3] ?? 9224)
const outFile = process.argv[4] ?? 'research/profile.cpuprofile'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function main() {
  const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
  const page = list.find((t) => t.type === 'page')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  let id = 0
  const pending = new Map()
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
    const message = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    return message.result?.result?.value
  }
  await send('Runtime.enable')
  await send('Performance.enable')
  const before = await evaluate(`(() => { const m = {}; performance.getEntriesByType('resource'); return 'ok' })()`)
  const metricsBefore = await send('Performance.getMetrics')
  await send('Profiler.enable')
  await send('Profiler.setSamplingInterval', { interval: 200 })
  await send('Profiler.start')
  console.log(`[profile] 开始采样 ${seconds}s，请现在开始复现操作`)
  await sleep(seconds * 1000)
  const stopped = await send('Profiler.stop')
  const profile = stopped.result.profile
  writeFileSync(outFile, JSON.stringify(profile))
  const metricsAfter = await send('Performance.getMetrics')
  const nameOf = (metric) => metric?.metrics?.find((m) => m.name === (metric === metricsBefore ? 'TaskDuration' : 'TaskDuration'))
  const toMap = (message) => Object.fromEntries((message.result.metrics ?? []).map((m) => [m.name, m.value]))
  const a = toMap(metricsBefore)
  const b = toMap(metricsAfter)
  const delta = (key) => +(((b[key] ?? 0) - (a[key] ?? 0)) * 1000).toFixed(1)
  console.log('[profile] metrics: Task', delta('TaskDuration'), 'ms | Script', delta('ScriptDuration'), 'ms | Layout', delta('LayoutDuration'), 'ms | RecalcStyle', delta('RecalcStyleDuration'), 'ms | lay outs', b.LayoutCount - a.LayoutCount, '| style recalc', b.RecalcStyleCount - a.RecalcStyleCount)
  console.log('samples:', profile.samples.length, 'nodes:', profile.nodes.length)

  // 自耗时聚合
  const byId = new Map(profile.nodes.map((node) => [node.id, node]))
  const self = new Map()
  for (let index = 0; index < profile.samples.length; index += 1) {
    const node = byId.get(profile.samples[index])
    if (!node) continue
    const frame = node.callFrame
    const key = `${frame.functionName || '(anonymous)'} @ ${frame.url.split('/').pop()}:${frame.lineNumber + 1}`
    const delta = index + 1 < profile.samples.length ? profile.timeDeltas[index + 1] : 0
    self.set(key, (self.get(key) ?? 0) + delta / 1000)
  }
  const top = [...self.entries()].sort((x, y) => y[1] - x[1]).slice(0, 25)
  console.log('[profile] top self time (ms):')
  for (const [key, ms] of top) console.log(`  ${ms.toFixed(1).padStart(9)}  ${key}`)
  ws.close()
}

main()
