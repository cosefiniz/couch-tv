package app.couchtv.helper

import android.accessibilityservice.AccessibilityService
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.KeyEvent
import android.view.accessibility.AccessibilityEvent
import java.net.HttpURLConnection
import java.net.URL

/**
 * The red button flips between the last two channels while Live TV is on screen.
 *
 * The TV's own Live TV app already understands KEYCODE_LAST_CHANNEL, but the remote has no such
 * button. This accessibility service sees which app is in front (window changes; nothing else on
 * screen is read) and, only while that is Live TV, takes the red button and asks the stick's hub
 * to send LAST_CHANNEL (an app cannot press keys itself). Everywhere else the red button is left
 * alone.
 *
 * It also tells the stick which channel is on, for the phone remote: when Live TV shows its channel
 * banner, it reads exactly two fields of that banner (the channel number and the channel name, by
 * their view ids) and sends them to the hub. Nothing else on screen is read, and only in Live TV.
 */
class ChannelKey : AccessibilityService() {
    @Volatile private var front: String? = null

    @Volatile private var lastChannel = ""
    private val main = Handler(Looper.getMainLooper())
    private val readSoon = Runnable { readBanner() }
    private val readLater = Runnable { readBanner() }
    private val readLast = Runnable { readBanner() }

    override fun onAccessibilityEvent(e: AccessibilityEvent) {
        val p = e.packageName?.toString() ?: return
        // The banner changes a few times while Live TV tunes (typed digits, then the new channel),
        // and the tuner's own window comes forward on a change: read once things have been still
        // for half a second, and again after 1.5 and 3 seconds.
        if (isLiveTv(p)) {
            for (r in listOf(readSoon, readLater, readLast)) main.removeCallbacks(r)
            main.postDelayed(readSoon, 500); main.postDelayed(readLater, 1500); main.postDelayed(readLast, 3000)
        }
        if (e.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
        if (p in PASSING) return   // volume bars and other overlays do not change what is in front
        if (p != front) Log.d(TAG, "in front: $p")
        front = p
    }

    override fun onServiceConnected() {
        Log.i(TAG, "connected")
        getSharedPreferences("helper", 0).edit().putBoolean("channel_key_on", true).apply()
        // Android binds this service early at every start, before most boot broadcasts: the
        // surest moment to get Wireless debugging back on (Keeper.kt).
        Keeper.kick(this, "accessibility")
    }

    override fun onKeyEvent(e: KeyEvent): Boolean {
        if (e.keyCode !in RED) return false
        if (e.action == KeyEvent.ACTION_DOWN) Log.i(TAG, "red key, front=$front")
        if (!isLiveTv(front) && !liveTvActive()) return false
        val hub = hub(this) ?: return false   // no stick has told us where it is yet: leave red alone
        if (e.action == KeyEvent.ACTION_UP) {
            Log.i(TAG, "red button on Live TV: last channel")
            Thread { send(hub) }.start()
        }
        return true   // both the press and the release are ours, so Live TV never sees red
    }

    override fun onInterrupt() {}

    /** Second check at the moment of a key press: is Live TV the active window right now? */
    private fun liveTvActive(): Boolean = try {
        isLiveTv(rootInActiveWindow?.packageName?.toString()) ||
            windows.any { it.isActive && isLiveTv(it.root?.packageName?.toString()) }
    } catch (_: Exception) { false }

    /** Live TV's channel banner: number and name, sent to the hub when they change. */
    private fun readBanner() {
        // Live TV's own window, wherever it is in the window stack (the tuner's may be in front).
        val root = try {
            windows.mapNotNull { it.root }.firstOrNull { it.packageName?.toString() == LIVE_TV }
                ?: rootInActiveWindow?.takeIf { it.packageName?.toString() == LIVE_TV }
        } catch (_: Exception) { null } ?: return
        fun field(id: String) = root.findAccessibilityNodeInfosByViewId("$LIVE_TV:id/$id")
            .firstOrNull()?.text?.toString()?.trim().orEmpty()
        val num = field("number_sourcename")
        val name = field("banner_simple_channel_name")
        if (num.isEmpty() || num.length > 5 || !num.all { it.isDigit() } || name.isEmpty()) return
        val key = "$num|$name"
        if (key == lastChannel) return
        lastChannel = key
        val hub = hub(this) ?: return
        val body = org.json.JSONObject().put("num", num).put("name", name.take(40)).toString()
        Log.i(TAG, "channel $num")
        Thread { post(hub, "/channel", body) }.start()
    }

    private fun send(hub: String) = post(hub, "/key", """{"key":"LAST_CHANNEL"}""")

    private fun post(hub: String, path: String, body: String) {
        try {
            val k = URL("http://$hub$path").openConnection() as HttpURLConnection
            k.connectTimeout = 3000
            k.readTimeout = 5000
            k.requestMethod = "POST"
            k.doOutput = true
            k.setRequestProperty("Content-Type", "application/json")
            k.outputStream.use { it.write(body.toByteArray()) }
            Log.i(TAG, "hub answered ${k.responseCode}")
        } catch (ex: Exception) {
            Log.w(TAG, "hub not reachable: $ex")
        }
    }

    companion object {
        private const val TAG = "couchtv.channelkey"
        /** The stick's hub, host:port. The stick sends it (Cmd CONFIG) each time it reaches the TV. */
        fun hub(c: android.content.Context): String? =
            c.getSharedPreferences("helper", 0).getString("hub", null)?.takeIf { it.isNotBlank() }
        const val LIVE_TV = "com.mediatek.tv.oneworld.tvcenter"

        /**
         * Live TV, or the tuner and input services that draw over it: right after Live TV opens
         * (and on each channel change) the satellite tuner's own window comes forward
         * (com.mediatek.dtv.tvinput.dvbtuner), so that counts as Live TV too.
         */
        fun isLiveTv(p: String?): Boolean = p != null && (p == LIVE_TV ||
            p.startsWith("com.mediatek.dtv.tvinput.") || p == "com.mediatek.tis" ||
            p.startsWith("com.android.tv.inputplayer"))
        // This remote sends the red button as F6; other remotes use the standard red key.
        val RED = setOf(KeyEvent.KEYCODE_PROG_RED, KeyEvent.KEYCODE_F6)
        val PASSING = setOf("com.android.systemui", "app.couchtv.helper", "android")
    }
}
