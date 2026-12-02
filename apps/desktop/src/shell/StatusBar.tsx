interface StatusBarProps {
  charCount: number
  line: number
  column: number
  totalLines: number
  /** 右侧灰色提示，未打开笔记区时用来说明内容尚未落盘。 */
  hint?: string
}

export function StatusBar({ charCount, line, column, totalLines, hint }: StatusBarProps) {
  return (
    <footer className="statusbar">
      <span className="status-spacer" />
      <span>{charCount} 字符</span>
      <span className="status-sep">·</span>
      <span>
        行 {line}，列 {column}
      </span>
      <span className="status-sep">·</span>
      <span>共 {totalLines} 行</span>
      {hint && <span className="status-saved">{hint}</span>}
    </footer>
  )
}
