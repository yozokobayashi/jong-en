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

/**
 * @property idleMs なにも来なければ切るまでの時間（0 なら切らない）。
 * @property pingMs この間隔で必ず ping を送る。ほかの通信があっても送る（受け取るだけの相手も pong で生きていると分かる）。
 * @property maxPerSecond 1 秒に受ける通数の上限（0 なら数えない）。超えた相手は切る。
 */
data class WsLimits(val maxMessage: Int, val queue: Int, val idleMs: Int, val pingMs: Long, val maxPerSecond: Int = 0)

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
        val opened = System.nanoTime()
        var spoke = false
        var second = opened
        var frames = 0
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
            val now = System.nanoTime()
            if (limits.maxPerSecond > 0) {
                if (now - second >= SECOND) { second = now; frames = 0 }
                if (++frames > limits.maxPerSecond) return
            }
            // つないだだけで名乗らない相手に、口をふさがせない
            if (limits.idleMs > 0 && !spoke && op != TEXT && now - opened > FIRST_TEXT_NS) return
            if (op == TEXT) spoke = true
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
            val every = TimeUnit.MILLISECONDS.toNanos(limits.pingMs)
            var nextPing = System.nanoTime() + every
            while (true) {
                val f = if (every > 0) {
                    val wait = nextPing - System.nanoTime()
                    // 時刻が来たら、列に中身が残っていても先に ping を送る
                    (if (wait > 0) out.poll(wait, TimeUnit.NANOSECONDS) else null)
                        ?: Frame(PING, ByteArray(0)).also { nextPing = System.nanoTime() + every }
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
        private const val SECOND = 1_000_000_000L
        private const val FIRST_TEXT_NS = 14 * SECOND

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
