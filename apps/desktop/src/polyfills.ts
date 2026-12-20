/**
 * 老 WebView 的补丁。
 *
 * 目标设备里有 Android 10 的机器（OPPO R17 的系统 WebView 是 77，2019 年），
 * 语法层面靠 `build.target: 'chrome77'` 降级解决了，但**运行时 API** 不会自动
 * 降级：依赖里用到 `Object.hasOwn` 这种 Chrome 93+ 的方法就会直接抛异常。
 *
 * 这里只补实测缺的、且能在旧内核上安全模拟的 API。别往里塞大件（比如完整的
 * core-js），否则包体和启动时间都要为老设备买单。
 */

type AnyRecord = Record<PropertyKey, unknown>

if (typeof Object.hasOwn !== 'function') {
  Object.defineProperty(Object, 'hasOwn', {
    configurable: true,
    writable: true,
    value: (target: AnyRecord, key: PropertyKey) =>
      Object.prototype.hasOwnProperty.call(target, key),
  })
}

if (typeof Array.prototype.at !== 'function') {
  Object.defineProperty(Array.prototype, 'at', {
    configurable: true,
    writable: true,
    value<T>(this: T[], index: number): T | undefined {
      const length = this.length >>> 0
      let position = Math.trunc(index) || 0
      if (position < 0) position += length
      return position < 0 || position >= length ? undefined : this[position]
    },
  })
}

if (typeof String.prototype.replaceAll !== 'function') {
  Object.defineProperty(String.prototype, 'replaceAll', {
    configurable: true,
    writable: true,
    value(this: string, search: string | RegExp, replacement: string): string {
      if (search instanceof RegExp) {
        if (!search.global) throw new TypeError('replaceAll 的正则必须带 g 标志')
        return this.replace(search, replacement)
      }
      return this.split(search).join(replacement)
    },
  })
}

// tsconfig 的 lib 里没有 es2023，这里用无类型视图挂载
const arrayProto = Array.prototype as unknown as Record<string, unknown>

if (typeof arrayProto.findLast !== 'function') {
  Object.defineProperty(arrayProto, 'findLast', {
    configurable: true,
    writable: true,
    value<T>(this: T[], predicate: (value: T, index: number, array: T[]) => unknown): T | undefined {
      for (let index = this.length - 1; index >= 0; index -= 1) {
        if (predicate(this[index], index, this)) return this[index]
      }
      return undefined
    },
  })
}

if (typeof arrayProto.findLastIndex !== 'function') {
  Object.defineProperty(arrayProto, 'findLastIndex', {
    configurable: true,
    writable: true,
    value<T>(this: T[], predicate: (value: T, index: number, array: T[]) => unknown): number {
      for (let index = this.length - 1; index >= 0; index -= 1) {
        if (predicate(this[index], index, this)) return index
      }
      return -1
    },
  })
}

if (typeof globalThis.structuredClone !== 'function') {
  globalThis.structuredClone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
}
