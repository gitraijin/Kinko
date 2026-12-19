package expo.modules.kinkosigner

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.util.Base64
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream

/** JavaScript side of Kinko: accounts, apps, rules, log and the approval queue. */
class KinkoSignerModule : Module() {
  companion object {
    private const val SAVE_BACKUP = 0x4b6b
  }


  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("ERR_NO_CONTEXT", "React context unavailable", null)

  private fun ready(): Context = context.also { Signer.init(it) }

  private fun account(a: Vault.Account) = mapOf(
    "pubkey" to a.pubkey,
    "npub" to NostrCrypto.npub(a.pubkey),
    "name" to a.name,
    "createdAt" to a.createdAt.toDouble(),
    "hasMnemonic" to (a.mnemonic != null),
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
      // Login again: how each connected account was set up, so the screen keeps it.
      "policies" to (if (r.type == Signer.GET_PUBLIC_KEY) Store.appsFor(r.appKey).associate { it.pubkey to it.policy } else emptyMap()),
      "permissions" to Signer.requestedPermissions(r.permissions).map { mapOf("type" to it.first, "kind" to it.second) },
      "receivedAt" to r.receivedAt.toDouble(),
      "payment" to if (r.type != Signer.PAY_INVOICE) null else {
        val inv = r.invoice
        val appId = account?.let { Store.appId(r.appKey, it.pubkey) }
        mapOf(
          "valid" to (inv != null),
          "sats" to r.paySats.toDouble(),
          "fixedAmount" to (inv?.amountMsat != null),
          "description" to inv?.description,
          "expiresAt" to (inv?.expiresAt?.times(1000)?.toDouble()),
          "network" to inv?.network,
          "wallet" to Nwc.defaultWallet()?.name,
          "spentToday" to (appId?.let(Store::spentToday) ?: 0L).toDouble(),
          "budget" to appId?.let(Store::budget)?.let { mapOf("perPayment" to it.perPayment.toDouble(), "perDay" to it.perDay.toDouble()) },
        )
      },
    )
  }

  private fun wallet(w: Nwc.Wallet) = mapOf(
    "id" to w.id,
    "name" to w.name,
    "pubkey" to w.pubkey,
    "relays" to w.relays,
    "lud16" to w.lud16,
    "nip44" to w.nip44,
    "methods" to w.methods,
    "canPay" to (w.methods.isEmpty() || "pay_invoice" in w.methods),
    "createdAt" to w.createdAt.toDouble(),
  )

  private var pendingSave: Pair<Promise, String>? = null

  private fun backupName(): String {
    val day = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.ROOT).format(java.util.Date())
    return "kinko-apps-$day.json"
  }

  /** Apps, rules and NIP-46 apps; with a password also the keys, each as NIP-49 ncryptsec. */
  private fun backupJson(ctx: Context, password: String?): String {
    Bunker.init(ctx)
    val json = org.json.JSONObject()
      .put("kinko", 1)
      .put("exportedAt", System.currentTimeMillis())
      .put("store", Store.backup())
      .put("bunker", Bunker.backup())
    if (!password.isNullOrEmpty()) {
      val keys = org.json.JSONArray()
      for (a in Vault.accounts()) keys.put(
        org.json.JSONObject().put("pubkey", a.pubkey).put("name", a.name).put("ncryptsec", Nip49.encrypt(a.secret, password)),
      )
      json.put("accounts", keys)
      // NWC connections: their secret as NIP-49 too, the rest as is.
      val wallets = org.json.JSONArray()
      for (w in Nwc.wallets()) wallets.put(Nwc.toJson(w).put("ncryptsec", Nip49.encrypt(w.secret, password)))
      if (wallets.length() > 0) json.put("wallets", wallets)
    }
    return json.toString(2)
  }

  private fun readBackup(ctx: Context, uri: String): org.json.JSONObject {
    val text = try {
      ctx.contentResolver.openInputStream(android.net.Uri.parse(uri))!!.use { it.readBytes().toString(Charsets.UTF_8) }
    } catch (e: Exception) { fail(e) }
    val json = try { org.json.JSONObject(text) } catch (e: Exception) {
      throw CodedException("ERR_BACKUP", "Not a Kinko backup", e)
    }
    if (json.optInt("kinko") != 1) throw CodedException("ERR_BACKUP", "Not a Kinko backup", null)
    return json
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
      // NIP-06: 24 words → seed → m/44'/1237'/0'/0/0. The words are the backup.
      try {
        val words = Nip06.newMnemonic()
        account(Vault.add(Nip06.secretFromMnemonic(words), name, words))
      } catch (e: Exception) { fail(e) }
    }

    AsyncFunction("importAccount") { secret: String, name: String ->
      ready()
      try {
        if (Nip06.looksLikeMnemonic(secret)) {
          val words = Nip06.normalize(secret)
          account(Vault.add(Nip06.secretFromMnemonic(words), name, words))
        } else {
          account(Vault.add(NostrCrypto.parseSecret(secret), name))
        }
      } catch (e: Exception) { fail(e) }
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

    /** The recovery words (NIP-06), or null for a key that came without them. JavaScript asks for the lock first. */
    AsyncFunction("exportMnemonic") { pubkey: String ->
      ready()
      val a = Vault.account(pubkey) ?: throw CodedException("ERR_KINKO", "Unknown account", null)
      a.mnemonic
    }

    /** nsec, hex or valid recovery words. */
    Function("isValidSecret") { secret: String ->
      if (Nip06.looksLikeMnemonic(secret)) Nip06.isValidMnemonic(secret)
      else try { NostrCrypto.parseSecret(secret); true } catch (e: Exception) { false }
    }

    /** The text is words, not a key (valid or not). */
    Function("isMnemonic") { text: String -> Nip06.looksLikeMnemonic(text) }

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

    AsyncFunction("deleteAllApps") {
      ready()
      Bunker.init(context)
      val all = Store.apps()
      for (a in all) {
        if (a.key.startsWith("nip46:")) Bunker.removeClient(a.key, a.pubkey)
        Store.removeApp(a.id)
      }
      all.size
    }

    AsyncFunction("getActiveSessions") {
      ready()
      Store.activeSessions().map {
        mapOf("appId" to it.appId, "type" to it.type, "kind" to it.kind, "allow" to it.allow, "until" to it.until.toDouble(), "scope" to it.scope, "label" to it.label)
      }
    }

    AsyncFunction("getPermissions") { appId: String ->
      ready()
      Store.permissions(appId).map {
        mapOf("type" to it.type, "kind" to it.kind, "allow" to it.allow, "until" to it.until.toDouble(), "scope" to it.scope, "label" to it.label)
      }
    }

    AsyncFunction("setPermission") { appId: String, type: String, kind: Int, allow: Boolean, until: Double, scope: String ->
      ready()
      Store.setPermission(appId, type, kind, allow, until.toLong(), scope)
    }

    AsyncFunction("deletePermission") { appId: String, type: String, kind: Int, scope: String ->
      ready()
      Store.removePermission(appId, type, kind, scope)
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
        "tor" to KinkoPrefs.tor(ctx),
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

    // ---------------------------------------------------------- key backup (NIP-49)

    /** The key encrypted with a password (ncryptsec1…). JavaScript asks for the lock first. */
    AsyncFunction("exportNcryptsec") { pubkey: String, password: String ->
      ready()
      val a = Vault.account(pubkey) ?: throw CodedException("ERR_KINKO", "Unknown account", null)
      try { Nip49.encrypt(a.secret, password) } catch (e: Exception) { fail(e) }
    }

    AsyncFunction("importNcryptsec") { ncryptsec: String, password: String, name: String ->
      ready()
      val secret = try { Nip49.decrypt(ncryptsec, password) } catch (e: Exception) {
        throw CodedException("ERR_PASSWORD", "Wrong password or broken ncryptsec", e)
      }
      try { account(Vault.add(secret, name)) } catch (e: Exception) { fail(e) }
    }

    Function("isNcryptsec") { text: String -> Nip49.isNcryptsec(text) }

    // ---------------------------------------------------------- app backup

    /** Writes the app backup (connected apps, rules, NIP-46 apps; no keys) and returns its file:// URI. */
    AsyncFunction("writeAppBackup") { password: String? ->
      val ctx = ready()
      val dir = java.io.File(ctx.cacheDir, "backup").apply { mkdirs() }
      dir.listFiles()?.forEach { it.delete() }
      val file = java.io.File(dir, backupName())
      file.writeText(backupJson(ctx, password))
      android.net.Uri.fromFile(file).toString()
    }

    /** Opens the system "save as" dialog; resolves true when written, false when cancelled. */
    AsyncFunction("saveAppBackup") { password: String?, promise: Promise ->
      val ctx = ready()
      val activity = appContext.currentActivity ?: throw CodedException("ERR_NO_ACTIVITY", "No activity", null)
      pendingSave?.first?.resolve(false)
      pendingSave = promise to backupJson(ctx, password)
      val intent = android.content.Intent(android.content.Intent.ACTION_CREATE_DOCUMENT)
        .addCategory(android.content.Intent.CATEGORY_OPENABLE)
        .setType("application/json")
        .putExtra(android.content.Intent.EXTRA_TITLE, backupName())
      try {
        activity.startActivityForResult(intent, SAVE_BACKUP)
      } catch (e: Exception) {
        pendingSave = null
        fail(e)
      }
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode != SAVE_BACKUP) return@OnActivityResult
      val (promise, json) = pendingSave ?: return@OnActivityResult
      pendingSave = null
      val uri = payload.data?.data
      if (payload.resultCode != android.app.Activity.RESULT_OK || uri == null) {
        promise.resolve(false)
        return@OnActivityResult
      }
      try {
        context.contentResolver.openOutputStream(uri, "wt")!!.use { it.write(json.toByteArray(Charsets.UTF_8)) }
        promise.resolve(true)
      } catch (e: Exception) {
        promise.reject(CodedException("ERR_BACKUP_WRITE", e.message ?: e.toString(), e))
      }
    }

    /** What a backup holds: number of keys and apps, and which keys are already here. */
    AsyncFunction("inspectBackup") { uri: String ->
      val ctx = ready()
      val json = readBackup(ctx, uri)
      val keys = json.optJSONArray("accounts") ?: org.json.JSONArray()
      val have = Vault.accounts().map { it.pubkey }.toSet()
      val newKeys = (0 until keys.length()).count { keys.getJSONObject(it).optString("pubkey") !in have }
      mapOf(
        "keys" to keys.length(),
        "newKeys" to newKeys,
        "apps" to (json.optJSONObject("store")?.optJSONArray("apps")?.length() ?: 0),
      )
    }

    /**
     * Restores a backup: first the keys (password needed if the file has any;
     * keys already in Kinko are skipped), then the apps for every key now here.
     */
    AsyncFunction("restoreAppBackup") { uri: String, password: String? ->
      val ctx = ready()
      Bunker.init(ctx)
      val json = readBackup(ctx, uri)
      val keys = json.optJSONArray("accounts") ?: org.json.JSONArray()
      var added = 0
      if (keys.length() > 0) {
        if (password.isNullOrEmpty()) throw CodedException("ERR_PASSWORD", "Password needed", null)
        val have = Vault.accounts().map { it.pubkey }.toMutableSet()
        // Decrypt everything first, so a wrong password changes nothing.
        val secrets = (0 until keys.length()).map { i ->
          val o = keys.getJSONObject(i)
          val secret = try { Nip49.decrypt(o.getString("ncryptsec"), password) } catch (e: Exception) {
            throw CodedException("ERR_PASSWORD", "Wrong password", e)
          }
          secret to o.optString("name")
        }
        for ((secret, name) in secrets) {
          if (NostrCrypto.publicKey(secret) in have) continue
          Vault.add(secret, name)
          have.add(NostrCrypto.publicKey(secret))
          added++
        }
      }
      val savedWallets = json.optJSONArray("wallets") ?: org.json.JSONArray()
      if (savedWallets.length() > 0 && !password.isNullOrEmpty()) {
        for (i in 0 until savedWallets.length()) {
          val o = savedWallets.getJSONObject(i)
          val secret = try { Nip49.decrypt(o.getString("ncryptsec"), password) } catch (e: Exception) {
            throw CodedException("ERR_PASSWORD", "Wrong password", e)
          }
          Nwc.restore(Nwc.fromJson(o, secret))
        }
      }
      val accounts = Vault.accounts().map { it.pubkey }.toSet()
      val apps = Store.restore(json.optJSONObject("store") ?: org.json.JSONObject(), accounts)
      Bunker.restore(json.optJSONObject("bunker") ?: org.json.JSONObject(), accounts)
      Bunker.onChange()
      mapOf("keys" to added, "apps" to apps)
    }

    // ---------------------------------------------------------- Tor, relay-login whitelist, PIN

    Function("getTor") { KinkoPrefs.tor(context) }

    AsyncFunction("setTor") { on: Boolean ->
      val ctx = ready()
      Bunker.init(ctx)
      KinkoPrefs.setTor(ctx, on)
      Bunker.restartPool()
      Bunker.onChange()
    }

    Function("isOrbotInstalled") { KinkoPrefs.orbotInstalled(context) }

    /** Opens Orbot, or its F-Droid/Play page if it is missing. */
    AsyncFunction("openOrbot") {
      val ctx = ready()
      val launch = ctx.packageManager.getLaunchIntentForPackage(KinkoPrefs.ORBOT_PACKAGE)
        ?: android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse("market://details?id=${KinkoPrefs.ORBOT_PACKAGE}"))
      launch.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
      try { ctx.startActivity(launch) } catch (e: Exception) {
        ctx.startActivity(
          android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse("https://f-droid.org/packages/${KinkoPrefs.ORBOT_PACKAGE}/"))
            .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK),
        )
      }
    }

    Function("getAuthWhitelist") { KinkoPrefs.authWhitelist(context) }

    AsyncFunction("setAuthWhitelist") { relays: List<String> ->
      KinkoPrefs.setAuthWhitelist(ready(), relays)
      KinkoPrefs.authWhitelist(context)
    }

    Function("relayHost") { text: String -> KinkoPrefs.relayHost(text) }

    /** PBKDF2-HMAC-SHA256 (200 000 rounds) of the app PIN, hex. */
    AsyncFunction("hashPin") { pin: String, saltHex: String ->
      val spec = javax.crypto.spec.PBEKeySpec(pin.toCharArray(), saltHex.hexToBytes(), 200_000, 256)
      javax.crypto.SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded.toHex()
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

    // ---------------------------------------------------------- wallets (NWC) and payment budgets

    AsyncFunction("getWallets") {
      ready()
      Nwc.wallets().map(::wallet)
    }

    Function("isNwcUri") { text: String -> Nwc.isUri(text) }

    /** Checks the link, asks the wallet what it can do, stores it encrypted. */
    AsyncFunction("addWallet") { uri: String, name: String ->
      ready()
      try { wallet(Nwc.add(uri, name)) } catch (e: Exception) { fail(e) }
    }

    AsyncFunction("refreshWallet") { id: String ->
      ready()
      try { wallet(Nwc.refresh(id)) } catch (e: Exception) { fail(e) }
    }

    AsyncFunction("renameWallet") { id: String, name: String ->
      ready()
      Nwc.rename(id, name)
    }

    AsyncFunction("deleteWallet") { id: String ->
      ready()
      Nwc.remove(id)
    }

    AsyncFunction("makeDefaultWallet") { id: String ->
      ready()
      Nwc.makeDefault(id)
    }

    /** Balance in sats (rounded down), asked from the wallet. */
    AsyncFunction("getWalletBalance") { id: String ->
      ready()
      val w = Nwc.wallet(id) ?: throw CodedException("ERR_KINKO", "Unknown wallet", null)
      try { (Nwc.balanceMsat(w) / 1000).toDouble() } catch (e: Exception) { fail(e) }
    }

    AsyncFunction("getBudget") { appId: String ->
      ready()
      val b = Store.budget(appId)
      mapOf(
        "perPayment" to (b?.perPayment ?: 0L).toDouble(),
        "perDay" to (b?.perDay ?: 0L).toDouble(),
        "spentToday" to Store.spentToday(appId).toDouble(),
      )
    }

    /** perDay 0: no budget, every payment asks. */
    AsyncFunction("setBudget") { appId: String, perPayment: Double, perDay: Double ->
      ready()
      Store.setBudget(appId, perPayment.toLong(), perDay.toLong())
    }

    // ---------------------------------------------------------- approval queue

    AsyncFunction("getPending") {
      ready()
      Session.pending().map(::request)
    }

    /** Opens the approval screen with the waiting NIP-46 requests (like the notification). */
    AsyncFunction("openPending") {
      val ctx = ready()
      ctx.startActivity(
        android.content.Intent(ctx, SignActivity::class.java)
          .setAction(SignActivity.ACTION_PENDING)
          .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK or android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP),
      )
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
        (options["budget"] as? Number)?.toLong() ?: 0L,
      )
    }

    AsyncFunction("reject") { ids: List<String>, options: Map<String, Any?> ->
      val ctx = ready()
      Session.reject(ctx, ids, options["remember"] as? String ?: "once", (options["until"] as? Number)?.toLong() ?: 0L)
    }
  }
}
