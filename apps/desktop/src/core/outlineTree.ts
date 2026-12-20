/**
 * 大纲树的构建与折叠逻辑。
 *
 * 桌面端（shell/Outline.tsx）和移动端（mobile/MobileOutline.tsx）共用这一份，
 * 因为它们写进 `.mdynote/local/ui-state.json` 的折叠 key 必须完全一致——
 * 同一条记笔记在两边打开时折叠状态要能互通。
 */
import type { HeadingInfo } from '../editor/editorState'

export interface OutlineNode extends HeadingInfo {
  id: string
  children: OutlineNode[]
}

/**
 * 把扁平标题列表还原成层级树。
 *
 * id 不能用 pos：标题上方输入会让所有 pos 平移，行会被整体卸载重建。
 * 用「层级 + 文字 + 重名序号」作稳定 id，pos 只负责跳转。
 */
export function buildOutlineTree(headings: HeadingInfo[]): OutlineNode[] {
  const roots: OutlineNode[] = []
  const stack: OutlineNode[] = []
  const seen = new Map<string, number>()

  for (const heading of headings) {
    const base = `h${heading.level}-${heading.text}`
    const duplicate = seen.get(base) ?? 0
    seen.set(base, duplicate + 1)
    const node: OutlineNode = {
      ...heading,
      id: duplicate === 0 ? base : `${base}~${duplicate}`,
      children: [],
    }
    while (stack.length > 0 && stack[stack.length - 1].level >= heading.level) {
      stack.pop()
    }
    if (stack.length === 0) roots.push(node)
    else stack[stack.length - 1].children.push(node)
    stack.push(node)
  }
  return roots
}

/**
 * 以当前笔记实际出现的最高级标题作为缩进基准：
 * 只有 H4 的笔记，H4 从 0 缩进开始，H5/H6 再依次增加。
 */
export function outlineBaseLevel(headings: HeadingInfo[]): number {
  return headings.length > 0 ? Math.min(...headings.map((heading) => heading.level)) : 1
}

/** 所有节点 id（按先序）和 pos → id 的映射，用于高亮和旧数据过滤。 */
export function collectOutlineIds(tree: OutlineNode[]): {
  ids: string[]
  posToId: Map<number, string>
} {
  const ids: string[] = []
  const posToId = new Map<number, string>()
  const visit = (nodes: OutlineNode[]) => {
    for (const node of nodes) {
      ids.push(node.id)
      posToId.set(node.pos, node.id)
      visit(node.children)
    }
  }
  visit(tree)
  return { ids, posToId }
}

/** 按折叠集合展开成可见行（先序）。 */
export function flattenVisibleOutline(
  tree: OutlineNode[],
  collapsed: Set<string>,
): OutlineNode[] {
  const result: OutlineNode[] = []
  const visit = (nodes: OutlineNode[]) => {
    for (const node of nodes) {
      result.push(node)
      if (!collapsed.has(node.id)) visit(node.children)
    }
  }
  visit(tree)
  return result
}

/**
 * 旧版 ui-state 存的是标题的 pos（纯数字）；升级后按「没有记录」迁移一次，
 * 否则按 pos 过滤会把整份折叠状态判定为失效。
 */
export function isLegacyPositionKeys(keys: string[] | undefined): boolean {
  return keys !== undefined && keys.length > 0 && keys.every((key) => /^\d+$/.test(key))
}

/** 只保留仍然存在的节点 id，顺手丢掉已删除标题留下的旧记录。 */
export function pruneCollapsedKeys(keys: string[] | undefined, tree: OutlineNode[]): string[] {
  if (!keys || keys.length === 0) return []
  const { ids } = collectOutlineIds(tree)
  const idSet = new Set(ids)
  return keys.filter((key) => idSet.has(key))
}
