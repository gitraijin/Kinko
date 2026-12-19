package expo.modules.kinkosigner

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/** One NIP-55 request, from an intent or the content provider. */
data class SignRequest(
  val id: String,
  /** The client's own request id (NIP-55 "id" extra), echoed back. */
  val clientId: String?,
  val type: String,
  val content: String,
  /** The other party for encryption and decryption. */
  val pubkey: String?,
  /** Account the client asked for (hex), or null. */
  val currentUser: String?,
  /** Package name, or "web:<host>" for web apps without a calling package. */
  val appKey: String,
  val appName: String,
  val callingPackage: String?,
  /** get_public_key: the permissions the client asks for, NIP-55 JSON. */
  val permissions: String?,
  val returnType: String,
  val compressionType: String,
  val callbackUrl: String?,
  /** Set for NIP-46 requests: the answer goes back over the relays. */
  val bunker: BunkerMeta? = null,
  /** pay_invoice: the amount (msat) the app chose for an invoice without one. */
  val amountMsat: Long? = null,
  val receivedAt: Long = System.currentTimeMillis(),
) {
  val kind: Int by lazy {
    if (type != Signer.SIGN_EVENT) -1 else try { JSONObject(content).getInt("kind") } catch (e: Exception) { -1 }
  }
  val isWeb: Boolean get() = callingPackage == null && bunker == null

  /** pay_invoice: the decoded invoice, or null if it is not one. */
  val invoice: Bolt11.Invoice? by lazy {
    if (type != Signer.PAY_INVOICE) null else try { Bolt11.decode(content) } catch (e: Exception) { null }
  }

  /** pay_invoice: what this payment costs in sats (rounded up), or 0 if unknown. */
  val paySats: Long get() {
    val msat = invoice?.amountMsat ?: amountMsat ?: return 0
    return (msat + 999) / 1000
  }
}

data class SignOutput(val result: String, val event: String? = null)

enum class Decision { ALLOW, REJECT, ASK }

/**
 * Amber's logic: which requests run silently, which are refused and which
 * need the user, and the actual signing / encryption.
 */
object Signer {
  const val GET_PUBLIC_KEY = "get_public_key"
  const val SIGN_EVENT = "sign_event"
  const val NIP04_ENCRYPT = "nip04_encrypt"
  const val NIP04_DECRYPT = "nip04_decrypt"
  const val NIP44_ENCRYPT = "nip44_encrypt"
  const val NIP44_DECRYPT = "nip44_decrypt"
  const val DECRYPT_ZAP_EVENT = "decrypt_zap_event"
  /**
   * Kinko extension (no NIP yet): pay a BOLT11 invoice from the user's own
   * wallet over NWC (NIP-47). Same name and answer (the preimage) as NIP-47.
   */
  const val PAY_INVOICE = "pay_invoice"

  val TYPES = setOf(GET_PUBLIC_KEY, SIGN_EVENT, NIP04_ENCRYPT, NIP04_DECRYPT, NIP44_ENCRYPT, NIP44_DECRYPT, DECRYPT_ZAP_EVENT, PAY_INVOICE)

  /** Content provider authority suffix → request type. */
  val AUTHORITY_TYPES = mapOf(
    "GET_PUBLIC_KEY" to GET_PUBLIC_KEY,
    "SIGN_EVENT" to SIGN_EVENT,
    "NIP04_ENCRYPT" to NIP04_ENCRYPT,
    "NIP04_DECRYPT" to NIP04_DECRYPT,
    "NIP44_ENCRYPT" to NIP44_ENCRYPT,
    "NIP44_DECRYPT" to NIP44_DECRYPT,
    "DECRYPT_ZAP_EVENT" to DECRYPT_ZAP_EVENT,
    "PAY_INVOICE" to PAY_INVOICE,
  )

  /**
   * "Approve basic actions": event kinds an ordinary social client signs all
   * the time (notes, reactions, reposts, comments, zap requests, DMs, relay
   * and HTTP auth, Blossom uploads, app data, NIP-46). Everything that changes
   * the profile, the follow list, relay lists or deletes stays manual.
   */
  val BASIC_KINDS = setOf(1, 4, 6, 7, 13, 16, 1111, 9734, 22242, 24133, 24242, 27235, 30078)

  fun init(context: Context) {
    if (appContext == null) appContext = context.applicationContext
    Vault.init(context)
    Store.init(context)
    Nwc.init(context)
  }

  // Kill switch (like Amber's): every request is rejected while it is on.
  @Volatile private var kill: Boolean? = null

  fun killSwitch(context: Context): Boolean =
    kill ?: context.getSharedPreferences("kinko.settings", Context.MODE_PRIVATE).getBoolean("killSwitch", false).also { kill = it }

  fun setKillSwitch(context: Context, on: Boolean) {
    kill = on
    context.getSharedPreferences("kinko.settings", Context.MODE_PRIVATE).edit().putBoolean("killSwitch", on).apply()
  }

  private var appContext: Context? = null

  fun isBasic(type: String, kind: Int): Boolean = when (type) {
    GET_PUBLIC_KEY, NIP04_ENCRYPT, NIP04_DECRYPT, NIP44_ENCRYPT, NIP44_DECRYPT, DECRYPT_ZAP_EVENT -> true
    SIGN_EVENT -> kind in BASIC_KINDS
    else -> false
  }

  // ---------------------------------------------------------------- parsing

  fun fromIntent(context: Context, intent: Intent, callingPackage: String?): SignRequest {
    val data = intent.data ?: throw IllegalArgumentException("No data")
    require(data.scheme == "nostrsigner") { "Not a nostrsigner: intent" }
    // Web apps (no calling package) put everything into the URI query.
    val raw = intent.dataString!!.removePrefix("nostrsigner:")
    val webQuery = if (callingPackage == null && raw.contains('?')) Uri.parse("nostrsigner://x?" + raw.substringAfter('?')) else null
    val type = intent.getStringExtra("type") ?: webQuery?.getQueryParameter("type") ?: GET_PUBLIC_KEY
    require(type in TYPES) { "Unknown type $type" }
    // Apps put the content in as is (Uri.parse("nostrsigner:$json")); web apps encode it.
    val content = if (callingPackage == null) Uri.decode(if (webQuery != null) raw.substringBefore('?') else raw) else raw
    val callbackUrl = webQuery?.getQueryParameter("callbackUrl")
    val appKey = callingPackage ?: callbackUrl?.let { "web:" + (Uri.parse(it).host ?: "unknown") } ?: "web:unknown"
    return SignRequest(
      id = UUID.randomUUID().toString(),
      clientId = intent.getStringExtra("id"),
      type = type,
      content = content,
      pubkey = (intent.getStringExtra("pubkey") ?: webQuery?.getQueryParameter("pubkey"))?.let(::normalizeKey),
      currentUser = (intent.getStringExtra("current_user") ?: webQuery?.getQueryParameter("current_user"))?.let(::normalizeKey),
      appKey = appKey,
      appName = appName(context, appKey),
      callingPackage = callingPackage,
      permissions = intent.getStringExtra("permissions") ?: webQuery?.getQueryParameter("permissions"),
      returnType = webQuery?.getQueryParameter("returnType") ?: "signature",
      compressionType = webQuery?.getQueryParameter("compressionType") ?: "none",
      callbackUrl = callbackUrl,
      amountMsat = (intent.getStringExtra("amount") ?: webQuery?.getQueryParameter("amount"))?.toLongOrNull(),
    )
  }

  /** Projection: [content, pubkey, current_user]; for pay_invoice [invoice, amount msat, current_user]. */
  fun fromProvider(context: Context, type: String, callingPackage: String, projection: Array<out String>?): SignRequest? {
    val content = projection?.getOrNull(0) ?: return null
    val pay = type == PAY_INVOICE
    return SignRequest(
      id = UUID.randomUUID().toString(),
      clientId = null,
      type = type,
      content = content,
      amountMsat = if (pay) projection.getOrNull(1)?.toLongOrNull() else null,
      pubkey = if (pay) null else projection.getOrNull(1)?.takeIf { it.isNotBlank() }?.let(::normalizeKey),
      currentUser = projection.getOrNull(2)?.takeIf { it.isNotBlank() }?.let(::normalizeKey),
      appKey = callingPackage,
      appName = appName(context, callingPackage),
      callingPackage = callingPackage,
      permissions = null,
      returnType = "signature",
      compressionType = "none",
      callbackUrl = null,
    )
  }

  private fun normalizeKey(value: String): String? = try { NostrCrypto.parsePublicKey(value) } catch (e: Exception) { null }

  fun appName(context: Context, appKey: String): String {
    if (appKey.startsWith("web:")) return appKey.removePrefix("web:")
    if (appKey.startsWith("nip46:")) return Store.appsFor(appKey).firstOrNull()?.name ?: "NIP-46"
    return try {
      val pm = context.packageManager
      pm.getApplicationLabel(pm.getApplicationInfo(appKey, 0)).toString()
    } catch (e: PackageManager.NameNotFoundException) {
      appKey
    }
  }

  /** get_public_key: [{type, kind?}] from the client's "permissions" JSON. */
  fun requestedPermissions(json: String?): List<Pair<String, Int>> {
    if (json.isNullOrBlank()) return emptyList()
    return try {
      val arr = JSONArray(json)
      (0 until arr.length()).mapNotNull { i ->
        val o = arr.getJSONObject(i)
        val type = o.optString("type")
        // Payments are never granted up front: they go by the app's budget.
        if (type !in TYPES || type == GET_PUBLIC_KEY || type == PAY_INVOICE) null else type to (if (o.has("kind")) o.optInt("kind", -1) else -1)
      }.distinct()
    } catch (e: Exception) {
      emptyList()
    }
  }

  // ---------------------------------------------------------------- decisions

  /**
   * The account a request signs with: the one the client named, else the one
   * this app is connected with, else (only to connect) the default account.
   */
  fun account(req: SignRequest): Vault.Account? {
    req.currentUser?.let { return Vault.account(it) }
    val connected = Store.appsFor(req.appKey).firstOrNull()
    if (connected != null) return Vault.account(connected.pubkey)
    return if (req.type == GET_PUBLIC_KEY) Vault.accounts().firstOrNull() else null
  }

  /**
   * A login on the approval screen where the app named no account and there are
   * several to choose from: always ask, also when the app is connected already.
   * Otherwise it could never add a second account (the first one came back at once).
   */
  fun asksAccount(req: SignRequest): Boolean =
    req.type == GET_PUBLIC_KEY && req.currentUser == null && req.bunker == null &&
      appContext?.let(::killSwitch) != true && Vault.accounts().size > 1

  fun decide(req: SignRequest): Decision {
    if (appContext?.let(::killSwitch) == true) return Decision.REJECT
    // Payments only for apps that are connected already; others hear "no" at once.
    val unknown = if (isRenew(req) || req.type == PAY_INVOICE) Decision.REJECT else Decision.ASK
    val account = account(req) ?: return unknown
    val app = Store.app(Store.appId(req.appKey, account.pubkey)) ?: return unknown
    if (req.type == GET_PUBLIC_KEY) return Decision.ALLOW
    if (req.type == PAY_INVOICE) return decidePayment(req, app.id)
    val rule = Store.permission(app.id, req.type, req.kind, scope(req)?.first ?: "")
    // Kinko Gate session checks never ask: they hold while the time chosen for that
    // service runs, and are refused once it ran out or was ended.
    if (isRenew(req)) return if (rule?.allow == true) Decision.ALLOW else Decision.REJECT
    rule?.let { return if (it.allow) Decision.ALLOW else Decision.REJECT }
    // Relay logins (NIP-42) for relays the user trusts: signed for every app.
    if (req.type == SIGN_EVENT && req.kind == 22242 && appContext?.let { KinkoPrefs.isWhitelistedAuth(it, req.content) } == true) return Decision.ALLOW
    if (app.policy == "basic" && isBasic(req.type, req.kind)) return Decision.ALLOW
    return Decision.ASK
  }

  /**
   * Payments: refused at once when there is nothing to pay with (the app can
   * fall back to its own wallet) or a rule says no; paid without asking only
   * inside the app's budget; everything else asks. "Basic actions" never pay.
   */
  private fun decidePayment(req: SignRequest, appId: String): Decision {
    if (Nwc.defaultWallet() == null) return Decision.REJECT
    val invoice = req.invoice ?: return Decision.REJECT
    if (invoice.expired()) return Decision.REJECT
    if (Store.permission(appId, PAY_INVOICE, -1)?.allow == false) return Decision.REJECT
    if (invoice.amountMsat == null) return Decision.ASK
    return if (Store.withinBudget(appId, req.paySats)) Decision.ALLOW else Decision.ASK
  }

  /** What the log says for a request refused without asking. */
  fun rejectDetail(req: SignRequest): String = when {
    req.type == PAY_INVOICE -> listOf(detail(req).takeIf { req.invoice != null }, payRejectReason(req).removePrefix("rejected").removePrefix(": ")).filter { !it.isNullOrEmpty() }.joinToString(" · ")
    isRenew(req) -> detail(req)
    else -> ""
  }

  /** Why a payment was refused without asking, so the app can fall back to its own wallet. */
  fun payRejectReason(req: SignRequest): String = when {
    appContext?.let(::killSwitch) == true -> "rejected"
    Nwc.defaultWallet() == null -> "rejected: no wallet"
    req.invoice == null -> "rejected: not a lightning invoice"
    req.invoice?.expired() == true -> "rejected: invoice expired"
    else -> "rejected"
  }

  // ---------------------------------------------------------------- execution

  fun execute(req: SignRequest, account: Vault.Account): SignOutput {
    val secret = account.secret
    fun other() = requireNotNull(req.pubkey) { "Missing pubkey" }
    return when (req.type) {
      GET_PUBLIC_KEY -> SignOutput(account.pubkey)
      SIGN_EVENT -> NostrCrypto.signEvent(withGateExpiry(req, account), secret).let { SignOutput(it.sig, it.json) }
      NIP04_ENCRYPT -> SignOutput(NostrCrypto.nip04Encrypt(req.content, secret, other()))
      NIP04_DECRYPT -> SignOutput(NostrCrypto.nip04Decrypt(req.content, secret, other()))
      NIP44_ENCRYPT -> SignOutput(NostrCrypto.nip44Encrypt(req.content, secret, other()))
      NIP44_DECRYPT -> SignOutput(NostrCrypto.nip44Decrypt(req.content, secret, other()))
      DECRYPT_ZAP_EVENT -> SignOutput(NostrCrypto.decryptZapEvent(req.content, secret))
      PAY_INVOICE -> {
        val wallet = Nwc.defaultWallet() ?: throw IllegalStateException("No wallet in Kinko")
        val invoice = req.invoice ?: throw IllegalArgumentException("Not a Lightning invoice")
        val sats = req.paySats
        require(sats > 0) { "The payment has no amount" }
        val preimage = Nwc.pay(wallet, req.content, if (invoice.amountMsat == null) req.amountMsat else null)
        Store.addSpend(Store.appId(req.appKey, account.pubkey), sats)
        SignOutput(preimage)
      }
      else -> throw IllegalArgumentException("Unknown type ${req.type}")
    }
  }

  /**
   * A Kinko Gate approval (kind 21027 with a "gate" tag) is about one target:
   * ("login:<host>", "Grafana · monitor01") or ("ssh:<machine>:<login>",
   * "SSH raider@mgmt01"). Remembered choices hold for that target only.
   */
  fun scope(req: SignRequest): Pair<String, String>? {
    if (req.type != SIGN_EVENT || req.kind != 21027) return null
    return try {
      val tags = JSONObject(req.content).optJSONArray("tags") ?: return null
      val map = HashMap<String, String>()
      for (i in 0 until tags.length()) tags.optJSONArray(i)?.let { if (it.length() > 1 && it.optString(0) !in map) map[it.optString(0)] = it.optString(1) }
      if (map["gate"].isNullOrEmpty()) return null
      val target = map["target"].orEmpty()
      val machine = map["machine"].orEmpty()
      if (map["action"] == "ssh") {
        val login = map["login"].orEmpty()
        "ssh:${machine.ifEmpty { target }}:$login" to "SSH $login@${machine.ifEmpty { target }}"
      } else {
        "login:$target" to listOf(map["service"].orEmpty().ifEmpty { target }, machine).filter { it.isNotEmpty() }.joinToString(" · ")
      }
    } catch (e: Exception) { null }
  }

  /** A Kinko Gate session check ("is the login still allowed?"), not a new login. */
  fun isRenew(req: SignRequest): Boolean = scope(req) != null && tag(req, "action") == "renew"

  private fun tag(req: SignRequest, name: String): String? = try {
    val tags = JSONObject(req.content).optJSONArray("tags")
    (0 until (tags?.length() ?: 0)).mapNotNull { tags!!.optJSONArray(it) }.firstOrNull { it.length() > 1 && it.optString(0) == name }?.optString(1)
  } catch (e: Exception) { null }

  /**
   * A Kinko Gate approval under a timed rule ("allow for 1 hour") tells the gate
   * when that time ends: ["expires", "<unix seconds>"] appended to the tags. The
   * gate ends the browser session then, and asks again to learn about "+1 h".
   */
  private fun withGateExpiry(req: SignRequest, account: Vault.Account): String {
    val scope = scope(req)?.first ?: return req.content
    val app = Store.app(Store.appId(req.appKey, account.pubkey)) ?: return req.content
    val rule = Store.permission(app.id, req.type, req.kind, scope) ?: return req.content
    if (!rule.allow || rule.until <= 0L || rule.scope != scope) return req.content
    return try {
      val ev = JSONObject(req.content)
      val tags = ev.optJSONArray("tags") ?: JSONArray()
      tags.put(JSONArray().put("expires").put((rule.until / 1000).toString()))
      ev.put("tags", tags).toString()
    } catch (e: Exception) { req.content }
  }

  /** Short text for the log: the event content, the payment, or nothing. */
  fun detail(req: SignRequest): String = when (req.type) {
    SIGN_EVENT -> try { JSONObject(req.content).optString("content").take(120) } catch (e: Exception) { "" }
    PAY_INVOICE -> listOfNotNull("${req.paySats} sats", req.invoice?.description?.takeIf { it.isNotBlank() }?.take(100)).joinToString(" · ")
    else -> ""
  }
}
