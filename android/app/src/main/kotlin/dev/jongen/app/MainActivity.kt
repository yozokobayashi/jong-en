package dev.jongen.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.MotionEvent
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.addCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import dev.jongen.core.GameServer
import java.io.IOException
import kotlin.concurrent.thread

class MainActivity : ComponentActivity() {
    private val app get() = application as App
    private val main = Handler(Looper.getMainLooper())
    private lateinit var frame: FrameLayout
    private var web: WebView? = null

    private var visible = false
    /** 裏にいる間に描画のプロセスが落ちた。戻ったときに作り直す（裏で音を鳴らさないため）。 */
    private var gone = false
    private var askedNotification = false
    private val askNotification = registerForActivityResult(ActivityResultContracts.RequestPermission()) {}

    /** しばらく触らなければ、画面を消してよいことにする（打ちかけで寝てしまったとき）。 */
    private val letSleep = Runnable { window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        frame = FrameLayout(this).apply { setBackgroundColor(ROOM_COLOR) }
        setContentView(frame)

        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowCompat.getInsetsController(window, frame).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            hide(WindowInsetsCompat.Type.statusBars())
        }
        ViewCompat.setOnApplyWindowInsetsListener(frame) { v, insets ->
            val i = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime(),
            )
            v.setPadding(i.left, i.top, i.right, i.bottom)
            WindowInsetsCompat.CONSUMED
        }

        onBackPressedDispatcher.addCallback(this) {
            val w = web ?: return@addCallback finish()
            w.evaluateJavascript("window.__appBack?window.__appBack():'exit'") { r ->
                // 終わらせずに裏へ回す（続きがそのまま残る）
                if (r == null || r == "null" || r == "\"exit\"") moveTaskToBack(true)
            }
        }
        app.onAwake = { keepAwake(it) }
        app.onRoomOpened = { keepAwake(app.awake); askNotificationOnce() }
        open()
    }

    private fun open() {
        thread(name = "server-start") {
            val error = try { app.server.start(); null } catch (e: IOException) { e }
            runOnUiThread {
                if (isDestroyed) return@runOnUiThread
                if (error == null) showGame() else showPortError()
            }
        }
    }

    private fun showPortError() {
        AlertDialog.Builder(this)
            .setTitle("開けませんでした")
            .setMessage(
                "ほかのアプリが同じ通信の口（${GameServer.LOCAL_PORT}）を使っています。" +
                    "そのアプリを終わらせるか、スマホを再起動してからもう一度お試しください。成績は消えていません。",
            )
            .setCancelable(false)
            .setPositiveButton("もう一度") { _, _ -> open() }
            .setNegativeButton("閉じる") { _, _ -> finish() }
            .show()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun showGame() {
        val url = app.server.localUrl
        CookieManager.getInstance().setCookie(url, "${GameServer.COOKIE}=${app.token}; Path=/; HttpOnly; SameSite=Strict")
        val w = WebView(this)
        web = w
        w.setBackgroundColor(ROOM_COLOR)
        w.overScrollMode = WebView.OVER_SCROLL_NEVER
        w.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true                    // 成績・履歴・中断した対局
            mediaPlaybackRequiresUserGesture = false
            textZoom = 100                              // 牌と文字の割り付けは画面の幅から決まっている
            allowFileAccess = false
            allowContentAccess = false
        }
        w.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (request.url.toString().startsWith("$url/")) return false
                try {
                    if (request.url.scheme in setOf("http", "https")) startActivity(Intent(Intent.ACTION_VIEW, request.url))
                } catch (_: ActivityNotFoundException) {
                    // 開くものが無い
                }
                return true
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                if (web === view) {
                    web = null
                    app.onWan(false)
                    frame.removeView(view)
                    view.destroy()
                    // CPU 対局は「前回の続きから」で戻れる
                    if (visible) showGame() else gone = true
                }
                return true
            }
        }
        frame.addView(w, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        w.loadUrl("$url/")
    }

    private fun keepAwake(on: Boolean) {
        main.removeCallbacks(letSleep)
        if (on) {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            main.postDelayed(letSleep, if (app.hosting) ROOM_SLEEP_AFTER_MS else SLEEP_AFTER_MS)
        } else letSleep.run()
    }

    /** 部屋を開いている間の通知（Android 13 以降は許可が要る）。断られても部屋は使える。 */
    private fun askNotificationOnce() {
        if (Build.VERSION.SDK_INT < 33 || askedNotification || !visible) return
        askedNotification = true
        val p = Manifest.permission.POST_NOTIFICATIONS
        if (ContextCompat.checkSelfPermission(this, p) != PackageManager.PERMISSION_GRANTED) askNotification.launch(p)
    }

    override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
        if (ev.actionMasked == MotionEvent.ACTION_DOWN && app.awake) keepAwake(true)
        return super.dispatchTouchEvent(ev)
    }

    // webView.onPause() は呼ばない。ホストが裏へ回っても、ほかの人の対局を進めるため。
    override fun onStart() {
        super.onStart()
        visible = true
        if (gone) { gone = false; showGame() }
        app.speech.muted = false
        web?.evaluateJavascript("window.__resumeAudio&&window.__resumeAudio()", null)
    }

    override fun onStop() {
        visible = false
        app.speech.muted = true
        web?.evaluateJavascript("window.__pauseAudio&&window.__pauseAudio()", null)
        super.onStop()
    }

    override fun onDestroy() {
        main.removeCallbacks(letSleep)
        app.onAwake = null
        app.onRoomOpened = null
        web?.let {
            frame.removeView(it)
            it.destroy()
            app.onWan(false)       // WAN の部屋はページが持つので、画面と一緒に終わる
        }
        web = null
        super.onDestroy()
    }

    private companion object {
        val ROOM_COLOR = Color.parseColor("#12100D")
        const val SLEEP_AFTER_MS = 10 * 60 * 1000L
        /** 部屋の進行はこの画面が持ち、消えると遅くなるので長めに待つ。 */
        const val ROOM_SLEEP_AFTER_MS = 60 * 60 * 1000L
    }
}
