package dev.jongen.app

import android.content.Context
import android.os.Bundle
import android.speech.tts.TextToSpeech
import java.util.Locale

/** ポン・リーチなどの声。高さと速さは index.html の声の設定がそのまま来る。 */
class Speech(context: Context) {
    /** null: 準備中、true: 日本語で話せる、false: 使えない。 */
    @Volatile private var ready: Boolean? = null

    /** 画面が見えていない間は話さない。 */
    @Volatile var muted = true
        set(value) {
            field = value
            if (value && ready == true) tts.stop()
        }

    // 初期化の知らせは main スレッドへ後から届くので、そのときには tts に入っている
    private val tts: TextToSpeech = TextToSpeech(context) { status -> onInit(status) }

    private fun onInit(status: Int) {
        ready = try {
            status == TextToSpeech.SUCCESS && tts.setLanguage(Locale.JAPAN) >= TextToSpeech.LANG_AVAILABLE
        } catch (_: RuntimeException) {
            false
        }
    }

    fun status(): String = when (ready) { null -> ""; true -> "1"; false -> "0" }

    fun say(text: String, pitch: Float, rate: Float, volume: Float) {
        if (muted || ready != true || text.isBlank()) return
        synchronized(this) {
            tts.setPitch(pitch.coerceIn(0.5f, 2f))
            tts.setSpeechRate(rate.coerceIn(0.5f, 2f))
            val params = Bundle().apply { putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, volume.coerceIn(0f, 1f)) }
            tts.speak(text.take(40), TextToSpeech.QUEUE_ADD, params, "jongen")
        }
    }
}
