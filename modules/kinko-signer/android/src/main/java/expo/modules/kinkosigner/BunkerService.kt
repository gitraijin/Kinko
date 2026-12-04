package expo.modules.kinkosigner

import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper

/**
 * Foreground service for the NIP-46 bunker, like Amber's: keeps the relay
 * connections, and its notification shows them ("6 of 7 relays connected",
 * one line per relay with latency, sent answers and errors) with reconnect,
 * kill switch and stop.
 */
class BunkerService : Service() {
  companion object {
    const val NOTIFICATION_ID = 4613
    const val ACTION_RECONNECT = "expo.modules.kinkosigner.RECONNECT"
    const val ACTION_KILL = "expo.modules.kinkosigner.KILL"
    const val ACTION_STOP = "expo.modules.kinkosigner.STOP"

    fun start(context: Context) {
      val intent = Intent(context, BunkerService::class.java)
      try {
        context.startForegroundService(intent)
      } catch (e: Exception) {
        // not allowed right now (background start restrictions); the app starts it next time
      }
    }

    fun stop(context: Context) {
      context.stopService(Intent(context, BunkerService::class.java))
    }
  }

  private val main = Handler(Looper.getMainLooper())
  private var updateQueued = false

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    Bunker.init(this)
    KinkoNotifications.ensureChannels(this)
    val n = build()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    } else {
      startForeground(NOTIFICATION_ID, n)
    }
    Bunker.serviceListener = { scheduleUpdate() }
    Bunker.start()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_RECONNECT -> Bunker.reconnect()
      ACTION_KILL -> {
        Signer.setKillSwitch(this, !Signer.killSwitch(this))
        Bunker.statusListener?.invoke()
        scheduleUpdate()
      }
      ACTION_STOP -> {
        Bunker.setEnabled(false)
        Bunker.statusListener?.invoke()
        stopSelf()
        return START_NOT_STICKY
      }
    }
    return START_STICKY
  }

  override fun onDestroy() {
    Bunker.serviceListener = null
    Bunker.stop()
    main.removeCallbacksAndMessages(null)
    super.onDestroy()
  }

  /** At most one notification update per second. */
  private fun scheduleUpdate() {
    synchronized(this) {
      if (updateQueued) return
      updateQueued = true
    }
    main.postDelayed({
      synchronized(this) { updateQueued = false }
      try {
        getSystemService(android.app.NotificationManager::class.java).notify(NOTIFICATION_ID, build())
      } catch (e: SecurityException) {
        // notifications not allowed
      }
    }, 1000)
  }

  private fun action(action: String, code: Int): PendingIntent =
    PendingIntent.getService(this, code, Intent(this, BunkerService::class.java).setAction(action), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

  private fun build(): Notification {
    val stats = Bunker.stats()
    val connected = stats.count { it.connected }
    val killed = Signer.killSwitch(this)
    val summary = if (killed) getString(R.string.kinko_kill_active) else getString(R.string.kinko_relays_connected, connected, stats.size)
    val details = stats.joinToString("\n") { s ->
      val host = s.url.removePrefix("wss://").removePrefix("ws://")
      val state = if (s.connected) "✓ ${s.latency}ms" else "✗"
      buildString {
        append(host).append(' ').append(state).append(" | S:").append(s.sent)
        if (s.errors > 0) append(" E:").append(s.errors)
      }
    }
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
    val builder = Notification.Builder(this, KinkoNotifications.CHANNEL_SERVICE)
      .setSmallIcon(R.drawable.ic_stat_kinko)
      .setColor(Color.parseColor(KinkoNotifications.GOLD))
      .setContentTitle(if (stats.isEmpty()) getString(R.string.kinko_service_title) else summary)
      .setContentText(if (stats.isEmpty()) "" else getString(R.string.kinko_service_title))
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setShowWhen(false)
      .setCategory(Notification.CATEGORY_SERVICE)
      .addAction(Notification.Action.Builder(null, getString(R.string.kinko_action_reconnect), action(ACTION_RECONNECT, 11)).build())
      .addAction(
        Notification.Action.Builder(null, getString(if (killed) R.string.kinko_action_kill_off else R.string.kinko_action_kill_on), action(ACTION_KILL, 12)).build(),
      )
      .addAction(Notification.Action.Builder(null, getString(R.string.kinko_action_stop), action(ACTION_STOP, 13)).build())
    if (open != null) builder.setContentIntent(open)
    if (details.isNotEmpty()) builder.setStyle(Notification.BigTextStyle().bigText(details))
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
    return builder.build()
  }
}
