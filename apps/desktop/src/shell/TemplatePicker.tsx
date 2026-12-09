import { useEffect, useState } from 'react'
import { Button, Empty, Input, Modal, Spin } from 'antd'
import { DeleteOutlined, FileTextOutlined } from '@ant-design/icons'
import { templateTitle, type NoteTemplate } from '../core/templates'

export interface TemplatePickerProps {
  open: boolean
  /** new：按模板新建文件；insert：把模板内容插到当前笔记末尾 */
  mode: 'new' | 'insert'
  templates: NoteTemplate[]
  loading?: boolean
  /** 当前笔记正文；null 表示没有打开的笔记，不能保存模板 */
  currentBody: string | null
  onPick: (template: NoteTemplate) => void
  onSaveAsTemplate: (name: string, body: string) => Promise<void> | void
  onDeleteTemplate: (template: NoteTemplate) => Promise<void> | void
  onClose: () => void
}

/**
 * 模板选择窗口。模板就是笔记区里 `.mdynote/mold/*.md` 的普通 Markdown 文件，
 * 窗口里可以选一个用掉，也可以把当前笔记正文存成新模板、或删掉旧模板。
 */
export function TemplatePicker({
  open,
  mode,
  templates,
  loading = false,
  currentBody,
  onPick,
  onSaveAsTemplate,
  onDeleteTemplate,
  onClose,
}: TemplatePickerProps) {
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState('')

  useEffect(() => {
    if (!open) {
      setName('')
      setSaving(false)
      setDeleting('')
    }
  }, [open])

  const save = async () => {
    if (!currentBody) return
    setSaving(true)
    try {
      await onSaveAsTemplate(name, currentBody)
      setName('')
    } finally {
      setSaving(false)
    }
  }

  const remove = async (template: NoteTemplate) => {
    setDeleting(template.name)
    try {
      await onDeleteTemplate(template)
    } finally {
      setDeleting('')
    }
  }

  return (
    <Modal
      open={open}
      title={mode === 'new' ? '按模板新建文件' : '插入模板'}
      width={520}
      footer={null}
      onCancel={onClose}
      destroyOnHidden
    >
      <div className="template-save">
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="把当前正文存为模板，输入模板名"
          onPressEnter={() => void save()}
          disabled={!currentBody || saving}
          allowClear
        />
        <Button onClick={() => void save()} loading={saving} disabled={!currentBody}>
          保存为模板
        </Button>
      </div>
      {currentBody === null ? (
        <div className="template-hint">先打开一篇笔记，才能把正文保存为模板</div>
      ) : null}

      <div className="template-list">
        {loading ? (
          <div className="template-loading">
            <Spin size="small" />
          </div>
        ) : templates.length === 0 ? (
          <Empty
            description={
              <span>
                还没有模板。
                <br />
                模板就是 <code>.mdynote/mold/</code> 里的 .md 文件，可以先在上面输入名字把当前正文存进去。
              </span>
            }
          />
        ) : (
          templates.map((template) => (
            <div key={template.name} className="template-item">
              <button
                type="button"
                className="template-open"
                title={template.path}
                onClick={() => onPick(template)}
              >
                <FileTextOutlined />
                <span>{templateTitle(template.name)}</span>
              </button>
              <Button
                size="small"
                type="text"
                danger
                icon={<DeleteOutlined />}
                loading={deleting === template.name}
                onClick={() => void remove(template)}
                title="删除模板"
              />
            </div>
          ))
        )}
      </div>
    </Modal>
  )
}
