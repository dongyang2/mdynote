由于市面上流行的markdown编辑器都不太好用，要么有这个小问题，要么有那个小问题。个人是word+编程用户，希望写一个操作习惯更接近word或者代码ide的编辑环境的markdown编辑器，于是诞生了这个小项目。

────────────────────────
技术栈与版本锁定（桌面端）

- Tauri 2 + Rust（桌面壳；Windows 构建需要 Rust + MSVC Build Tools）
- React 19.3 + TypeScript + Vite 8
- TipTap 3.35.0（@tiptap/core / @tiptap/react / @tiptap/starter-kit 及扩展）
- @tiptap/markdown 3.35.0（Beta；锁版本，升级前先跑 fixtures 回归）
- Ant Design 6.7
- Markdown 方言：GFM + 围栏代码块 + 图片 + 内联 <span style="color; font-size">

开发（Windows 原生：Node + Rust + VS Build Tools）：
  npm run tauri:dev     # 起 Vite + Tauri 桌面窗口
  npm run tauri:build   # 打 NSIS 安装包（2.8MB）

一键打包（推荐）：
  scripts\pack-win-release.bat              # 同步 Cargo 版本 -> 跑测试 -> 打包 -> 打印相对路径和 SHA256
  scripts\pack-win-release.bat --skip-tests # 跳过测试只打包
  scripts\pack-win-release.bat --keep-old   # 保留旧版本安装包

打包说明：
  产物：apps\desktop\src-tauri\target\release\bundle\nsis\mdynote_<版本>_x64-setup.exe
  默认只出 NSIS（免管理员，按用户安装）；需要 MSI 时：npx tauri build --bundles msi
  NSIS + WiX 工具链已预置在 src-tauri\target\.tauri\，配合 bundle.useLocalToolsDir 离线打包，
  不再从 GitHub 下载（本机直连 GitHub 会 timeout: global）

WebView2 参数已固定为 --disable-gpu-compositing（防鼠标指针闪烁，见 docs/webview-gpu-switch.md），
写在 tauri.conf.json 的 additionalBrowserArgs 里，不再用启动脚本。

安卓打包（release，arm64，自动用本机 debug keystore 签名）：
  scripts\pack-android-release.bat
  # 产物：apps\desktop\src-tauri\target\release\bundle\android\mdynote_<版本>_arm64-release.apk

纯 Web 原型（不需要 Rust）：
  npm run dev           # 根目录
  # 打开 http://localhost:5173/ ，加 ?preview=1 可默认展开 Markdown 输出面板

测试与构建：
  npm test
  npm run build

