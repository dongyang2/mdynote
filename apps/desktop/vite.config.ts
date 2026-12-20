import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { appendFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'

/** Node 侧的 req/res 只用到这几个成员，就近声明，避免引入 @types/node 污染全局类型 */
type MinimalRequest = {
  method?: string
  on(event: 'data' | 'end', cb: (chunk?: unknown) => void): void
}
type MinimalResponse = {
  statusCode: number
  setHeader?(name: string, value: string): void
  end(body?: string): void
}

/**
 * 把 ?spike=1 自检页的 IME 事件实时落到磁盘，方便开发者边打字边看结果。
 * 只在 dev server 生效（apply: 'serve'），正式构建里完全没有这段代码。
 * 落盘位置：<仓库根>/.spike-log/session.jsonl（已 gitignore）
 */
function spikeLogPlugin(): Plugin {
  return {
    name: 'mdynote-spike-log',
    apply: 'serve',
    configureServer(server) {
      const outDir = resolve(server.config.root, '../..', '.spike-log')
      const outFile = resolve(outDir, 'session.jsonl')
      server.middlewares.use('/__spike/log', (req, res) => {
        const request = req as unknown as MinimalRequest
        const response = res as unknown as MinimalResponse

        // 打包后的页面跑在 tauri://localhost 下，是跨域请求，必须放行并处理预检
        response.setHeader?.('Access-Control-Allow-Origin', '*')
        response.setHeader?.('Access-Control-Allow-Headers', 'content-type')
        response.setHeader?.('Access-Control-Allow-Methods', 'POST, OPTIONS')

        if (request.method === 'OPTIONS') {
          response.statusCode = 204
          response.end()
          return
        }
        if (request.method !== 'POST') {
          response.statusCode = 405
          response.end()
          return
        }

        let body = ''
        request.on('data', (chunk) => {
          body += String(chunk ?? '')
        })
        request.on('end', () => {
          void (async () => {
            try {
              await mkdir(outDir, { recursive: true })
              // 一行一个 JSON 对象，保持 JSONL 可解析
              await appendFile(outFile, `${body.replace(/\r?\n/g, ' ')}\n`, 'utf8')
              response.statusCode = 204
              response.end()
            } catch (err) {
              response.statusCode = 500
              response.end(String(err))
            }
          })()
        })
      })
    },
  }
}

export default defineConfig({
  build: {
    // 安卓老机器跑不动新语法：OPPO R17（Android 10）的系统 WebView 是 77，
    // 不认识 ?. 和 ??，整个 bundle 会直接 SyntaxError 白屏。
    // 统一降到 Chrome 77，现代 WebView2 跑降级代码没有副作用。
    target: 'chrome77',
  },
  plugins: [react(), spikeLogPlugin()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
  },
})
