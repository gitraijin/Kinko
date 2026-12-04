package expo.modules.kinkosigner

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Starts the bunker again after a reboot or an app update, if it was on. */
class BunkerReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
    Bunker.init(context)
    if (Bunker.isEnabled() && Bunker.hasWork()) BunkerService.start(context)
  }
}
