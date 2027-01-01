package dev.jongen.core

import org.json.JSONException
import org.json.JSONObject
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.SocketTimeoutException
import kotlin.concurrent.thread

data class FoundRoom(val name: String, val url: String)

/** 部屋探しの合言葉。問いは同報、返事は 1 対 1。 */
private const val QUERY = "JONGEN1?"
private const val REPLY = "JONGEN1!"

/** 部屋を出している側。[current] が null の間と、[accepts] でない相手（VPN の側など）には黙っている。 */
class DiscoveryResponder(port: Int, private val accepts: (InetAddress) -> Boolean, private val current: () -> Pair<String, Int>?) {
    private val socket = DatagramSocket(null).apply {
        reuseAddress = true
        try {
            bind(InetSocketAddress(port))
        } catch (e: IOException) {
            close()
            throw e
        }
    }

    fun start(): DiscoveryResponder {
        thread(name = "discovery", isDaemon = true) {
            val buf = ByteArray(64)
            while (!socket.isClosed) {
                try {
                    val p = DatagramPacket(buf, buf.size)
                    socket.receive(p)
                    if (String(p.data, 0, p.length, Charsets.UTF_8) != QUERY) continue
                    if (!accepts(p.address)) continue
                    val (name, roomPort) = current() ?: continue
                    val body = (REPLY + JSONObject().put("name", name).put("port", roomPort)).toByteArray()
                    socket.send(DatagramPacket(body, body.size, p.socketAddress))
                } catch (_: IOException) {
                    if (!socket.isClosed) Thread.sleep(100)
                }
            }
        }
        return this
    }

    fun close() = socket.close()
}

object Discovery {
    /** 同じ網の部屋を [timeoutMs] のあいだ探す。自分の部屋は載せない。 */
    fun scan(lan: List<LanAddress>, port: Int, timeoutMs: Int = 1200, own: Set<InetAddress> = lan.map { it.address }.toSet()): List<FoundRoom> {
        val targets = lan.mapNotNull { it.broadcast }.distinct()
        if (targets.isEmpty()) return emptyList()
        val found = LinkedHashMap<String, FoundRoom>()
        try {
            DatagramSocket().use { s ->
                s.broadcast = true
                val end = System.nanoTime() + timeoutMs * 1_000_000L
                var nextAsk = System.nanoTime()
                val buf = ByteArray(1024)
                while (true) {
                    val now = System.nanoTime()
                    if (now >= end) break
                    if (now >= nextAsk) {          // UDP は落ちることがあるので、締め切りまで 3 回ほど問い直す
                        nextAsk = now + 400_000_000L
                        val q = QUERY.toByteArray()
                        for (t in targets) try {
                            s.send(DatagramPacket(q, q.size, t, port))
                        } catch (_: IOException) {}
                    }
                    s.soTimeout = ((minOf(end, nextAsk) - now) / 1_000_000L).toInt().coerceAtLeast(1)
                    val p = DatagramPacket(buf, buf.size)
                    try {
                        s.receive(p)
                    } catch (_: SocketTimeoutException) {
                        continue
                    }
                    if (p.address in own) continue
                    parse(p)?.let { found[it.url] = it }
                }
            }
        } catch (_: IOException) {
            // 網が無い。見つかった分だけ返す。
        }
        return found.values.toList()
    }

    private fun parse(p: DatagramPacket): FoundRoom? {
        val from = p.address as? Inet4Address ?: return null
        val text = String(p.data, 0, p.length, Charsets.UTF_8)
        if (!text.startsWith(REPLY)) return null
        return try {
            val o = JSONObject(text.substring(REPLY.length))
            val port = o.getInt("port")
            if (port !in 1..65535) return null
            FoundRoom(o.optString("name", "部屋").take(40), "http://${from.hostAddress}:$port")
        } catch (_: JSONException) {
            null
        }
    }
}
