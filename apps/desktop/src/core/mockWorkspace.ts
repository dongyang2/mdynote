import sample from '../fixtures/sample.md?raw'

export type ItemKind = 'folder' | 'note' | 'file'
export type TreeSortKey = 'created' | 'modified' | 'name'
export type TreeSortOrder = 'asc' | 'desc'

export interface WorkspaceItem {
  path: string
  kind: ItemKind
  /** 稳定 ID；Markdown 在 frontmatter，文件夹在 .mdynote-id。 */
  id?: string
  /** Markdown frontmatter 里的 modified；旧笔记可能没有。 */
  headerModified?: string
  title: string
  created: string
  modified: string
  /** 笔记内容规范化后的 SHA-256；元数据映射保留它，用于内容版本判断。 */
  contentHash?: string
  body?: string
}

export interface TreeNodeData {
  key: string
  title: string
  kind: ItemKind
  id?: string
  created: string
  modified: string
  children?: TreeNodeData[]
}

export const MOCK_ITEMS: WorkspaceItem[] = [
  {
    path: '随手记.md',
    kind: 'note',
    title: '随手记',
    created: '2020-05-01T09:00:00+08:00',
    modified: '2024-06-01T18:20:00+08:00',
    body: '# 随手记\n\n这条笔记的创建日期比两个文件夹都新，所以它排在文件夹上面。\n\n<span style="color: #27ae60">绿色示例</span>\n\n<mark class="hltr-yellow">黄色高亮示例</mark>\n',
  },
  {
    path: '随笔',
    kind: 'folder',
    title: '随笔',
    created: '2019-03-10',
    modified: '2024-07-01T10:00:00+08:00',
  },
  {
    path: '随笔/第一篇.md',
    kind: 'note',
    title: '第一篇：颜色与字号',
    created: '2019-03-14',
    modified: '2024-05-01T12:00:00+08:00',
    body: sample,
  },
  {
    path: '随笔/第二篇.md',
    kind: 'note',
    title: '第二篇',
    created: '2019-04-01',
    modified: '2024-02-20T09:30:00+08:00',
    body: '# 第二篇\n\n这是第二篇笔记，用来测试标签页切换。\n\n<span style="color: #2980b9">蓝色文字</span>\n\n<mark class="hltr-blue">蓝色高亮</mark>\n',
  },
  {
    path: '归档',
    kind: 'folder',
    title: '归档',
    created: '2018-01-05',
    modified: '2022-01-05T08:00:00+08:00',
  },
  {
    path: '归档/旧项目.md',
    kind: 'note',
    title: '旧项目',
    created: '2017-08-02T21:30:00+08:00',
    modified: '2021-08-02T21:45:00+08:00',
    body: '# 旧项目\n\n迁移过来的旧笔记，创建日期在 meta.yaml 里手工补。\n',
  },
]

export function findItem(path: string): WorkspaceItem | undefined {
  return MOCK_ITEMS.find((item) => item.path === path)
}

/**
 * 混合树：同一父节点下，文件夹和笔记按同一个键排序。
 * 默认创建日期倒序；笔记可以排在文件夹上方。
 */
export function buildTree(
  items: WorkspaceItem[],
  sortKey: TreeSortKey = 'created',
  order: TreeSortOrder = 'desc',
): TreeNodeData[] {
  const nodes = new Map<string, TreeNodeData>()

  for (const item of items) {
    nodes.set(item.path, {
      key: item.path,
      title: item.title,
      kind: item.kind,
      ...(item.id ? { id: item.id } : {}),
      created: item.created,
      modified: item.modified,
      ...(item.kind === 'folder' ? { children: [] } : {}),
    })
  }

  const roots: TreeNodeData[] = []
  for (const item of items) {
    const node = nodes.get(item.path)!
    const parentPath = item.path.split('/').slice(0, -1).join('/')
    const parent = parentPath ? nodes.get(parentPath) : undefined
    if (parent?.children) parent.children.push(node)
    else roots.push(node)
  }

  const compare = (a: TreeNodeData, b: TreeNodeData): number => {
    if (sortKey === 'name') {
      const byName = a.title.localeCompare(b.title, 'zh-Hans-CN', {
        numeric: true,
        sensitivity: 'base',
      })
      return order === 'asc' ? byName : -byName
    }

    const left = sortKey === 'created' ? a.created : a.modified
    const right = sortKey === 'created' ? b.created : b.modified
    const byDate = left.localeCompare(right)
    if (byDate !== 0) return order === 'asc' ? byDate : -byDate
    return a.title.localeCompare(b.title, 'zh-Hans-CN')
  }

  const sortLevel = (level: TreeNodeData[]) => {
    level.sort(compare)
    for (const node of level) {
      if (node.children) sortLevel(node.children)
    }
  }
  sortLevel(roots)

  return roots
}
