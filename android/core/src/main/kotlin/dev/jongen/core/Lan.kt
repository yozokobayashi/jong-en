package dev.jongen.core

import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface

/** LAN に面した自分の IPv4 アドレスと、その網の同報アドレス。 */
data class LanAddress(val address: InetAddress, val broadcast: InetAddress?)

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
                        ?.let { LanAddress(it, ia.broadcast) }
                }
            }
    } catch (_: Exception) {
        emptyList()
    }
}
