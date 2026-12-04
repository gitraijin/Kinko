package expo.modules.kinkosigner

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.util.Base64
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream

/** JavaScript side of Kinko: accounts, apps, rules, log and the approval queue. */
class KinkoSignerModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("ERR_NO_CONTEXT", "React context unavailable", null)

  private fun ready(): Context = context.also { Signer.init(it) }

  private fun account(a: Vault.Account) = mapOf(
    "pubkey" to a.pubkey,
    "npub" to NostrCrypto.npub(a.pubkey),
    "name" to a.name,
    "createdAt" to a.createdAt.toDouble(),
  )

  private fun app(a: Store.App) = mapOf(
    "id" to a.id,
    "key" to a.key,
    "pubkey" to a.pubkey,
    "name" to a.name,
    "policy" to a.policy,
    "createdAt" to a.createdAt.toDouble(),
    "lastUsed" to a.lastUsed.toDouble(),
    "web" to a.key.startsWith("web:"),
    "nip46" to a.key.startsWith("nip46:"),
    "relays" to (Bunker.clientFor(a.key, a.pubkey)?.relays ?: emptyList<String>()),
  )

  private fun request(r: SignRequest): Map<String, Any?> {
    val account = Signer.account(r)
    return mapOf(
      "id" to r.id,
      "type" to r.type,
      "kind" to r.kind,
      "content" to r.content,
      "pubkey" to r.pubkey,
      "appKey" to r.appKey,
      "appName" to r.appName,
      "web" to r.isWeb,
      "bunker" to (r.bunker != null),
      "account" to account?.pubkey,
      "accountUnknown" to (r.currentUser != null && account == null),
      "connected" to (account != null && Store.app(Store.appId(r.appKey, account.pubkey)) != null),
      "permissions" to Signer.requestedPermissions(r.permissions).map { mapOf("type" to it.first, "kind" to it.second) },
      "receivedAt" to r.receivedAt.toDouble(),
    )
  }

  private fun fail(e: Exception): Nothing = throw CodedException("ERR_KINKO", e.message ?: e.toString(), e)

  override fun definition() = ModuleDefinition {
    Name("KinkoSigner")
    Events("onPendingChanged", "onBunkerChanged")

    OnCreate {
      Session.listener = { sendEvent("onPendingChanged", mapOf<String, Any>()) }
      Bunker.statusListener = { sendEvent("onBunkerChanged", mapOf<String, Any>()) }
      // The bunker comes back with the app if it was on.
      appContext.reactContext?.let { ctx ->
        Bunker.init(ctx)
        if (Bunker.isEnabled() && Bunker.hasWork() && !Bunker.running) BunkerService.start(ctx)
      }
    }
    OnDestroy {
      Session.listener = null
      Bunker.statusListener = null
    }

    // ---------------------------------------------------------- accounts

    AsyncFunction("getAccounts") {
      ready()
      Vault.accounts().map(::account)
    }

    AsyncFunction("createAccount") { name: String ->
      ready()
      try { account(Vault.add(NostrCrypto.newSecret(), name)) } catch (e: Exception) { fail(e) }
    }

    AsyncFunction("importAccount") { secret: String, name: String ->
      ready()
      try { account(Vault.add(NostrCrypto.parseSecret(secret), name)) } catch (e: Exception) { fail(e) }
    }

    AsyncFunction("renameAccount") { pubkey: String, name: String ->
      ready()
      Vault.rename(pubkey, name)
    }

    AsyncFunction("makeDefaultAccount") { pubkey: String ->
      ready()
      Vault.makeDefault(pubkey)
    }

    AsyncFunction("deleteAccount") { pubkey: String ->
      ready()
      Bunker.init(context)
      Bunker.removeAccount(pubkey)
      Store.removeAccount(pubkey)
      Vault.remove(pubkey)
    }

    /** The nsec for a backup. JavaScript asks for the device lock first. */
    AsyncFunction("exportNsec") { pubkey: String ->
      ready()
      val a = Vault.account(pubkey) ?: throw CodedException("ERR_KINKO", "Unknown account", null)
      NostrCrypto.nsec(a.secret)
    }

    Function("isValidSecret") { secret: String ->
      try { NostrCrypto.parseSecret(secret); true } catch (e: Exception) { false }
    }

    Function("npub") { pubkey: String -> NostrCrypto.npub(pubkey) }

    // ---------------------------------------------------------- apps and rules

    AsyncFunction("getApps") {
      ready()
      Store.apps().sortedByDescending { it.lastUsed }.map(::app)
    }

    AsyncFunction("getApp") { id: String ->
      ready()
      Store.app(id)?.let(::app)
    }

    AsyncFunction("updateApp") { id: String, name: String?, policy: String? ->
      ready()
      Store.updateApp(id, name, policy)
    }

    AsyncFunction("deleteApp") { id: String ->
      ready()
      Store.app(id)?.let { if (it.key.startsWith("nip46:")) { Bunker.init(context); Bunker.removeClient(it.key, it.pubkey) } }
      Store.removeApp(id)
    }

    AsyncFunction("getPermissions") { appId: String ->
      ready()
      Store.permissions(appId).map {
        mapOf("type" to it.type, "kind" to it.kind, "allow" to it.allow, "until" to it.until.toDouble())
      }
    }

    AsyncFunction("setPermission") { appId: String, type: String, kind: Int, allow: Boolean, until: Double ->
      ready()
      Store.setPermission(appId, type, kind, allow, until.toLong())
    }

    AsyncFunction("deletePermission") { appId: String, type: String, kind: Int ->
      ready()
      Store.removePermission(appId, type, kind)
    }

    AsyncFunction("getLog") { appId: String?, limit: Int ->
      ready()
      Store.logEntries(appId, limit).map {
        mapOf("time" to it.time.toDouble(), "appId" to it.appId, "type" to it.type, "kind" to it.kind, "result" to it.result, "detail" to it.detail)
      }
    }

    AsyncFunction("clearLog") { appId: String? ->
      ready()
      Store.clearLog(appId)
    }

    Function("basicKinds") { Signer.BASIC_KINDS.sorted() }

    /** App label and icon (PNG data URI) of an installed package. */
    AsyncFunction("getAppInfo") { pkg: String ->
      val pm = context.packageManager
      try {
        val info = pm.getApplicationInfo(pkg, 0)
        val drawable = pm.getApplicationIcon(info)
        val size = 96
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        drawable.setBounds(0, 0, size, size)
        drawable.draw(Canvas(bitmap))
        val png = ByteArrayOutputStream().also { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
        mapOf("label" to pm.getApplicationLabel(info).toString(), "icon" to "data:image/png;base64," + Base64.encodeToString(png, Base64.NO_WRAP))
      } catch (e: Exception) {
        null
      }
    }

    // ---------------------------------------------------------- NIP-46 bunker

    AsyncFunction("getBunker") {
      val ctx = ready()
      Bunker.init(ctx)
      mapOf(
        "enabled" to Bunker.isEnabled(),
        "running" to Bunker.running,
        "killSwitch" to Signer.killSwitch(ctx),
        "relays" to Bunker.relays(),
        "defaultRelays" to Bunker.DEFAULT_RELAYS,
        "status" to Bunker.stats().map {
          mapOf("url" to it.url, "connected" to it.connected, "latency" to it.latency.toDouble(), "sent" to it.sent, "errors" to it.errors)
        },
        "invites" to Bunker.invites().map {
          mapOf("secret" to it.secret, "pubkey" to it.pubkey, "name" to it.name, "createdAt" to it.createdAt.toDouble(), "uri" to Bunker.inviteUri(it))
        },
      )
    }

    AsyncFunction("setBunkerEnabled") { on: Boolean ->
      val ctx = ready()
      Bunker.init(ctx)
      Bunker.setEnabled(on)
      if (on) BunkerService.start(ctx) else BunkerService.stop(ctx)
    }

    AsyncFunction("setBunkerRelays") { relays: List<String> ->
      Bunker.init(ready())
      Bunker.setRelays(relays)
    }

    AsyncFunction("createBunker") { account: String, name: String, policy: String ->
      Bunker.init(ready())
      val uri = Bunker.createInvite(account, name, policy)
      Bunker.ensureRunning()
      uri
    }

    AsyncFunction("deleteBunkerInvite") { secret: String ->
      Bunker.init(ready())
      Bunker.deleteInvite(secret)
    }

    AsyncFunction("parseNostrConnect") { uri: String ->
      Bunker.init(ready())
      try {
        val info = Bunker.parseNostrConnect(uri)
        val previous = Bunker.previousFor(info).firstOrNull()
        mapOf(
          "previous" to previous?.let { mapOf("account" to it.pubkey, "policy" to it.policy, "name" to it.name) },
          "client" to info.client,
          "relays" to info.relays,
          "name" to info.name,
          "url" to info.url,
          "hasSecret" to (info.secret != null),
          "permissions" to info.perms.map { mapOf("type" to it.first, "kind" to it.second) },
        )
      } catch (e: Exception) {
        fail(e)
      }
    }

    AsyncFunction("pairNostrConnect") { uri: String, account: String, policy: String, grants: List<Map<String, Any?>> ->
      Bunker.init(ready())
      try {
        Bunker.pairNostrConnect(uri, account, policy, grants.mapNotNull {
          val type = it["type"] as? String ?: return@mapNotNull null
          type to ((it["kind"] as? Number)?.toInt() ?: -1)
        })
      } catch (e: Exception) {
        fail(e)
      }
    }

    AsyncFunction("setKillSwitch") { on: Boolean ->
      val ctx = ready()
      Signer.setKillSwitch(ctx, on)
      Bunker.onChange()
    }

    AsyncFunction("reconnectBunker") {
      Bunker.init(ready())
      Bunker.reconnect()
    }

    Function("isIgnoringBatteryOptimizations") {
      val pm = context.getSystemService(android.os.PowerManager::class.java)
      pm.isIgnoringBatteryOptimizations(context.packageName)
    }

    Function("requestIgnoreBatteryOptimizations") {
      @android.annotation.SuppressLint("BatteryLife")
      val intent = android.content.Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS)
        .setData(android.net.Uri.parse("package:${context.packageName}"))
        .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
      try { context.startActivity(intent) } catch (e: Exception) { }
    }

    // ---------------------------------------------------------- approval queue

    AsyncFunction("getPending") {
      ready()
      Session.pending().map(::request)
    }

    AsyncFunction("approve") { ids: List<String>, options: Map<String, Any?> ->
      val ctx = ready()
      @Suppress("UNCHECKED_CAST")
      val grants = (options["grants"] as? List<Map<String, Any?>>).orEmpty().mapNotNull {
        val type = it["type"] as? String ?: return@mapNotNull null
        type to ((it["kind"] as? Number)?.toInt() ?: -1)
      }
      Session.approve(
        ctx,
        ids,
        options["account"] as? String,
        options["policy"] as? String,
        options["remember"] as? String ?: "once",
        (options["until"] as? Number)?.toLong() ?: 0L,
        grants,
      )
    }

    AsyncFunction("reject") { ids: List<String>, options: Map<String, Any?> ->
      val ctx = ready()
      Session.reject(ctx, ids, options["remember"] as? String ?: "once", (options["until"] as? Number)?.toLong() ?: 0L)
    }
  }
}
