#!/usr/bin/env node
/**
 * 重置手机笔记区的「界面记忆」（.mdynote/local/ui-state-mobile.json）。
 *
 * 默认把它整个复原成初始状态（只留 version + 空的 outlineCollapsed）：
 * 文件目录的展开记录、大纲折叠、排序、上次打开的笔记、光标/滚动位置全清掉，
 * 于是下次启动就是「默认折叠」的新行为。
 *
 * 用法：
 *   node scripts/reset-mobile-ui-state.mjs                    # 唯一一台设备，默认路径
 *   node scripts/reset-mobile-ui-state.mjs --device d6f98494
 *   node scripts/reset-mobile-ui-state.mjs --path /storage/.../ui-state-mobile.json
 *   node scripts/reset-mobile-ui-state.mjs --keep             # 只清折叠记录，保留排序/上次笔记/光标/滚动
 *   node scripts/reset-mobile-ui-state.mjs --file local.json  # 对本地文件操作（不连设备，便于测试）
 *   node scripts/reset-mobile-ui-state.mjs --adb /mnt/e/.../adb.exe   # 指定 adb（WSL 下没设 ANDROID_HOME 时）
 *
 * 注意：APP 里如果正开着，它内存里的状态可能再写回去；请先杀掉 App：
 *   adb shell am force-stop com.mdynote.desktop.debug
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const DEFAULT_REMOTE =
  '/storage/emulated/0/Download/notes/.mdynote/local/ui-state-mobile.json'
const APP_ID = 'com.mdynote.desktop.debug'
const FRESH_STATE = { version: 1, outlineCollapsed: {} }

function parseArgs(argv) {
  const options = { device: '', path: DEFAULT_REMOTE, keep: false, file: '', adb: '' }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--keep') options.keep = true
    else if (arg === '--device') options.device = argv[++i] ?? ''
    else if (arg === '--path') options.path = argv[++i] ?? DEFAULT_REMOTE
    else if (arg === '--file') options.file = argv[++i] ?? ''
    else if (arg === '--adb') options.adb = argv[++i] ?? ''
    else if (arg === '--help' || arg === '-h') {
      console.log('用法见文件头注释')
      process.exit(0)
    } else {
      console.error(`未知参数：${arg}`)
      process.exit(2)
    }
  }
  return options
}

function resolveAdb(preferred) {
  const home = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT
  const candidates = []
  if (preferred) candidates.push(preferred)
  if (process.env.ADB) candidates.push(process.env.ADB)
  if (home) candidates.push(join(home, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb'))
  // WSL 下没有 ANDROID_HOME：常见的 Windows 安装位置兜底
  candidates.push('/mnt/e/Env/android/SDK/platform-tools/adb.exe')
  candidates.push('adb')
  return candidates.find((candidate) => candidate === 'adb' || existsSync(candidate)) ?? 'adb'
}

/**
 * Windows 的 adb.exe 只认 Windows 路径；在 WSL 里跑这个脚本时，临时文件路径
 * 得用 `wslpath -w` 转一下，否则 pull/push 都会报 cannot stat。
 */
function toAdbPath(target, adb) {
  const windowsAdb = adb.toLowerCase().endsWith('.exe')
  if (process.platform === 'win32' || !windowsAdb) return target
  try {
    return execFileSync('wslpath', ['-w', target], { encoding: 'utf8' }).trim()
  } catch {
    return target
  }
}

function resolveDevice(adb, preferred) {
  if (preferred) return preferred
  const output = execFileSync(adb, ['devices'], { encoding: 'utf8' })
  const devices = output
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('List of devices') && !line.startsWith('*'))
    .map((line) => line.split(/\s+/))
    .filter((parts) => parts[1] === 'device')
    .map((parts) => parts[0])
  if (devices.length === 0) {
    console.error('没有在线的设备（adb devices 是空的）')
    process.exit(1)
  }
  if (devices.length > 1) {
    console.error(`有多台设备，请用 --device 指定：${devices.join(', ')}`)
    process.exit(1)
  }
  return devices[0]
}

function resetState(current, keep) {
  if (!current || typeof current !== 'object') return { ...FRESH_STATE }
  if (!keep) return { ...FRESH_STATE }
  const next = { ...current }
  delete next.treeExpanded
  delete next.outlineCollapsed
  next.outlineCollapsed = {}
  return next
}

function main() {
  const options = parseArgs(process.argv.slice(2))

  if (options.file) {
    const raw = existsSync(options.file) ? readFileSync(options.file, 'utf8') : '{}'
    let current
    try {
      current = JSON.parse(raw)
    } catch {
      current = {}
    }
    const next = resetState(current, options.keep)
    writeFileSync(options.file, `${JSON.stringify(next, null, 2)}\n`)
    console.log(`已重置本地文件：${options.file}`)
    console.log(JSON.stringify(next))
    return
  }

  const adb = resolveAdb(options.adb)
  const device = resolveDevice(adb, options.device)
  // 临时文件放当前目录：WSL 下 /tmp 是 Linux 路径，Windows 的 adb.exe 读不到
  const tempDir = mkdtempSync(join(process.cwd(), '.tmp-ui-state-'))
  const tempFile = join(tempDir, 'ui-state-mobile.json')

  // 先杀进程：否则 App 内存里的旧状态可能又写回磁盘
  try {
    execFileSync(adb, ['-s', device, 'shell', 'am', 'force-stop', APP_ID])
  } catch {
    /* 没装/没跑也无所谓 */
  }

  let current = {}
  try {
    execFileSync(adb, ['-s', device, 'pull', options.path, toAdbPath(tempFile, adb)], {
      stdio: 'pipe',
    })
    current = JSON.parse(readFileSync(tempFile, 'utf8'))
  } catch {
    console.log('设备上还没有这份记录，直接写入初始状态')
  }

  const next = resetState(current, options.keep)
  try {
    writeFileSync(tempFile, `${JSON.stringify(next, null, 2)}\n`)
    execFileSync(adb, ['-s', device, 'push', toAdbPath(tempFile, adb), options.path])
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
  console.log(`已重置 ${device} 的 ${options.path}`)
  console.log(JSON.stringify(next))
}

main()
