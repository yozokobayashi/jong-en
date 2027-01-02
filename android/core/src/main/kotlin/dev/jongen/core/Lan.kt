package dev.jongen.core

import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface

/** LAN に面した自分の IPv4 アドレスと、その網の同報アドレス・幅。 */
data class LanAddress(val address: InetAddress, val broadcast: InetAddress?, val prefix: Int = 24) {
    /** [other] が同じ網にいるか。 */
    fun sameNet(other: InetAddress): Boolean {
        val a = address.address
        val b = other.address
        if (a.size != b.size) return false
        return (0 until prefix.coerceIn(0, a.size * 8)).all { i ->
            val bit = 0x80 shr (i and 7)
            (a[i shr 3].toInt() and bit) == (b[i shr 3].toInt() and bit)
        }
    }
}

object Lan {
    /** 携帯回線・VPN など、部屋を見せたくない側。10.x を使う携帯回線があるので、アドレスだけでは区別できない。 */
    private val excluded = listOf(
        "rmnet", "ccmni", "pdp", "ppp", "tun", "wg", "ipsec", "clat", "v4-", "seth", "dummy", "docker",
    )

    fun isLanInterface(name: String): Boolean = excluded.none { name.startsWith(it) }

    /** Wi-Fi・テザリング・有線の site-local な IPv4。Wi-Fi を先に並べる。 */
    fun addresses(): List<LanAddress> = try {
        NetworkInterface.getNetworkInterfaces().toList()
            .filter { isLanInterface(it.name) && it.isUp && !it.isLoopback && !it.isPointToPoint }
            .sortedBy { if (it.name.startsWith("wlan")) 0 else 1 }
            .flatMap { nif ->
                nif.interfaceAddresses.mapNotNull { ia ->
                    (ia.address as? Inet4Address)
                        ?.takeIf { it.isSiteLocalAddress }
                        ?.let { LanAddress(it, ia.broadcast, ia.networkPrefixLength.toInt()) }
                }
            }
    } catch (_: Exception) {
        emptyList()
    }

    /** Tailscale のアドレスか。VPN の網で 100.64.0.0/10（携帯回線の内側も同じ範囲を使うので、網の名前も見る）。 */
    fun isTailnet(name: String, a: InetAddress): Boolean {
        val b = a.address
        return name.startsWith("tun") && b.size == 4 && b[0].toInt() == 100 && (b[1].toInt() and 0xC0) == 0x40
    }

    /** Tailscale での自分のアドレス。離れた場所の人に伝えるためのもので、一覧（同報）には使わない。 */
    fun tailnet(): List<InetAddress> = try {
        NetworkInterface.getNetworkInterfaces().toList().filter { it.isUp }
            .flatMap { nif -> nif.inetAddresses.toList().filter { isTailnet(nif.name, it) } }
    } catch (_: Exception) {
        emptyList()
    }
}
