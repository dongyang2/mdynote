/**
 * 文件目录的排序入口 + 选择面板。
 *
 * 维度（创建时间 / 修改时间 / 名称）和方向（升序 / 降序）分成两组，
 * 不再把「名称 ↑、名称 ↓、创建时间 ↑…」六个选项平铺——那样菜单会很长。
 *
 * 面板用底部弹出层，不挂在抽屉里面：抽屉面板有 transform + overflow:hidden，
 * 挂里面会被裁掉。
 */
import { ArrowDownOutlined, ArrowUpOutlined } from '@ant-design/icons'
import { SORT_KEY_LABELS, SORT_ORDER_LABELS } from './sort'
import type { SortKey, SortOrder, SortState } from './sort'

const KEYS: SortKey[] = ['created', 'modified', 'name']
const ORDERS: SortOrder[] = ['asc', 'desc']

/** 触发按钮：显示当前排序，点了弹面板。 */
export function SortTrigger({ sort, onOpen }: { sort: SortState; onOpen: () => void }) {
  return (
    <button type="button" style={TRIGGER} onClick={onOpen} aria-label="排序方式">
      {SORT_KEY_LABELS[sort.key]}
      <span style={{ marginLeft: 6, fontSize: 12 }}>
        {sort.order === 'asc' ? <ArrowUpOutlined /> : <ArrowDownOutlined />}
      </span>
    </button>
  )
}

interface SheetProps {
  sort: SortState
  onChange: (next: SortState) => void
  onClose: () => void
}

/** 底部面板：两组单选项，点一下立即生效，点遮罩/完成关闭。 */
export function SortSheet({ sort, onChange, onClose }: SheetProps) {
  return (
    <>
      <div onClick={onClose} style={SHEET_MASK} />
      <div style={SHEET}>
        <div style={SHEET_HEADER}>
          <span>排序</span>
          <button type="button" style={DONE} onClick={onClose}>
            完成
          </button>
        </div>

        <div style={SECTION_LABEL}>排序依据</div>
        <div style={ROW}>
          {KEYS.map((key) => (
            <button
              key={key}
              type="button"
              style={{ ...CHIP, ...(sort.key === key ? CHIP_ACTIVE : null) }}
              onClick={() => onChange({ ...sort, key })}
            >
              {SORT_KEY_LABELS[key]}
            </button>
          ))}
        </div>

        <div style={SECTION_LABEL}>顺序</div>
        <div style={ROW}>
          {ORDERS.map((order) => (
            <button
              key={order}
              type="button"
              style={{ ...CHIP, ...(sort.order === order ? CHIP_ACTIVE : null) }}
              onClick={() => onChange({ ...sort, order })}
            >
              {SORT_ORDER_LABELS[order]}
            </button>
          ))}
        </div>
      </div>
    </>
  )
}

const TRIGGER = {
  minHeight: 40,
  padding: '6px 10px',
  borderRadius: 8,
  border: '1px solid #d5ccba',
  background: '#fff',
  color: '#3f3a33',
  fontSize: 13,
  fontWeight: 600,
  display: 'flex',
  alignItems: 'center',
  whiteSpace: 'nowrap',
  flexShrink: 0,
  alignSelf: 'flex-start',
} as const

const SHEET_MASK = {
  position: 'fixed',
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  zIndex: 40,
  background: 'rgba(28,24,19,0.34)',
} as const

const SHEET = {
  position: 'fixed',
  left: 0,
  right: 0,
  bottom: 0,
  zIndex: 41,
  background: '#fbfaf7',
  borderTopLeftRadius: 16,
  borderTopRightRadius: 16,
  padding: '12px 14px 20px',
  boxShadow: '0 -4px 20px rgba(0,0,0,0.16)',
} as const

const SHEET_HEADER = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  fontSize: 15,
  fontWeight: 700,
  color: '#3f3a33',
  paddingBottom: 8,
} as const

const DONE = {
  minHeight: 36,
  padding: '6px 12px',
  borderRadius: 8,
  border: '1px solid #b08a5a',
  background: '#b08a5a',
  color: '#fff',
  fontSize: 13,
  fontWeight: 700,
} as const

const SECTION_LABEL = {
  fontSize: 12,
  color: '#a39a8b',
  padding: '8px 0 6px',
} as const

const ROW = {
  display: 'flex',
  flexWrap: 'wrap',
} as const

const CHIP = {
  minHeight: 40,
  marginRight: 8,
  marginBottom: 4,
  padding: '8px 14px',
  borderRadius: 8,
  border: '1px solid #d5ccba',
  background: '#fff',
  color: '#3f3a33',
  fontSize: 14,
  fontWeight: 600,
} as const

const CHIP_ACTIVE = {
  borderColor: '#b08a5a',
  background: '#b08a5a',
  color: '#fff',
} as const
