package dev.jongen.core

import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.IOException
import java.io.InputStream
import java.net.InetAddress
import java.net.Socket
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

interface WsHandler {
    fun onOpen(c: WsConnection) {}
    fun onText(c: WsConnection, text: String)
    /** 必ず 1 回だけ呼ばれる。 */
    fun onClose(c: WsConnection)
}

/** @property idleMs なにも来なければ切るまでの時間（0 なら切らない）。そのあいだに [pingMs] ごとに ping を送る。 */
data class WsLimits(val maxMessage: Int, val queue: Int, val idleMs: Int, val pingMs: Long)

/** サーバー側の WebSocket 1 本。読むのは呼び出したスレッド、書くのは専用のスレッド。 */
class WsConnection(
    private val socket: Socket,
    input: InputStream,
    val remote: InetAddress,
    private val limits: WsLimits,
    private val handler: WsHandler,
) {
    private class Frame(val op: Int, val body: ByteArray, val last: Boolean = false)

    private val input = DataInputStream(input)
    private val out = LinkedBlockingQueue<Frame>(limits.queue)

    fun send(text: String) = enqueue(Frame(TEXT, text.toByteArray()))

    /** 積んである分を送り終えてから切る。 */
    fun closeAfterFlush() = enqueue(Frame(CLOSE, byteArrayOf(0x03, 0xE8.toByte()), last = true))

    fun abort() = socket.closeQuietly()

    private fun enqueue(f: Frame) {
        if (!out.offer(f)) abort()   // 受け取りの遅い相手のために、ほかの人を待たせない
    }

    internal fun run() {
        socket.soTimeout = limits.idleMs
        val writer = thread(name = "ws-write", isDaemon = true) { writeLoop() }
        try {
            handler.onOpen(this)
            readLoop()
        } catch (_: IOException) {
            // 切断・時間切れ
        } finally {
            abort()
            writer.interrupt()
            handler.onClose(this)
        }
    }

    private fun readLoop() {
        val message = ByteArrayOutputStream()
        var inMessage = false
        while (true) {
            val b0 = input.readUnsignedByte()
            val b1 = input.readUnsignedByte()
            val op = b0 and 0x0F
            val fin = b0 and 0x80 != 0
            if (b0 and 0x70 != 0 || b1 and 0x80 == 0) return      // 拡張は使わない・客からは必ずマスク付き
            val len = when (val n = b1 and 0x7F) {
                126 -> input.readUnsignedShort().toLong()
                127 -> input.readLong()
                else -> n.toLong()
            }
            if (len < 0 || len + message.size() > limits.maxMessage) return
            if (op >= 8 && (!fin || len > 125)) return
            val mask = ByteArray(4).also(input::readFully)
            val body = ByteArray(len.toInt()).also(input::readFully)
            for (i in body.indices) body[i] = (body[i].toInt() xor mask[i and 3].toInt()).toByte()
            when (op) {
                TEXT, CONTINUE -> {
                    if ((op == TEXT) == inMessage) return
                    message.write(body)
                    inMessage = !fin
                    if (fin) {
                        val text = message.toString("UTF-8")
                        message.reset()
                        handler.onText(this, text)
                    }
                }
                CLOSE -> return
                PING -> enqueue(Frame(PONG, body))
                PONG -> Unit
                else -> return
            }
        }
    }

    private fun writeLoop() {
        try {
            val o = socket.getOutputStream()
            while (true) {
                val f = if (limits.pingMs > 0) {
                    out.poll(limits.pingMs, TimeUnit.MILLISECONDS) ?: Frame(PING, ByteArray(0))
                } else out.take()
                o.write(encode(f.op, f.body))
                o.flush()
                if (f.last) {
                    socket.shutdownOutput()
                    Thread.sleep(LINGER_MS)   // 相手が読み終えて切るのを少し待つ
                    abort()
                    return
                }
            }
        } catch (_: IOException) {
            abort()
        } catch (_: InterruptedException) {
            abort()
        }
    }

    companion object {
        private const val CONTINUE = 0
        private const val TEXT = 1
        private const val CLOSE = 8
        private const val PING = 9
        private const val PONG = 10
        private const val LINGER_MS = 1000L

        private fun encode(op: Int, body: ByteArray): ByteArray {
            val o = ByteArrayOutputStream(body.size + 10)
            o.write(0x80 or op)
            when {
                body.size < 126 -> o.write(body.size)
                body.size < 65536 -> { o.write(126); o.write(body.size shr 8); o.write(body.size and 0xFF) }
                else -> { o.write(127); for (i in 7 downTo 0) o.write((body.size.toLong() shr (8 * i)).toInt() and 0xFF) }
            }
            o.write(body)
            return o.toByteArray()
        }
    }
}
