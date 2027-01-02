package dev.jongen.core

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.IOException
import java.net.InetAddress
import java.security.MessageDigest
import java.util.Base64
import java.util.Timer
import kotlin.concurrent.timer

/** 部屋の状態。[listed] は部屋の一覧に載せている間（対局が始まると外れる）。 */
data class RoomState(val open: Boolean, val listed: Boolean)

/**
 * index.html が前提にしているサーバー。自分用の口（WebView だけ）と、部屋を作っている間だけの LAN 用の口を持つ。
 * 進行はホストの画面が持ち、ここは中継だけをする。約束は docs/DESIGN.md。
 */
class GameServer(
    private val html: ByteArray,
    private val appScript: String,
    /** 自分用の口を使える者の印。cookie [COOKIE] に入れて持つ。 */
    private val token: String,
    private val localPort: Int = LOCAL_PORT,
    private val lanPorts: IntRange = 8080..8089,
    private val discoveryPort: Int = DISCOVERY_PORT,
    private val lan: () -> List<LanAddress> = Lan::addresses,
    private val tailnet: () -> List<InetAddress> = Lan::tailnet,
    private val guestLimits: WsLimits =
        WsLimits(maxMessage = 8 * 1024, queue = 512, idleMs = 45_000, pingMs = 15_000, maxPerSecond = 40),
    private val beatMs: Long = 10_000,
    /** `/app/…` を受けるアプリ側。知らない道なら null。 */
    private val appRoute: (path: String, query: Map<String, String>) -> String? = { _, _ -> null },
    /** 状態が変わった順に呼ぶ（鍵を持ったまま呼ぶので、すぐ戻ること）。 */
    private val onState: (RoomState) -> Unit = {},
) {
    private enum class Stage { NEW, JOINING, MEMBER, REJECTED }
    private class Guest(val conn: WsConnection) { var stage = Stage.NEW }

    private inner class Room(val host: WsConnection, val server: HttpServer, val responder: DiscoveryResponder?) {
        val guests = LinkedHashMap<Int, Guest>()
        val rejects = HashMap<InetAddress, Int>()

        /** 参加者のページは WebSocket の ping を見られない。黙って切れたことに気づけるよう、文字でも送る。 */
        val beat: Timer = timer("room-beat", daemon = true, initialDelay = beatMs, period = beatMs) {
            synchronized(lock) { for (g in guests.values) if (g.stage == Stage.MEMBER) g.conn.send("""{"t":"hb"}""") }
        }
    }

    private val lock = Any()
    private var room: Room? = null
    private var listedName: String? = null
    private var nextId = 1
    private var lastState = RoomState(open = false, listed = false)
    private var local: HttpServer? = null

    val localUrl: String get() = "http://127.0.0.1:${local?.port ?: localPort}"
    val lanPort: Int? get() = synchronized(lock) { room?.server?.port }

    /** 自分用の口を開く。既に開いていれば何もしない。空いていなければ [IOException]。 */
    fun start() = synchronized(lock) {
        if (local != null) return@synchronized
        local = HttpServer(
            address = InetAddress.getByName("127.0.0.1"),
            port = localPort,
            maxConnections = 64,
            maxPerAddress = 64,
            accepts = { true },
            handle = ::handleLocal,
            upgrade = { r -> if (r.path == "/ws" && authorized(r)) LocalHandler() else null },
            wsLimits = WsLimits(maxMessage = 4 shl 20, queue = 100_000, idleMs = 0, pingMs = 0),
        ).start()
    }

    fun close() {
        closeRoom()
        synchronized(lock) { local?.close(); local = null }
    }

    /* ---- 自分用の口 ---- */

    private fun authorized(r: Request) = r.cookie(COOKIE) == token

    private val localHtml: ByteArray by lazy {
        val s = String(html, Charsets.UTF_8)
        val at = s.indexOf("<head>")
        check(at >= 0) { "index.html に <head> が無い" }
        (s.substring(0, at + 6) + "<script src=\"/app.js\"></script>" + s.substring(at + 6)).toByteArray()
    }

    /**
     * index.html は、ほかのスマホから届いた文字列（局の結果・名前）をそのまま HTML として出す。
     * 偽の部屋に仕込まれたスクリプトが動くと成績を消せるので、本体のスクリプト以外は動かさせない。
     */
    private val csp: String by lazy {
        val hashes = Regex("<script>(.*?)</script>", RegexOption.DOT_MATCHES_ALL)
            .findAll(String(html, Charsets.UTF_8).replace("\r\n", "\n"))
            .joinToString("") { " 'sha256-" + Base64.getEncoder().encodeToString(
                MessageDigest.getInstance("SHA-256").digest(it.groupValues[1].toByteArray())) + "'" }
        "script-src 'self'$hashes; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'"
    }

    private fun handleLocal(r: Request): Response {
        if (!authorized(r)) return Response.forbidden
        return when (r.path) {
            "/", "/index.html" -> Response.html(localHtml, csp)
            "/app.js" -> Response.script(appScript)
            "/scan" -> Response.json(roomsJson(Discovery.scan(lan(), discoveryPort)))
            "/announce/start" -> { list((r.query["name"] ?: "部屋").take(40)); Response.text("ok") }
            "/announce/stop" -> { list(null); Response.text("ok") }
            "/host/stop" -> { closeRoom(); Response.text("ok") }
            else -> if (r.path.startsWith("/app/")) {
                appRoute(r.path, r.query)?.let(Response::text) ?: Response.notFound
            } else Response.notFound
        }
    }

    /** ホストになる接続。参加者はほかのスマホの LAN 用の口へつなぐので、ここへは来ない。 */
    private inner class LocalHandler : WsHandler {
        override fun onText(c: WsConnection, text: String) {
            val m = parse(text) ?: return
            when (m.optString("t")) {
                "host" -> openRoom(c)
                "h2c" -> toGuest(c, m)
                "h2all" -> toMembers(c, m)
                "join" -> reject(c, "このスマホには部屋がありません")
            }
        }

        override fun onClose(c: WsConnection) = synchronized(lock) {
            if (room?.host === c) closeRoom()
        }
    }

    private fun openRoom(host: WsConnection) = synchronized(lock) {
        if (room?.host === host) return@synchronized
        endRoom()                                  // 画面の読み直しなどで残った前の部屋
        val addresses = lan()
        val far = tailnet()
        if (addresses.isEmpty() && far.isEmpty()) {
            listedName = null
            reject(host, "Wi-Fi（またはTailscale）につながっていないため、部屋を作れません")
            notifyState()
            return@synchronized
        }
        val server = lanPorts.firstNotNullOfOrNull { port ->
            try { lanServer(port) } catch (_: IOException) { null }
        }
        if (server == null) {
            listedName = null
            reject(host, "通信の口が空いていないため、部屋を作れません")
            notifyState()
            return@synchronized
        }
        // 一覧に載せられなくても、URL を伝えれば遊べる
        val responder = try {
            DiscoveryResponder(discoveryPort, accepts = { from -> lan().any { it.sameNet(from) } }) {
                synchronized(lock) { listedName?.let { it to server.port } }
            }.start()
        } catch (_: IOException) {
            null
        }
        room = Room(host, server, responder)
        server.start()
        host.send(
            JSONObject().put("t", "hosted")
                .put("urls", JSONArray(addresses.map { "http://${it.address.hostAddress}:${server.port}" }))
                .put("far", JSONArray(far.map { "http://${it.hostAddress}:${server.port}" }))
                .toString(),
        )
        notifyState()
    }

    fun closeRoom() = synchronized(lock) {
        listedName = null
        endRoom()
        notifyState()
    }

    private fun endRoom() {
        val r = room ?: return
        room = null
        r.beat.cancel()
        r.server.stopAccepting()
        r.responder?.close()
        for (g in r.guests.values) {
            g.conn.send("""{"t":"hostgone"}""")
            g.conn.closeAfterFlush()
        }
        r.host.closeAfterFlush()
    }

    private fun list(name: String?) = synchronized(lock) {
        // 部屋より先に届くことがある（fetch と WebSocket の順は決まっていない）ので、名前は覚えておく
        listedName = name
        notifyState()
    }

    private fun notifyState() {
        val s = RoomState(open = room != null, listed = room != null && listedName != null)
        if (s != lastState) { lastState = s; onState(s) }
    }

    private fun toGuest(host: WsConnection, m: JSONObject) = synchronized(lock) {
        val r = room?.takeIf { it.host === host } ?: return@synchronized
        val g = r.guests[m.optInt("to", -1)] ?: return@synchronized
        val data = m.optJSONObject("data") ?: return@synchronized
        g.conn.send(data.toString())
        when (data.optString("t")) {
            "joined" -> g.stage = Stage.MEMBER
            "reject" -> {
                g.stage = Stage.REJECTED
                r.rejects.merge(g.conn.remote, 1, Int::plus)
                g.conn.closeAfterFlush()
            }
        }
    }

    private fun toMembers(host: WsConnection, m: JSONObject) = synchronized(lock) {
        val r = room?.takeIf { it.host === host } ?: return@synchronized
        val text = m.optJSONObject("data")?.toString() ?: return@synchronized
        for (g in r.guests.values) if (g.stage == Stage.MEMBER) g.conn.send(text)
    }

    /* ---- LAN 用の口 ---- */

    private fun lanServer(port: Int) = HttpServer(
        address = InetAddress.getByName("0.0.0.0"),
        port = port,
        maxConnections = 32,
        maxPerAddress = 8,
        accepts = { s -> lan().any { it.address == s.localAddress } || s.localAddress in tailnet() },
        handle = ::handleLan,
        upgrade = { r -> if (r.path == "/ws") GuestHandler() else null },
        wsLimits = guestLimits,
    )

    private fun handleLan(r: Request): Response = when (r.path) {
        "/", "/index.html" -> Response.html(html, csp)
        // ブラウザで開いた人の「部屋に参加」の一覧には、この部屋だけを出す
        "/scan" -> synchronized(lock) {
            val name = listedName
            val port = room?.server?.port
            Response.json(
                roomsJson(if (name == null || port == null) emptyList()
                else listOf(FoundRoom(name, "http://${r.local.hostAddress}:$port"))),
            )
        }
        else -> Response.notFound
    }

    private inner class GuestHandler : WsHandler {
        private var id = -1

        override fun onOpen(c: WsConnection): Unit = synchronized(lock) {
            val r = room
            when {
                r == null -> reject(c, "部屋は閉じられました")
                (r.rejects[c.remote] ?: 0) >= MAX_REJECTS -> reject(c, "入室に何度も失敗したため、この部屋には入れません")
                else -> { id = nextId++; r.guests[id] = Guest(c) }
            }
        }

        override fun onText(c: WsConnection, text: String): Unit = synchronized(lock) {
            val r = room ?: return@synchronized
            val g = r.guests[id] ?: return@synchronized
            val m = parse(text) ?: return@synchronized
            when (m.optString("t")) {
                "host" -> { reject(c, "部屋を作れるのはアプリだけです"); return@synchronized }
                "join" -> if (g.stage == Stage.NEW) g.stage = Stage.JOINING else return@synchronized
                else -> if (g.stage != Stage.MEMBER) return@synchronized
            }
            r.host.send(c2h(id, m))
        }

        override fun onClose(c: WsConnection): Unit = synchronized(lock) {
            val r = room ?: return@synchronized
            val g = r.guests.remove(id) ?: return@synchronized
            if (g.stage == Stage.MEMBER || g.stage == Stage.JOINING) r.host.send(c2h(id, JSONObject().put("t", "bye")))
        }
    }

    companion object {
        const val COOKIE = "jongen"
        /** 変えると WebView のオリジンが変わり、成績・履歴・中断した対局がすべて見えなくなる。 */
        const val LOCAL_PORT = 18480
        const val DISCOVERY_PORT = 18481
        private const val MAX_REJECTS = 10

        private const val MAX_DEPTH = 32

        private fun parse(text: String): JSONObject? =
            if (tooDeep(text)) null else try { JSONObject(text) } catch (_: JSONException) { null }

        /** Android の org.json は入れ子を再帰で読み、深さの上限が無い。読む前に数えないとスタックがあふれる。 */
        internal fun tooDeep(text: String): Boolean {
            var depth = 0
            var quoted = false
            var i = 0
            while (i < text.length) {
                when (text[i]) {
                    '\\' -> if (quoted) i++
                    '"' -> quoted = !quoted
                    '{', '[' -> if (!quoted && ++depth > MAX_DEPTH) return true
                    '}', ']' -> if (!quoted) depth--
                }
                i++
            }
            return false
        }

        private fun c2h(from: Int, data: JSONObject): String =
            JSONObject().put("t", "c2h").put("from", from).put("data", data).toString()

        private fun reject(c: WsConnection, reason: String) {
            c.send(JSONObject().put("t", "reject").put("reason", reason).toString())
            c.closeAfterFlush()
        }

        private fun roomsJson(rooms: List<FoundRoom>): String =
            JSONArray(rooms.map { JSONObject().put("name", it.name).put("url", it.url) }).toString()
    }
}
