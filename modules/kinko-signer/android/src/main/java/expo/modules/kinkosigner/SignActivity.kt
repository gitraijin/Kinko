package expo.modules.kinkosigner

import android.content.Intent
import android.os.Bundle
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultReactActivityDelegate

/**
 * The approval screen other apps open with a nostrsigner: intent (NIP-55).
 * A second React root ("KinkoSign") on the app's shared React host; requests
 * the rules already allow are answered before anything is shown.
 */
class SignActivity : ReactActivity() {
  companion object {
    /** From the notification: show the queued NIP-46 requests. */
    const val ACTION_PENDING = "expo.modules.kinkosigner.PENDING"
  }

  override fun getMainComponentName(): String = "KinkoSign"

  override fun createReactActivityDelegate(): ReactActivityDelegate =
    DefaultReactActivityDelegate(this, mainComponentName, true)

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(null)
    Signer.init(this)
    Session.attach(this)
    receive(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    receive(intent)
  }

  private fun receive(intent: Intent) {
    if (intent.action == ACTION_PENDING) {
      if (Session.pending().isEmpty()) finish()
      return
    }
    val req = try {
      Signer.fromIntent(this, intent, callingPackage ?: referrerPackage())
    } catch (e: Exception) {
      null
    }
    if (req == null) {
      if (Session.pending().isEmpty()) finish()
      return
    }
    Session.accept(this, req)
  }

  /** Apps that use startActivity (no result) still say who they are. */
  private fun referrerPackage(): String? {
    val ref = referrer ?: return null
    return if (ref.scheme == "android-app") ref.host else null
  }

  override fun invokeDefaultOnBackPressed() {
    Session.cancelAll(this)
  }

  override fun onDestroy() {
    if (isFinishing) Session.detach(this)
    super.onDestroy()
  }
}
