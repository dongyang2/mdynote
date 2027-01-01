import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { message } from 'antd'
import { scanNotebook, type NotebookData } from '../core/notebook'
import { originalName, processSyncCopies, type Keep } from '../core/syncBatch'
import type { SyncSnapshot } from '../core/syncConflict'

interface Prompt {
  snapshot: SyncSnapshot
  answer: (keep: Keep | 'later') => void
}

/** 同一个笔记区每次只处理一批。弹窗等待期间不持有文件句柄。 */
export function useSyncCopies(isEditing: () => boolean) {
  const [prompt, setPrompt] = useState<Prompt | null>(null)
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const outstanding = useRef<Prompt | null>(null)
  const deferred = useRef(new Set<string>())
  const pending = useRef(new Set<string>())
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      outstanding.current?.answer('later')
    }
  }, [])

  async function reconcile(data: NotebookData, current: () => boolean, silent = false) {
    const { root, syncConflicts = [] } = data
    if (running.current) return null
    const key = (path: string) => `${root}\0${path}`
    if (!silent) deferred.current.clear()
    const candidates = syncConflicts.filter(path => !deferred.current.has(key(originalName(path))))
    const compared = new Set(syncConflicts.map(originalName))
    for (const path of compared) pending.current.add(key(path))
    const changed = new Set<string>()
    const blocked = new Set<string>()
    if (candidates.length) {
      running.current = true
      try {
        const result = await processSyncCopies(candidates, {
          read: copy => invoke<SyncSnapshot>('read_sync_conflict', { root, copy }),
          sourceExists: (_original, copy) =>
            invoke<boolean>('sync_conflict_source_exists', { root, copy }),
          safe: () => mounted.current && current() && !isEditing(),
          choose: snapshot => new Promise(resolve => {
            const dialog: Prompt = { snapshot, answer(keep) {
              if (outstanding.current !== dialog) return
              outstanding.current = null
              if (keep === 'later') {
                deferred.current.add(key(snapshot.original))
                setPrompt(null)
              } else setBusy(true)
              resolve(keep)
            } }
            outstanding.current = dialog
            setPrompt(dialog)
          }),
          resolve: async (snapshot, keep) => {
            try {
              await invoke('resolve_sync_conflict', { root, snapshot, keep })
            } finally {
              setBusy(false)
              setPrompt(null)
            }
          },
          warn: (path, error) => message.warning(`未处理同步冲突「${path}」：${String(error)}`),
        })
        result.changed.forEach(path => changed.add(path))
        result.pending.forEach(path => blocked.add(path))
      } finally {
        running.current = false
        setBusy(false)
        setPrompt(null)
      }
    }
    if (!current()) return null
    // 选择了副本后，文件头、时间等扫描信息也可能改变。只在此时补扫一次。
    if (changed.size) data = await scanNotebook(root)
    if (!current()) return null
    for (const path of data.syncConflicts ?? []) {
      if (deferred.current.has(key(originalName(path)))) blocked.add(originalName(path))
    }
    pending.current = new Set([...blocked].map(key))
    return { data, changed, blocked, compared }
  }
  return { reconcile, prompt, busy, running, blocked: (root: string, path: string) => pending.current.has(`${root}\0${path}`) }
}
