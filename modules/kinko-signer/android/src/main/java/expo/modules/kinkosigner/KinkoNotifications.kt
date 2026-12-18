package expo.modules.kinkosigner

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Color

/** Notification channels, the "please decide" notification and the connect notice. */
object KinkoNotifications {
  const val CHANNEL_SERVICE = "kinko_service"
  const val CHANNEL_REQUESTS = "kinko_requests"
  const val GOLD = "#F2B544"

  fun ensureChannels(context: Context) {
    val nm = context.getSystemService(NotificationManager::class.java)
    nm.createNotificationChannel(
      NotificationChannel(CHANNEL_SERVICE, context.getString(R.string.kinko_channel_service), NotificationManager.IMPORTANCE_LOW).apply {
        setShowBadge(false)
      },
    )
    nm.createNotificationChannel(
      NotificationChannel(CHANNEL_REQUESTS, context.getString(R.string.kinko_channel_requests), NotificationManager.IMPORTANCE_HIGH),
    )
  }

  /** Opens the approval screen with the queued bunker requests. */
  fun approvalIntent(context: Context): PendingIntent {
    val intent = Intent(context, SignActivity::class.java)
      .setAction(SignActivity.ACTION_PENDING)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    return PendingIntent.getActivity(context, 1, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  private const val GATE_KIND = 21027

  fun request(context: Context, req: SignRequest) {
    ensureChannels(context)
    val what = when (req.type) {
      Signer.SIGN_EVENT -> context.getString(R.string.kinko_request_sign, req.kind)
      Signer.NIP04_ENCRYPT, Signer.NIP44_ENCRYPT -> context.getString(R.string.kinko_request_encrypt)
      Signer.NIP04_DECRYPT, Signer.NIP44_DECRYPT -> context.getString(R.string.kinko_request_decrypt)
      Signer.PAY_INVOICE -> context.getString(R.string.kinko_request_pay, req.paySats.toInt())
      else -> context.getString(R.string.kinko_request_other)
    }
    // Server logins (Kinko Gate, kind 21027) say right away what is logged in to.
    val gateLine = if (req.type == Signer.SIGN_EVENT && req.kind == GATE_KIND) Signer.detail(req) else ""
    val text = gateLine.ifEmpty { context.getString(R.string.kinko_request_tap) }
    val n = Notification.Builder(context, CHANNEL_REQUESTS)
      .setSmallIcon(R.drawable.ic_stat_kinko)
      .setColor(Color.parseColor(GOLD))
      .setContentTitle(context.getString(R.string.kinko_request_title, req.appName) + " " + what)
      .setContentText(text)
      .setStyle(Notification.BigTextStyle().bigText(text))
      .setCategory(Notification.CATEGORY_MESSAGE)
      .setAutoCancel(true)
      .setShowWhen(true)
      // The request is dropped after this; the notification goes with it.
      .setTimeoutAfter(Session.BUNKER_EXPIRY)
      .setContentIntent(approvalIntent(context))
      .build()
    notify(context, req.id.hashCode(), n)
  }

  fun cancelRequest(context: Context, req: SignRequest) {
    context.getSystemService(NotificationManager::class.java).cancel(req.id.hashCode())
  }

  fun connected(context: Context, name: String) {
    ensureChannels(context)
    val n = Notification.Builder(context, CHANNEL_REQUESTS)
      .setSmallIcon(R.drawable.ic_stat_kinko)
      .setColor(Color.parseColor(GOLD))
      .setContentTitle(context.getString(R.string.kinko_connected_title, name))
      .setContentText(context.getString(R.string.kinko_connected_text))
      .setAutoCancel(true)
      .build()
    notify(context, name.hashCode(), n)
  }

  private fun notify(context: Context, id: Int, n: Notification) {
    try {
      context.getSystemService(NotificationManager::class.java).notify(id, n)
    } catch (e: SecurityException) {
      // notifications not allowed
    }
  }
}
