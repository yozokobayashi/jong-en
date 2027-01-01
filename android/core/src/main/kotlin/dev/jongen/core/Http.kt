package dev.jongen.core

import java.io.BufferedInputStream
import java.io.IOException
import java.io.InputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.security.MessageDigest
import java.util.Base64
import java.util.concurrent.ConcurrentHashMap
import kotlin.concurrent.thread

class Request(
    val path: String,
    val query: Map<String, String>,
    /** 名前は小文字。 */
    val headers: Map<String, String>,
    val local: InetAddress,
    val remote: InetAddress,
) {
    fun cookie(name: String): String? = headers["cookie"]?.split(';')
        ?.map { it.trim() }
        ?.firstOrNull { it.startsWith("$name=") }
        ?.substring(name.length + 1)

    val isWebSocket: Boolean
        get() = headers["upgrade"].equals("websocket", ignoreCase = true) && headers["sec-websocket-key"] != null
}

class Response(val status: Int, val type: String, val body: ByteArray, val csp: String? = null) {
    companion object {
        fun text(s: String) = Response(200, "text/plain; charset=utf-8", s.toByteArray())
        fun json(s: String) = Response(200, "application/json; charset=utf-8", s.toByteArray())
        fun html(b: ByteArray, csp: String) = Response(200, "text/html; charset=utf-8", b, csp)
        fun script(s: String) = Response(200, "text/javascript; charset=utf-8", s.toByteArray())
        val notFound = Response(404, "text/plain; charset=utf-8", "not found".toByteArray())
        val forbidden = Response(403, "text/plain; charset=utf-8", "forbidden".toByteArray())
    }
}

/**
 * 小さな HTTP／WebSocket サーバー。GET だけを受け、1 つの接続で 1 つの返事をして閉じる。
 * 接続ごとにスレッドを 1 本使う（相手は家族数人なのでこれで足りる）。
 */
class HttpServer(
    address: InetAddress?,
    port: Int,
    private val maxConnections: Int,
    /** 同じ送り元からの上限。1 台に口を使い切らせない。 */
    private val maxPerAddress: Int,
    private val accepts: (Socket) -> Boolean,
    private val handle: (Request) -> Response,
    /** WebSocket を受けるなら、その受け手を作って返す。null なら断る。 */
    private val upgrade: (Request) -> WsHandler?,
    private val wsLimits: WsLimits,
) {
    private val server = ServerSocket().apply {
        reuseAddress = true
        try {
            bind(InetSocketAddress(address, port), 32)
        } catch (e: IOException) {
            close()
            throw e
        }
    }
    private val open = ConcurrentHashMap.newKeySet<Socket>()

    val port: Int get() = server.localPort

    fun start(): HttpServer {
        thread(name = "http-accept-$port", isDaemon = true) {
            while (!server.isClosed) {
                val s = try {
                    server.accept()
                } catch (_: IOException) {
                    if (server.isClosed) break
                    Thread.sleep(100)   // 口が一時的に足りないときに空回りしない
                    continue
                }
                val same = open.count { it.inetAddress == s.inetAddress }
                if (open.size >= maxConnections || same >= maxPerAddress || !accepts(s)) {
                    s.closeQuietly()
                    continue
                }
                open.add(s)
                thread(name = "http-conn", isDaemon = true) {
                    try {
                        serve(s)
                    } catch (_: Exception) {
                        // 相手が切った・壊れた要求。その接続だけの問題。
                    } catch (_: StackOverflowError) {
                        // 同上。外へ漏らすと Android はアプリごと終わらせる。
                    } finally {
                        s.closeQuietly()
                        open.remove(s)
                    }
                }
            }
        }
        return this
    }

    /** 新しい接続を受けるのをやめる。今ある WebSocket は残る。 */
    fun stopAccepting() {
        try { server.close() } catch (_: IOException) {}
    }

    fun close() {
        stopAccepting()
        open.forEach { it.closeQuietly() }
    }

    private fun serve(s: Socket) {
        s.tcpNoDelay = true
        s.soTimeout = 10_000
        val input = BufferedInputStream(s.getInputStream())
        val req = readRequest(input, s) ?: return
        if (req.isWebSocket) {
            val handler = upgrade(req)
            if (handler != null) {
                val key = req.headers.getValue("sec-websocket-key")
                s.getOutputStream().write(
                    ("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
                        "Sec-WebSocket-Accept: ${wsAccept(key)}\r\n\r\n").toByteArray(),
                )
                WsConnection(s, input, req.remote, wsLimits, handler).run()
                return
            }
            respond(s, Response.forbidden)
            return
        }
        respond(s, handle(req))
    }

    private fun respond(s: Socket, r: Response) {
        val out = s.getOutputStream()
        out.write(
            ("HTTP/1.1 ${r.status} ${if (r.status == 200) "OK" else "Error"}\r\n" +
                "Content-Type: ${r.type}\r\nContent-Length: ${r.body.size}\r\n" +
                (r.csp?.let { "Content-Security-Policy: $it\r\n" } ?: "") +
                "Cache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n").toByteArray(),
        )
        out.write(r.body)
        out.flush()
        s.shutdownOutput()
    }

    private fun readRequest(input: InputStream, s: Socket): Request? {
        val budget = intArrayOf(MAX_HEADER)
        val first = readLine(input, budget)?.split(' ') ?: return null
        if (first.size != 3) return null
        val headers = HashMap<String, String>()
        while (true) {
            val line = readLine(input, budget) ?: return null
            if (line.isEmpty()) break
            val i = line.indexOf(':')
            if (i > 0) headers[line.substring(0, i).trim().lowercase()] = line.substring(i + 1).trim()
        }
        if (first[0] != "GET") {
            respond(s, Response(405, "text/plain", ByteArray(0)))
            return null
        }
        val target = first[1]
        val q = target.indexOf('?')
        return Request(
            path = if (q < 0) target else target.substring(0, q),
            query = if (q < 0) emptyMap() else parseQuery(target.substring(q + 1)),
            headers = headers,
            local = s.localAddress,
            remote = s.inetAddress,
        )
    }

    private fun readLine(input: InputStream, budget: IntArray): String? {
        val sb = StringBuilder()
        while (true) {
            val c = input.read()
            if (c < 0 || --budget[0] < 0) return null
            if (c == '\n'.code) return sb.toString().trimEnd('\r')
            sb.append(c.toChar())
        }
    }

    companion object {
        private const val MAX_HEADER = 16 * 1024

        fun parseQuery(q: String): Map<String, String> = q.split('&').mapNotNull { part ->
            val i = part.indexOf('=')
            if (i <= 0) return@mapNotNull null
            try {
                URLDecoder.decode(part.substring(0, i), "UTF-8") to URLDecoder.decode(part.substring(i + 1), "UTF-8")
            } catch (_: IllegalArgumentException) {
                null
            }
        }.toMap()

        fun wsAccept(key: String): String = Base64.getEncoder().encodeToString(
            MessageDigest.getInstance("SHA-1").digest((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").toByteArray()),
        )
    }
}

internal fun Socket.closeQuietly() {
    try { close() } catch (_: IOException) {}
}
