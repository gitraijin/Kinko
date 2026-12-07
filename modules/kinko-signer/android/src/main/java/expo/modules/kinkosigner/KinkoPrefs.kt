package expo.modules.kinkosigner

import android.content.Context
import android.net.Uri
import org.json.JSONArray
import java.net.InetSocketAddress
import java.net.Proxy

/**
 * Settings the native side needs itself (the bunker service runs without the
 * JavaScript app): Tor through Orbot and the relays whose NIP-42 logins every
 * app may get signed without asking.
 */
object KinkoPrefs {
  const val ORBOT_PACKAGE = "org.torproject.android"
  /** Orbot's SOCKS port. */
  const val ORBOT_SOCKS_PORT = 9050

  private fun prefs(context: Context) = context.applicationContext.getSharedPreferences("kinko.settings", Context.MODE_PRIVATE)

  @Volatile private var tor: Boolean? = null
  @Volatile private var whitelist: List<String>? = null

  fun tor(context: Context): Boolean = tor ?: prefs(context).getBoolean("tor", false).also { tor = it }

  fun setTor(context: Context, on: Boolean) {
    tor = on
    prefs(context).edit().putBoolean("tor", on).apply()
  }

  /** Orbot's SOCKS proxy; host names are resolved by Tor, not by the phone. */
  fun proxy(context: Context): Proxy =
    if (tor(context)) Proxy(Proxy.Type.SOCKS, InetSocketAddress("127.0.0.1", ORBOT_SOCKS_PORT)) else Proxy.NO_PROXY

  fun orbotInstalled(context: Context): Boolean =
    try {
      context.packageManager.getPackageInfo(ORBOT_PACKAGE, 0)
      true
    } catch (e: Exception) {
      false
    }

  fun authWhitelist(context: Context): List<String> = whitelist ?: run {
    val raw = prefs(context).getString("authWhitelist", "[]") ?: "[]"
    val a = try { JSONArray(raw) } catch (e: Exception) { JSONArray() }
    (0 until a.length()).map { a.getString(it) }.also { whitelist = it }
  }

  fun setAuthWhitelist(context: Context, relays: List<String>) {
    val clean = relays.mapNotNull(::relayHost).distinct()
    whitelist = clean
    prefs(context).edit().putString("authWhitelist", JSONArray(clean).toString()).apply()
  }

  /** "wss://Relay.Example.com/" or "relay.example.com" → "relay.example.com". */
  fun relayHost(text: String): String? {
    val t = text.trim()
    if (t.isEmpty()) return null
    val withScheme = if ("://" in t) t else "wss://$t"
    val host = Uri.parse(withScheme).host?.lowercase()?.trimEnd('.') ?: return null
    return host.takeIf { it.contains('.') || it == "localhost" }
  }

  /** A NIP-42 login (kind 22242) for a relay on the list. */
  fun isWhitelistedAuth(context: Context, eventJson: String): Boolean {
    val list = authWhitelist(context)
    if (list.isEmpty()) return false
    return try {
      val ev = org.json.JSONObject(eventJson)
      if (ev.optInt("kind") != 22242) return false
      val tags = ev.optJSONArray("tags") ?: return false
      (0 until tags.length()).any { i ->
        val t = tags.optJSONArray(i)
        t != null && t.optString(0) == "relay" && relayHost(t.optString(1)) in list
      }
    } catch (e: Exception) {
      false
    }
  }
}
