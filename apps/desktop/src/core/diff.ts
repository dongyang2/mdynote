/** 冲突预览：只找出「第一段不同」的位置，够用来展示冲突在哪，开销远小于完整 diff。 */
export interface ConflictPreview {
  /** 1-based 行号：两边从这一行开始不同 */
  startLine: number
  /** 我的版本在这一段的行（最多 limit 行） */
  mine: string[]
  /** 磁盘版本在这一段的行（最多 limit 行） */
  theirs: string[]
  /** 我的版本这一段还有多少行没展示 */
  mineRemaining: number
  /** 磁盘版本这一段还有多少行没展示 */
  theirsRemaining: number
}

function normalizeNewlines(value: string): string {
  return value.replace(/\r\n?/g, '\n')
}

export function previewConflict(
  mine: string,
  theirs: string,
  limit = 6,
): ConflictPreview | null {
  const left = normalizeNewlines(mine)
  const right = normalizeNewlines(theirs)
  if (left === right) return null
  const mineLines = left.split('\n')
  const theirsLines = right.split('\n')
  const shortest = Math.min(mineLines.length, theirsLines.length)

  let prefix = 0
  while (prefix < shortest && mineLines[prefix] === theirsLines[prefix]) prefix += 1

  let suffix = 0
  while (
    suffix < shortest - prefix &&
    mineLines[mineLines.length - 1 - suffix] === theirsLines[theirsLines.length - 1 - suffix]
  ) {
    suffix += 1
  }

  const mineChanged = Math.max(0, mineLines.length - prefix - suffix)
  const theirsChanged = Math.max(0, theirsLines.length - prefix - suffix)
  const take = Math.max(0, limit)

  return {
    startLine: prefix + 1,
    mine: mineLines.slice(prefix, prefix + Math.min(take, mineChanged)),
    theirs: theirsLines.slice(prefix, prefix + Math.min(take, theirsChanged)),
    mineRemaining: Math.max(0, mineChanged - take),
    theirsRemaining: Math.max(0, theirsChanged - take),
  }
}
