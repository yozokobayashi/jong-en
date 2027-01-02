package dev.jongen.app

import android.app.Application
import android.net.wifi.WifiManager
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import dev.jongen.core.GameServer
import dev.jongen.core.RoomState
import java.util.UUID

/** サーバー・読み上げ・部屋の状態は、画面より長生きするのでプロセスに 1 つ。 */
class App : Application() {
    private val main = Handler(Looper.getMainLooper())
    val token: String = UUID.randomUUID().toString()

    lateinit var server: GameServer
        private set
    lateinit var speech: Speech
        private set

    /** 画面を消さない指示の受け手（開いている画面）。main スレッドで触る。 */
    var onAwake: ((Boolean) -> Unit)? = null
    /** 部屋ができた。 */
    var onRoomOpened: (() -> Unit)? = null
    var awake = false
        private set
    var room = RoomState(open = false, listed = false)
        private set

    /** WAN の部屋（ページが中継へ直接つなぐので、サーバーは知らない）。 */
    private var wan = false
    /** LAN か WAN の部屋を開いている。 */
    val hosting get() = room.open || wan

    private lateinit var multicast: WifiManager.MulticastLock
    private lateinit var cpu: PowerManager.WakeLock

    override fun onCreate() {
        super.onCreate()
        multicast = getSystemService(WifiManager::class.java).createMulticastLock("jongen:room")
            .apply { setReferenceCounted(false) }
        cpu = getSystemService(PowerManager::class.java)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "jongen:room").apply { setReferenceCounted(false) }
        speech = Speech(this)
        server = GameServer(
            html = assets.open("index.html").use { it.readBytes() },
            appScript = assets.open("app.js").use { it.readBytes().toString(Charsets.UTF_8) },
            token = token,
            appRoute = ::route,
            onState = { s -> main.post { onRoom(s) } },
        )
    }

    private fun route(path: String, q: Map<String, String>): String? = when (path) {
        "/app/tts" -> speech.status()
        "/app/say" -> {
            speech.say(
                q["t"].orEmpty(),
                q["p"]?.toFloatOrNull() ?: 1f,
                q["r"]?.toFloatOrNull() ?: 1f,
                q["v"]?.toFloatOrNull() ?: 1f,
            )
            ""
        }
        "/app/awake" -> {
            val on = q["on"] == "1"
            main.post { awake = on; onAwake?.invoke(on) }
            ""
        }
        "/app/wan" -> {
            val on = q["on"] == "1"
            main.post { onWan(on) }
            ""
        }
        else -> null
    }

    /** ページが消えた・読み直したときは、ページ自身が知らせられないのでここで下ろす。main スレッドで呼ぶ。 */
    fun onWan(on: Boolean) {
        val was = hosting
        wan = on
        onHosting(was)
    }

    private fun onRoom(s: RoomState) {
        val was = hosting
        room = s
        try {
            if (s.listed) multicast.acquire() else if (multicast.isHeld) multicast.release()
        } catch (e: RuntimeException) {
            Log.w("jongen", "multicast lock", e)
        }
        onHosting(was)
    }

    private fun onHosting(was: Boolean) {
        if (hosting == was) return
        if (hosting) {
            cpu.acquire(ROOM_MAX_MS)
            RoomService.start(this)
            onRoomOpened?.invoke()
        } else {
            if (cpu.isHeld) cpu.release()
            RoomService.finish()
        }
    }

    private companion object {
        /** 閉じ忘れた部屋が一晩中スマホを起こし続けないための上限。 */
        const val ROOM_MAX_MS = 6 * 60 * 60 * 1000L
    }
}
