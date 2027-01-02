package dev.jongen.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/** 部屋を作っている間だけの常駐。進行はこのスマホの画面が持つので、止められると全員が止まる。 */
class RoomService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        running = this
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL, "対戦の部屋", NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE,
        )
        val n = NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("雀縁の部屋を開いています")
            .setContentText("タップで対局に戻ります")
            .setContentIntent(open)
            .setOngoing(true)
            .setSilent(true)
            .build()
        try {
            ServiceCompat.startForeground(
                this, 1, n,
                if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE else 0,
            )
        } catch (e: RuntimeException) {
            Log.w("jongen", "startForeground", e)
            stopSelf()
        }
        // 始まる前に部屋が閉じていたら、ここで終わる（startForeground より先に止めると落ちるため）
        if (!(application as App).hosting) stopSelf()
        return START_NOT_STICKY
    }

    /** アプリを履歴から払った。画面が無くなると進行できないので、部屋も閉じる。 */
    override fun onTaskRemoved(rootIntent: Intent?) {
        (application as App).run { server.closeRoom(); onWan(false) }
        stopSelf()
    }

    override fun onDestroy() {
        if (running === this) running = null
        super.onDestroy()
    }

    companion object {
        private const val CHANNEL = "room"
        private var running: RoomService? = null

        fun start(context: Context) {
            try {
                ContextCompat.startForegroundService(context, Intent(context, RoomService::class.java))
            } catch (e: RuntimeException) {
                // 裏からは始められない版がある。常駐できないだけで、画面が前にある間は遊べる。
                Log.w("jongen", "startForegroundService", e)
            }
        }

        fun finish() {
            running?.stopSelf()
        }
    }
}
