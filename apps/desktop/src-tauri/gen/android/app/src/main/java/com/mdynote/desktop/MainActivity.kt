package com.mdynote.desktop

import android.app.Activity
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.os.Build
import android.provider.MediaStore
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

/**
 * Tauri 生成的模板只调了 enableEdgeToEdge()，没有做 inset 补偿。
 *
 * 从 targetSdk 35（Android 15）起，系统强制 edge-to-edge：WebView 会画到状态栏和
 * 导航栏下面，而且 windowSoftInputMode=adjustResize 不再缩小窗口，软键盘弹出时
 * 内容会被直接盖住（visualViewport 也拿不到键盘高度）。
 *
 * 这里补一段：把系统栏 / 刘海 / 输入法（IME）的 inset 变成 content 容器的 padding。
 * padding 会真正缩小 WebView 的可用区域，页面因此能感知到剩余高度，
 * 光标不会被键盘挡住，标题也不会被状态栏压住。
 */
class MainActivity : TauriActivity() {
  /**
   * 返回键不交给 Wry 的 mWebView.goBack()：在 R17（Android 10 / WebView 77）上，
   * 原生 goBack() 会触发 RenderThread 的 `eglCreateSyncKHR failed` → SIGABRT，
   * 整个进程直接崩掉（抽屉开着按返回也一样，2026-12-16 实测；JS 的 history.back() 不崩）。
   *
   * 所以 Wry 的返回键接管保持关闭（TauriActivity 的 false），在 onWebViewCreate 里
   * 注册自己的 OnBackPressedCallback，问前端 window.__mdynoteHandleBack()：
   *   true  = 前端消费了（关了弹窗/抽屉）→ 什么都不做；
   *   false = 没得关 → 走系统默认（退出 App）。
   */
  override val handleBackNavigation: Boolean = false

  /**
   * 调试版常亮：真机调试时最烦的就是屏幕自己灭了、锁屏把安装和自动化脚本全挡住。
   * 只在 debuggable 的包里加 FLAG_KEEP_SCREEN_ON，正式包不加（用户自己的省电策略
   * 不该被应用改掉）。
   */
  /**
   * 插入图片用的系统图库选择器。
   *
   * tauri-plugin-android-fs 的 pick_file 走的是 SAF（ACTION_OPEN_DOCUMENT），
   * 打开的是文件管理器；照片选择器（PickVisualMedia）在 Android 10 上又会退回 SAF。
   * 这里直接发 ACTION_PICK + MediaStore 图片集，打开的是手机自带的「图库」。
   *
   * WebView 和 JS 的通道：`window.mdynoteAndroid.openGallery(id)` 发起，
   * 结果通过 `window.__mdynoteGalleryResult(id, uri|null)` 回调（前端 core/images.ts）。
   */
  private var galleryWebView: WebView? = null
  private var galleryBusy = false

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    // 返回键：先问前端能不能消费（弹窗 / 抽屉），消费不了再按系统默认退出。
    onBackPressedDispatcher.addCallback(
      this,
      object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() {
          webView.evaluateJavascript(
            "(window.__mdynoteHandleBack && window.__mdynoteHandleBack()) === true",
          ) { result ->
            if (result != "true") {
              isEnabled = false
              this@MainActivity.onBackPressed()
              isEnabled = true
            }
          }
        }
      },
    )
    galleryWebView = webView
    webView.addJavascriptInterface(
      object {
        @JavascriptInterface
        fun openGallery(id: String) {
          runOnUiThread { openGalleryPicker(id) }
        }
      },
      "mdynoteAndroid",
    )
  }

  private fun openGalleryPicker(id: String) {
    if (galleryBusy) return
    val candidates = ArrayList<Intent>()
    // Android 13+ 优先用系统照片选择器（各厂商一致，不需要读存储权限）
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      candidates.add(
        Intent(MediaStore.ACTION_PICK_IMAGES).apply {
          type = "image/*"
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
      )
    }
    // 经典图库：ACTION_PICK + MediaStore（vivo / 联想 等自带图库都认这个）
    candidates.add(
      Intent(Intent.ACTION_PICK).apply {
        setDataAndType(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, "image/*")
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
    )
    // 最后的兜底：系统选择器（可能弹「图库 / 文件管理」让用户选）
    candidates.add(
      Intent(Intent.ACTION_GET_CONTENT).apply {
        type = "image/*"
        addCategory(Intent.CATEGORY_OPENABLE)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
    )
    launchGallery(id, candidates, 0)
  }

  /**
   * 逐个试候选 intent。**不要用 resolveActivity 预判**：Android 11+ 的包可见性会让它
   * 返回 null（没声明 <queries> 时），明明能打开图库却被误判成没有，白退回文件管理器。
   * 直接 launch，捕 ActivityNotFoundException 再试下一个。
   */
  private fun launchGallery(id: String, candidates: List<Intent>, index: Int) {
    if (index >= candidates.size) {
      deliverGalleryResult(id, null)
      return
    }
    try {
      galleryBusy = true
      launchActivityForResult(candidates[index]) { result ->
        galleryBusy = false
        val uri =
          if (result != null && result.resultCode == Activity.RESULT_OK) {
            result.data?.data?.toString()
          } else {
            null
          }
        deliverGalleryResult(id, uri)
      }
    } catch (error: Exception) {
      galleryBusy = false
      launchGallery(id, candidates, index + 1)
    }
  }

  private fun deliverGalleryResult(id: String, uri: String?) {
    val target = galleryWebView ?: return
    val payload =
      if (uri == null) "null" else "'" + uri.replace("\\", "\\\\").replace("'", "\\'") + "'"
    val script =
      "window.__mdynoteGalleryResult && window.__mdynoteGalleryResult('" + id + "', " + payload + ")"
    target.post { target.evaluateJavascript(script, null) }
  }

  private fun keepScreenOnForDebugBuild() {
    val isDebuggable = (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
    if (isDebuggable) {
      window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    // Android 11+ 才用「强制 edge-to-edge + 自己补 inset」这套。
    // Android 10 及以下的 WindowInsetsCompat 拿不到 IME inset，硬补 padding 的结果是
    // WebView 视口不跟着键盘缩，底部工具栏会被输入法整个盖住（R17 上实测）。
    // 老系统交给它自己的 adjustResize 处理，窗口会真的缩小。
    val manualInsets = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
    if (manualInsets) {
      enableEdgeToEdge()
    } else {
      window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
      // 老系统不强制 edge-to-edge，状态栏默认用主题色（OPPO 上是一片紫）。
      // 换成应用自己的纸色，并把图标改成深色。
      window.statusBarColor = 0xFFFBF3E6.toInt()
      @Suppress("DEPRECATION")
      window.decorView.systemUiVisibility =
        window.decorView.systemUiVisibility or View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or
          View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
    }
    super.onCreate(savedInstanceState)
    keepScreenOnForDebugBuild()
    if (!manualInsets) return

    val content = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
      )
      val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
      view.setPadding(
        bars.left,
        bars.top,
        bars.right,
        maxOf(bars.bottom, ime.bottom),
      )
      insets
    }
  }
}
