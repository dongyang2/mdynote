/**
 * 安卓输入法自检页（?spike=1）。
 *
 * 不新建工程：直接复用 App 同一套 createExtensions，所以在这里打字，
 * 打的就是你真实编辑器的那套扩展（代码块 NodeView、数学、StyledText、表格）。
 *
 * 用法：
 *   npm run dev  →  http://localhost:5173/?spike=1
 *   安卓真机：npx tauri android dev + adb reverse tcp:5173 tcp:5173
 */
import { useEffect, useReducer, useRef, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import { createExtensions } from '../editor/extensions'
import { ImeProbe, caseTitle } from './imeProbe'
import { SPIKE_CASES, SPIKE_MARKDOWN } from './spikeDoc'
import StoragePanel from './storagePanel'

const S = {
  page: {
    fontFamily: "'Noto Sans SC','Microsoft YaHei',system-ui,-apple-system,sans-serif",
    fontSize: 14,
    color: '#2b2721',
    background: '#f5f3ee',
    minHeight: '100vh',
    paddingBottom: 40,
  } as const,
  bar: {
    position: 'sticky',
    top: 0,
    zIndex: 20,
    background: '#fbfaf7',
    borderBottom: '1px solid #ddd6c8',
    padding: '8px 10px',
  } as const,
  row: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } as const,
  btn: {
    minHeight: 40,
    padding: '8px 12px',
    borderRadius: 8,
    border: '1px solid #c9c0ae',
    background: '#fff',
    color: '#3f3a33',
    fontSize: 13,
    fontWeight: 600,
  } as const,
  btnPrimary: {
    minHeight: 40,
    padding: '8px 12px',
    borderRadius: 8,
    border: '1px solid #b08a5a',
    background: '#b08a5a',
    color: '#fff',
    fontSize: 13,
    fontWeight: 700,
  } as const,
  input: {
    minHeight: 38,
    padding: '6px 10px',
    borderRadius: 8,
    border: '1px solid #d5ccba',
    background: '#fff',
    fontSize: 13,
    color: '#2b2721',
    flex: '1 1 120px',
  } as const,
  section: { padding: '10px 10px 0' } as const,
  card: {
    background: '#fff',
    border: '1px solid #e2dbcd',
    borderRadius: 10,
    padding: 10,
  } as const,
  caseBtn: (active: boolean, fails: number) =>
    ({
      minHeight: 52,
      padding: '6px 8px',
      borderRadius: 8,
      border: active ? '2px solid #b08a5a' : '1px solid #ddd6c8',
      background: active ? '#fdf7ec' : '#fff',
      textAlign: 'left',
      fontSize: 12,
      lineHeight: 1.3,
      color: '#3f3a33',
      flex: '1 1 46%',
      position: 'relative',
    }) as const,
  badge: (ok: boolean) =>
    ({
      display: 'inline-block',
      minWidth: 18,
      padding: '0 5px',
      borderRadius: 9,
      background: ok ? '#e8f3e6' : '#fbe6e3',
      color: ok ? '#3d6b34' : '#a33a2c',
      fontSize: 11,
      fontWeight: 700,
      marginRight: 4,
    }) as const,
} as const

function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text).then(
      () => true,
      () => false,
    )
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return Promise.resolve(ok)
  } catch {
    return Promise.resolve(false)
  }
}

export default function ImeSpike() {
  const probeRef = useRef<ImeProbe | null>(null)
  if (!probeRef.current) probeRef.current = new ImeProbe()
  const probe = probeRef.current

  const [, force] = useReducer((x: number) => x + 1, 0)
  probe.onChange = force

  const [meta, setMeta] = useState({ model: '', ime: '', note: '' })
  // 机型/输入法随日志一起落盘，改了立刻同步给探针
  useEffect(() => {
    probe.setMeta(meta)
  }, [meta, probe])
  const [toast, setToast] = useState('')

  const editor = useEditor({
    extensions: createExtensions({
      resolveImageSrc: (src) => src,
    }),
    content: SPIKE_MARKDOWN,
    contentType: 'markdown',
    autofocus: false,
    editorProps: {
      attributes: {
        class: 'mdynote-prosemirror',
        spellcheck: 'false',
      },
    },
  })

  useEffect(() => {
    if (!editor) return
    probe.attach(editor)
    return () => probe.detach()
    // 只在编辑器实例变化时重挂
  }, [editor, probe])

  const flash = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(''), 1800)
  }

  const onExport = async () => {
    const json = probe.toJson(meta)
    const ok = await copyText(json)
    // 顺手存一份文件，桌面上能直接打开
    try {
      const blob = new Blob([json], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `ime-spike-${Date.now()}.json`
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      /* 安卓 WebView 上可能不支持下载，剪贴板已经拿到了 */
    }
    flash(ok ? '已复制到剪贴板，贴给开发者即可' : '复制失败，请长按下面文本手动复制')
  }

  const onReset = () => {
    probe.reset()
    editor?.commands.setContent(SPIKE_MARKDOWN, { contentType: 'markdown' })
    flash('已清空判定与事件记录，正文已重置')
  }

  const fails = probe.failCount()
  const warns = probe.warnCount()
  const last = probe.lastResult
  const activeCase = SPIKE_CASES.find((c) => c.id === probe.activeCase)

  return (
    <div style={S.page}>
      <div style={S.bar}>
        <div style={{ ...S.row, justifyContent: 'space-between' }}>
          <div style={{ fontWeight: 800, fontSize: 15 }}>输入法自检</div>
          <div style={S.row}>
            <span style={S.badge(fails === 0)}>失败 {fails}</span>
            <span style={S.badge(warns === 0)}>警告 {warns}</span>
          </div>
        </div>
        <div style={{ ...S.row, marginTop: 8 }}>
          <button style={S.btnPrimary} onClick={onExport}>
            导出结果
          </button>
          <button style={S.btn} onClick={onReset}>
            清空重来
          </button>
        </div>
        <div style={{ marginTop: 6, fontSize: 11, color: '#a39a8b' }}>
          {probe.reportState === 'ok'
            ? `实时落盘已连接 · 已上报 ${probe.reportedEvents} 条事件`
            : probe.reportState === 'error'
              ? '实时落盘不可用（仅保存在本页内存，靠「导出结果」拿）'
              : '等待落盘…'}
        </div>
        {toast ? (
          <div style={{ marginTop: 6, fontSize: 12, color: '#6b6459' }}>{toast}</div>
        ) : null}
      </div>

      <div style={S.section}>
        <div style={{ ...S.card, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            style={S.input}
            placeholder="机型（如 小米14 / Android 14）"
            value={meta.model}
            onChange={(e) => setMeta({ ...meta, model: e.target.value })}
          />
          <input
            style={S.input}
            placeholder="输入法（如 Gboard 拼音）"
            value={meta.ime}
            onChange={(e) => setMeta({ ...meta, ime: e.target.value })}
          />
        </div>
      </div>

      <div style={S.section}>
        <div style={{ fontSize: 12, color: '#6b6459', marginBottom: 6 }}>
          先点一个用例，再按提示操作。判定会自动归属到这个用例。
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {SPIKE_CASES.map((c) => {
            const caseFails = probe.findings.filter(
              (f) => f.caseId === c.id && f.severity === 'fail',
            ).length
            return (
              <button
                key={c.id}
                style={S.caseBtn(probe.activeCase === c.id, caseFails)}
                onClick={() => probe.setCase(c.id)}
              >
                <span style={S.badge(caseFails === 0)}>{caseFails}</span>
                {c.title}
              </button>
            )
          })}
        </div>
        {activeCase ? (
          <div
            style={{
              marginTop: 8,
              padding: '8px 10px',
              background: '#fdf7ec',
              border: '1px solid #e8dcc2',
              borderRadius: 8,
              fontSize: 12,
              color: '#6b5a3a',
              lineHeight: 1.5,
            }}
          >
            <b>{activeCase.title}</b>：{activeCase.hint}
          </div>
        ) : null}
      </div>

      <div style={S.section}>
        <StoragePanel />
      </div>

      <div style={S.section}>
        <div style={{ fontSize: 12, color: '#6b6459', marginBottom: 6 }}>
          编辑区 · <b>先点一下正文再打字</b>（在上面那两个输入框里打字产生不了编辑器事件）
        </div>
        <div
          style={{
            ...S.card,
            padding: 0,
            overflow: 'hidden',
            maxHeight: '46vh',
            overflowY: 'auto',
          }}
        >
          <EditorContent editor={editor} />
        </div>
      </div>

      <div style={S.section}>
        <div
          style={{
            ...S.card,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: 12,
          }}
        >
          <span style={{ color: '#6b6459' }}>最近一次判定</span>
          {last ? (
            <span
              style={{
                fontWeight: 700,
                color: last.code === 'OK' ? '#3d6b34' : '#a33a2c',
              }}
            >
              {last.code}
              {last.code === 'OK'
                ? ` ✓ ${last.committed}`
                : ` ← 提交「${last.committed}」→ 实际「${last.inserted}」`}
            </span>
          ) : (
            <span style={{ color: '#a39a8b' }}>还没有记录</span>
          )}
        </div>
      </div>

      <div style={S.section}>
        <div
          style={{
            ...S.card,
            maxHeight: '30vh',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <div style={{ fontWeight: 700, fontSize: 13 }}>问题列表</div>
          {probe.findings.length === 0 ? (
            <div style={{ color: '#a39a8b', fontSize: 12 }}>暂无问题</div>
          ) : (
            probe.findings
              .slice()
              .reverse()
              .map((f, i) => (
                <div
                  key={`${f.t}-${i}`}
                  style={{
                    fontSize: 12,
                    lineHeight: 1.5,
                    paddingLeft: 8,
                    borderLeft: `3px solid ${f.severity === 'fail' ? '#c4533f' : '#d9a441'}`,
                  }}
                >
                  <span style={{ color: '#a39a8b' }}>{f.t}ms </span>
                  <span style={{ fontWeight: 700 }}>
                    [{f.code}] {f.severity === 'fail' ? '失败' : '警告'}
                  </span>
                  <span style={{ color: '#a39a8b' }}> · {caseTitle(f.caseId)}</span>
                  <div>{f.message}</div>
                </div>
              ))
          )}
        </div>
      </div>
    </div>
  )
}
