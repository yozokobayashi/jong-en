package dev.jongen.core

import java.io.File
import java.net.Inet4Address
import java.net.NetworkInterface

/** 机の上で本物の index.html を動かすための入口（tools/e2e.js）。引数: index.html app.js */
fun main(args: Array<String>) {
    val server = GameServer(
        html = File(args[0]).readBytes(),
        appScript = File(args[1]).readText(),
        token = "dev",
        // コンテナのアドレスは site-local とは限らないので、ここだけ何でも LAN とみなす
        lan = {
            NetworkInterface.getNetworkInterfaces().toList().filter { !it.isLoopback }.flatMap { it.interfaceAddresses }
                .filter { it.address is Inet4Address }.map { LanAddress(it.address, it.broadcast) }
        },
        appRoute = { p, q ->
            println("APP $p $q")
            if (p == "/app/tts") "1" else if (p.startsWith("/app/")) "" else null
        },
        onState = { println("ROOM $it") },
    )
    server.start()
    println("READY ${server.localUrl}")
    Thread.currentThread().join()
}
