// 必须在所有其他 import 之前：老 WebView 缺的运行时 API（见 polyfills.ts）
import './polyfills'
import { createRoot } from 'react-dom/client'
import 'antd/dist/reset.css'
import 'katex/dist/katex.min.css'
import './styles.css'

const params = new URLSearchParams(window.location.search)

// 安卓输入法自检页：只对开发构建开放（?spike=1 或 VITE_SPIKE=1）。
// 它是排查工具，不该进正式包，所以用 import.meta.env.DEV 兜底 +
// 动态导入——正式构建里这个分支会被常量折叠掉，探针代码不进主 bundle。
const isSpike =
  import.meta.env.DEV &&
  (params.get('spike') === '1' || import.meta.env.VITE_SPIKE === '1')

// 移动端外壳：选笔记区 → 列表 → 编辑 → 自动保存
// 打包时 VITE_MOBILE 会被替换成字面量，isMobileBuild 因此是编译期常量；
// 单独写成变量而不是拼进 || 里，是为了让下面那串 if 能被常量折叠掉。
const isMobileBuild = import.meta.env.VITE_MOBILE === '1'
const isMobileQuery = params.get('mobile') === '1'

// index.html 里那层静态启动页（React 加载前盖着的）文案改一下：
// 手机端启动直接恢复上次那篇，说「正在打开笔记区」会让人以为要先选目录。
if (isMobileBuild || isMobileQuery) {
  const hint = document.querySelector('.boot-fallback-hint')
  if (hint) hint.textContent = '正在打开上次的笔记…'
}

const root = createRoot(document.getElementById('root')!)

// 三个入口都用动态导入。VITE_MOBILE=1 打包时 isMobileBuild 恒为 true，
// 后面「桌面 App」那一支成了死代码，Rollup 不会产出它的 chunk，
// 安卓包里就不会再捎带一整份桌面端 UI（antd 那 650KB）。
if (isSpike) {
  void import('./dev/imeSpike').then(({ default: ImeSpike }) => {
    root.render(<ImeSpike />)
  })
} else if (isMobileBuild) {
  void import('./mobile/MobileApp').then(({ default: MobileApp }) => {
    root.render(<MobileApp />)
  })
} else if (isMobileQuery) {
  // 开发时用 ?mobile=1 切到移动端外壳
  void import('./mobile/MobileApp').then(({ default: MobileApp }) => {
    root.render(<MobileApp />)
  })
} else {
  void import('./App').then(({ default: App }) => {
    root.render(<App />)
  })
}
