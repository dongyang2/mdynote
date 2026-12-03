/** 跨笔记区/跨设备使用的稳定 ID；优先 UUID。 */
export function newStableId(): string {
  const cryptoApi = globalThis.crypto
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID()
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export const FOLDER_ID_FILE = '.mdynote-id'
