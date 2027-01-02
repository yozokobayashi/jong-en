package dev.jongen.core

import org.json.JSONObject
import org.junit.After
import org.junit.Before
import java.io.IOException
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URI
import java.net.http.HttpClient
import java.net.http.WebSocket
import java.util.concurrent.CompletionStage
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class GameServerTest {
    private val loop = InetAddress.getByName("127.0.0.1")
    private val states = CopyOnWriteArrayList<RoomState>()
    private var lan = listOf(LanAddress(loop, loop))
    private var far = emptyList<InetAddress>()
    private val udp = java.net.DatagramSocket(0).use { it.localPort }
    private lateinit var server: GameServer
    private val http = HttpClient.newHttpClient()

    @Before fun up() = start()

    private fun start(limits: WsLimits = WsLimits(8 * 1024, 512, 45_000, 15_000, 40), beatMs: Long = 60_000) {
        server = GameServer(
            guestLimits = limits, beatMs = beatMs,
            html = "<!DOCTYPE html><html><head><title>雀縁</title></head></html>".toByteArray(),
            appScript = "/*app*/", token = "tok", localPort = 0, lanPorts = 0..0, discoveryPort = udp,
            lan = { lan }, tailnet = { far }, appRoute = { p, q -> if (p == "/app/say") "said " + q["t"] else null },
            onState = { states += it },
        )
        server.start()
    }

    @After fun down() = server.close()

    /** ブラウザの WebSocket の代わり（JDK のもの。サーバーとは別の実装）。 */
    private inner class Ws(url: String, cookie: String? = null) : WebSocket.Listener {
        val got = LinkedBlockingQueue<String>()
        private val sb = StringBuilder()
        private val ws: WebSocket = http.newWebSocketBuilder()
            .apply { if (cookie != null) header("Cookie", "x=1; jongen=$cookie") }
            .buildAsync(URI(url), this).join()

        override fun onText(w: WebSocket, data: CharSequence, last: Boolean): CompletionStage<*>? {
            sb.append(data)
            if (last) { got += sb.toString(); sb.clear() }
            w.request(1)
            return null
        }
        override fun onClose(w: WebSocket, code: Int, reason: String): CompletionStage<*>? { got += CLOSED; return null }
        override fun onError(w: WebSocket, error: Throwable) { got += CLOSED }

        fun send(s: String) { ws.sendText(s, true).join() }
        fun sendInTwo(s: String) { ws.sendText(s.take(5), false).join(); ws.sendText(s.drop(5), true).join() }
        fun next(): String = assertNotNull(got.poll(5, TimeUnit.SECONDS), "何も届かない")
        fun json() = JSONObject(next())
        fun silent() = assertNull(got.poll(300, TimeUnit.MILLISECONDS))
        fun close() { ws.sendClose(1000, "").join() }
    }

    private fun get(url: String, cookie: String? = "tok"): Pair<Int, String> {
        val c = URI(url).toURL().openConnection() as HttpURLConnection
        if (cookie != null) c.setRequestProperty("Cookie", "jongen=$cookie")
        val code = c.responseCode
        return code to (if (code == 200) c.inputStream else c.errorStream).use { it?.readBytes()?.toString(Charsets.UTF_8).orEmpty() }
    }

    private fun host(): Ws {
        val h = Ws(server.localUrl.replace("http", "ws") + "/ws", "tok")
        h.send("""{"t":"host"}""")
        val m = h.json()
        assertEquals("hosted", m.getString("t"))
        assertEquals("http://127.0.0.1:${server.lanPort}", m.getJSONArray("urls").getString(0))
        return h
    }
    private fun guest() = Ws("ws://127.0.0.1:${server.lanPort}/ws")

    private fun join(h: Ws, g: Ws, name: String): Int {
        g.send("""{"t":"join","name":"$name","pin":"1"}""")
        val m = h.json()
        assertEquals("c2h", m.getString("t"))
        assertEquals(name, m.getJSONObject("data").getString("name"))
        val id = m.getInt("from")
        h.send("""{"t":"h2c","to":$id,"data":{"t":"joined","seat":1}}""")
        assertEquals("joined", g.json().getString("t"))
        return id
    }

    @Test fun `自分用の口は印を持つ者だけ`() {
        val u = server.localUrl
        assertEquals(403, get("$u/", null).first)
        assertEquals(403, get("$u/host/stop", "bad").first)
        assertTrue(get("$u/").second.contains("""<head><script src="/app.js"></script><title>雀縁"""))
        assertEquals("/*app*/", get("$u/app.js").second)
        assertEquals("said ロン", get("$u/app/say?t=%E3%83%AD%E3%83%B3").second)
        assertEquals(404, get("$u/app/none").first)
        assertFailsWith<Exception> { Ws(u.replace("http", "ws") + "/ws") }
    }

    @Test fun `中継と入室`() {
        val h = host()
        val a = guest(); val id = join(h, a, "太郎")
        val b = guest()                                   // まだ入室していない人
        h.send("""{"t":"h2all","data":{"t":"lobby","players":["親","太郎"]}}""")
        assertEquals("太郎", a.json().getJSONArray("players").getString(1))
        b.silent()
        b.send("""{"t":"act","token":1}""")               // 入室前の操作は渡さない
        h.silent()
        a.sendInTwo("""{"t":"act","token":3,"action":null}""")
        val act = h.json()
        assertEquals(id, act.getInt("from"))
        assertTrue(act.getJSONObject("data").isNull("action"))
        a.close()
        val bye = h.json()
        assertEquals(id, bye.getInt("from"))
        assertEquals("bye", bye.getJSONObject("data").getString("t"))
    }

    @Test fun `大きな中身も崩れない`() {
        val h = host(); val a = guest(); val id = join(h, a, "太郎")
        for (n in listOf(125, 126, 65535, 65536, 300_000)) {
            h.send(JSONObject().put("t", "h2c").put("to", id).put("data", JSONObject().put("html", "あ".repeat(n / 3))).toString())
            assertEquals(n / 3, a.json().getString("html").length)
        }
    }

    @Test fun `断られた人は切れ、続けて失敗すると入れなくなる`() {
        val h = host()
        repeat(10) {
            val g = guest()
            g.send("""{"t":"join","name":"x","pin":"$it"}""")
            h.send("""{"t":"h2c","to":${h.json().getInt("from")},"data":{"t":"reject","reason":"入室PINが違います"}}""")
            assertEquals("入室PINが違います", g.json().getString("reason"))
            assertEquals(CLOSED, g.next())
            h.silent()                                    // 席に着いていない人の bye は要らない
        }
        assertTrue(guest().json().getString("reason").contains("何度も失敗"))
    }

    @Test fun `参加者だけに生存の知らせが届く`() {
        server.close(); start(beatMs = 100)
        val h = host(); val a = guest(); val waiting = guest(); join(h, a, "太郎")
        repeat(2) { assertEquals("hb", a.json().getString("t")) }
        waiting.silent(); h.silent()
    }

    @Test fun `ブラウザの参加者は部屋を作れない`() {
        host()
        val g = guest()
        g.send("""{"t":"host"}""")
        assertEquals("reject", g.json().getString("t"))
        assertEquals(CLOSED, g.next())
        assertEquals(404, get("http://127.0.0.1:${server.lanPort}/host/stop").first)
        assertFalse(get("http://127.0.0.1:${server.lanPort}/").second.contains("app.js"))
    }

    @Test fun `部屋を閉じると参加者へ知らせ、LANの口も閉じる`() {
        val h = host(); val a = guest(); join(h, a, "太郎")
        val port = server.lanPort!!
        get(server.localUrl + "/host/stop")
        assertEquals("hostgone", a.json().getString("t"))
        assertEquals(CLOSED, a.next())
        assertFailsWith<IOException> { Socket(loop, port).close() }
        assertEquals(RoomState(open = false, listed = false), states.last())
        host()                                            // もう一度作れる
    }

    @Test fun `ホストの接続が切れても閉じる`() {
        val h = host(); val a = guest(); join(h, a, "太郎")
        h.close()
        assertEquals("hostgone", a.json().getString("t"))
    }

    @Test fun `一覧に載るのは公開している間だけ`() {
        get(server.localUrl + "/announce/start?name=" + java.net.URLEncoder.encode("母の部屋", "UTF-8"))
        assertTrue(states.isEmpty())                      // 部屋ができる前に届いても、まだ載らない
        val h = host()
        val url = "http://127.0.0.1:${server.lanPort}"
        assertEquals(listOf(RoomState(true, true)), states.toList())
        assertEquals(listOf(FoundRoom("母の部屋", url)), Discovery.scan(lan, udp, 600, own = emptySet()))
        assertEquals(emptyList(), Discovery.scan(lan, udp, 600))      // 自分の部屋は載せない
        assertEquals("""[{"name":"母の部屋","url":"$url"}]""", get("$url/scan").second.let { s ->
            JSONObject("{\"a\":$s}").getJSONArray("a").getJSONObject(0).let { """[{"name":"${it.getString("name")}","url":"${it.getString("url")}"}]""" }
        })
        get(server.localUrl + "/announce/stop")
        assertEquals(emptyList(), Discovery.scan(lan, udp, 600, own = emptySet()))
        assertEquals("[]", get("$url/scan").second)
        h.silent()
    }

    @Test fun `網が無ければ理由を返す`() {
        lan = emptyList()
        val h = Ws(server.localUrl.replace("http", "ws") + "/ws", "tok")
        h.send("""{"t":"host"}""")
        assertTrue(h.json().getString("reason").contains("Wi-Fi"))
        assertNull(server.lanPort)
    }

    @Test fun `Wi-Fiが無くてもTailscaleがあれば部屋を作れて入れる`() {
        lan = emptyList()
        far = listOf(loop)
        val h = Ws(server.localUrl.replace("http", "ws") + "/ws", "tok")
        h.send("""{"t":"host"}""")
        val m = h.json()
        assertEquals("hosted", m.getString("t"))
        assertEquals(0, m.getJSONArray("urls").length())
        val url = m.getJSONArray("far").getString(0)
        assertEquals("http://127.0.0.1:${server.lanPort}", url)
        assertEquals(200, get("$url/").first)
        far = emptyList()
        assertFailsWith<IOException> { get("$url/") }
    }

    @Test fun `Tailscaleのアドレスだけを見分ける`() {
        fun t(n: String, a: String) = Lan.isTailnet(n, InetAddress.getByName(a))
        assertTrue(t("tun0", "100.64.0.1") && t("tun1", "100.127.255.254"))
        assertFalse(t("rmnet_data0", "100.70.1.2") || t("tun0", "10.8.0.2") || t("tun0", "100.128.0.1") || t("tun0", "100.63.0.1"))
        assertFalse(t("tun0", "fd7a:115c:a1e0::1"))
    }

    @Test fun `LANでない側からの接続は切る`() {
        host()
        val port = server.lanPort
        lan = listOf(LanAddress(InetAddress.getByName("192.168.77.1"), null))
        assertFailsWith<IOException> { get("http://127.0.0.1:$port/") }
    }

    @Test fun `口がふさがっていれば例外になり、空けば開ける`() {
        ServerSocket(0, 1, loop).use { busy ->
            val s = GameServer(ByteArray(0), "", "t", localPort = busy.localPort)
            assertFailsWith<IOException> { s.start() }
            busy.close()
            s.start(); s.start(); s.close()
        }
    }

    @Test fun `壊れた要求で落ちない`() {
        val port = URI(server.localUrl).port
        for (junk in listOf("\r\n\r\n", "GET\r\n\r\n", "POST / HTTP/1.1\r\n\r\n", "GET / HTTP/1.1\r\n" + "a".repeat(40_000))) {
            Socket(loop, port).use { s ->
                try { s.getOutputStream().write(junk.toByteArray()); s.shutdownOutput(); s.getInputStream().readBytes() } catch (_: IOException) {}
            }
        }
        assertEquals(200, get(server.localUrl + "/").first)
    }

    @Test fun `受け取るだけの参加者を切らない`() {
        server.close()
        start(WsLimits(8 * 1024, 512, idleMs = 900, pingMs = 250))
        val h = host(); val a = guest(); val id = join(h, a, "太郎")
        repeat(25) {                                      // 2.5 秒、絶えず届き続け、自分からは何も送らない
            h.send("""{"t":"h2c","to":$id,"data":{"t":"state","n":$it}}""")
            assertEquals(it, a.json().getInt("n"))
            Thread.sleep(100)
        }
        h.silent()
    }

    @Test fun `深い入れ子は読む前に捨てる`() {
        val h = host()
        val g = guest()
        g.send("""{"t":"join","a":""" + "[".repeat(8000))
        h.silent()
        join(h, g, "太郎")
        assertTrue(GameServer.tooDeep("[".repeat(33)))
        assertFalse(GameServer.tooDeep("[]".repeat(100)))
        assertFalse(GameServer.tooDeep("\"" + "[".repeat(100) + "\\\"[" + "\""))
    }

    @Test fun `送りすぎる参加者は切る`() {
        val h = host(); val a = guest(); join(h, a, "太郎")
        try { repeat(60) { a.send("""{"t":"act","token":$it}""") } } catch (_: Exception) {}
        assertEquals(CLOSED, a.next())
        var last = h.json()
        while (last.getJSONObject("data").getString("t") != "bye") last = h.json()
    }

    @Test fun `1 台で口を使い切れない`() {
        host()
        val all = (1..8).map { guest() }
        assertFailsWith<Exception> { guest() }
        all[0].close()
        assertEquals(8, all.size)
    }

    @Test fun `作り直しに失敗したら閉じた知らせが出る`() {
        host()
        lan = emptyList()
        val h = Ws(server.localUrl.replace("http", "ws") + "/ws", "tok")
        h.send("""{"t":"host"}""")
        assertEquals("reject", h.json().getString("t"))
        assertFalse(states.last().open)
    }

    @Test fun `同じ網かどうか`() {
        val a = LanAddress(InetAddress.getByName("192.168.4.10"), null, 22)
        assertTrue(a.sameNet(InetAddress.getByName("192.168.7.200")))
        assertFalse(a.sameNet(InetAddress.getByName("192.168.8.1")))
        assertFalse(a.sameNet(InetAddress.getByName("::1")))
    }

    @Test fun `携帯回線とVPNは除く`() {
        for (n in listOf("rmnet_data0", "ccmni1", "tun0", "wg0", "v4-rmnet_data0")) assertFalse(Lan.isLanInterface(n), n)
        for (n in listOf("wlan0", "ap0", "swlan0", "eth0", "rndis0")) assertTrue(Lan.isLanInterface(n), n)
    }

    private companion object { const val CLOSED = "<closed>" }
}
