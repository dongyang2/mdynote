/**
 * 移动端的提醒/确认弹窗（三种形态，统一样式）。
 *
 * - info: 仅提醒，过一会儿自动消失（也允许点遮罩 / 安卓返回键关掉）；
 * - confirm: 必须点确认，点遮罩和返回键都不生效；
 * - confirm-cancel: 需要确认，可以取消（点遮罩 / 返回键 = 取消）。
 *
 * 挂到 document.body：抽屉有 transform + overflow:hidden，画在面板里会被裁掉。
 * 返回键那套历史记录拦截在 MobileApp 里（popstate 处理）。
 */
import { createPortal } from 'react-dom'

export type NoticeDialogKind = 'info' | 'confirm' | 'confirm-cancel'

export interface NoticeDialogSpec {
  kind: NoticeDialogKind
  title?: string
  text: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  /** info 用：过多久自动消失（毫秒） */
  autoDismissMs?: number
  onConfirm?: () => void
  onCancel?: () => void
}

interface Props {
  spec: NoticeDialogSpec | null
  onConfirm: () => void
  onCancel: () => void
  onDismiss: () => void
}

export default function NoticeDialog({ spec, onConfirm, onCancel, onDismiss }: Props) {
  if (!spec) return null
  const onlyConfirm = spec.kind === 'confirm'
  const canCancel = spec.kind === 'confirm-cancel'
  return createPortal(
    <>
      <div
        onClick={() => {
          // 「必须点确认」的弹窗，点外面不算数
          if (onlyConfirm) return
          if (canCancel) onCancel()
          else onDismiss()
        }}
        style={MASK}
        onMouseDown={(event) => event.preventDefault()}
      />
      <div role="dialog" aria-modal="true" style={BOX}>
        {spec.title ? <div style={TITLE}>{spec.title}</div> : null}
        <div style={TEXT}>{spec.text}</div>
        {spec.kind === 'info' ? null : (
          <div style={BUTTONS}>
            {canCancel ? (
              <button type="button" onClick={onCancel} style={CANCEL}>
                {spec.cancelLabel ?? '取消'}
              </button>
            ) : null}
            <button
              type="button"
              onClick={onConfirm}
              style={spec.danger ? DANGER : PRIMARY}
            >
              {spec.confirmLabel ?? '确定'}
            </button>
          </div>
        )}
      </div>
    </>,
    document.body,
  )
}

const MASK = {
  position: 'fixed' as const,
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  zIndex: 69,
  background: 'rgba(28,24,19,0.34)',
}

const BOX = {
  position: 'fixed' as const,
  left: '50%',
  top: '50%',
  transform: 'translate(-50%, -50%)',
  width: 'calc(100vw - 40px)',
  zIndex: 70,
  padding: '18px 16px 14px',
  borderRadius: 16,
  border: '1px solid #e6cfa0',
  background: '#fdf3dc',
  boxShadow: '0 12px 32px rgba(60,48,30,0.28)',
  boxSizing: 'border-box' as const,
  color: '#6b5320',
}

const TITLE = {
  fontSize: 16,
  fontWeight: 700,
  marginBottom: 8,
  color: '#5e4a20',
} as const

const TEXT = {
  fontSize: 15,
  lineHeight: 1.55,
  color: '#6b5320',
  whiteSpace: 'pre-wrap' as const,
  wordBreak: 'break-word' as const,
  overflowWrap: 'anywhere' as const,
}

const BUTTONS = {
  display: 'flex',
  justifyContent: 'flex-end',
  marginTop: 16,
} as const

const PRIMARY = {
  minHeight: 40,
  padding: '8px 18px',
  borderRadius: 10,
  border: 'none',
  background: '#b08a5a',
  color: '#fff',
  fontSize: 14,
  fontWeight: 600,
} as const

const DANGER = {
  ...PRIMARY,
  background: '#b5534a',
} as const

const CANCEL = {
  minHeight: 40,
  padding: '8px 16px',
  marginRight: 10,
  borderRadius: 10,
  border: '1px solid #c9b98f',
  background: '#fffdf7',
  color: '#6b5320',
  fontSize: 14,
  fontWeight: 600,
} as const
