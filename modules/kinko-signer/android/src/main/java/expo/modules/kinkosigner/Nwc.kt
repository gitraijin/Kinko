package expo.modules.kinkosigner

import android.content.Context
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLDecoder
import java.security.SecureRandom
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** An error the wallet sent back (NIP-47 error code), or a transport problem. */
class NwcException(val code: String, message: String) : Exception(message)

/**
 * Nostr Wallet Connect (NIP-47), client side. Kinko keeps the connection
 * strings of the user's own wallets (never any money) and pays invoices for
 * apps that ask through the signer ("pay_invoice"). The strings are encrypted
 * with the vault's Keystore key and never go to JavaScript.
 */
object Nwc {
  data class Connection(val pubkey: String, val relays: List<String>, val secret: ByteArray, val lud16: String?)

  data class Wallet(
    val id: String,
    val name: String,
    val pubkey: String,
    val relays: List<String>,
    val secret: ByteArray,
    val lud16: String?,
    /** The wallet service speaks NIP-44 (else NIP-04). */
    val nip44: Boolean,
    /** Methods from the wallet's info event (13194); empty if it was not reachable. */
    val methods: List<String>,
    val createdAt: Long,
  ) {
    val clientPubkey: String get() = NostrCrypto.publicKey(secret)
  }

  const val INFO_KIND = 13194
  const val REQUEST_KIND = 23194
  const val RESPONSE_KIND = 23195
  private const val ENTRY = "nwc"

  private var app: Context? = null
  private var cache: MutableList<Wallet>? = null
  private val random = SecureRandom()

  fun init(context: Context) {
    if (app == null) app = context.applicationContext
  }

  // ---------------------------------------------------------------- parsing

  fun isUri(text: String): Boolean {
    val t = text.trim().lowercase()
    return t.startsWith("nostr+walletconnect://") || t.startsWith("nostrwalletconnect://")
  }

  /** nostr+walletconnect://<wallet pubkey>?relay=wss://…&secret=<hex>[&lud16=…] */
  fun parse(uri: String): Connection {
    val text = uri.trim()
    require(isUri(text)) { "Not a nostr+walletconnect:// link" }
    val body = text.substringAfter("://")
    val pubkey = body.substringBefore('?').substringBefore('/').lowercase()
    require(pubkey.length == 64 && pubkey.all { it in "0123456789abcdef" }) { "The link has no valid wallet key" }
    val params = body.substringAfter('?', "").split('&').filter { it.contains('=') }.map {
      URLDecoder.decode(it.substringBefore('='), "UTF-8") to URLDecoder.decode(it.substringAfter('='), "UTF-8")
    }
    val relays = params.filter { it.first == "relay" }.mapNotNull { normalizeRelay(it.second) }.distinct()
    require(relays.isNotEmpty()) { "The link names no relay" }
    val secretHex = params.firstOrNull { it.first == "secret" }?.second?.lowercase()
    require(secretHex != null && secretHex.length == 64 && secretHex.all { it in "0123456789abcdef" }) { "The link has no valid secret" }
    val secret = secretHex.hexToBytes()
    require(NostrCrypto.isValidSecret(secret)) { "The link has no valid secret" }
    return Connection(pubkey, relays, secret, params.firstOrNull { it.first == "lud16" }?.second?.takeIf { it.isNotBlank() })
  }

  // ---------------------------------------------------------------- storage

  @Synchronized
  fun wallets(): List<Wallet> {
    cache?.let { return it }
    val list = load()
    cache = list
    return list
  }

  @Synchronized fun wallet(id: String): Wallet? = wallets().firstOrNull { it.id == id }

  /** The first wallet pays. */
  @Synchronized fun defaultWallet(): Wallet? = wallets().firstOrNull()

  /** Adds a connection; asks the wallet (info event) which methods and encryption it has. */
  fun add(uri: String, name: String): Wallet {
    val c = parse(uri)
    synchronized(this) {
      if (wallets().any { it.pubkey == c.pubkey && it.secret.contentEquals(c.secret) }) throw IllegalStateException("This wallet connection is already in Kinko")
    }
    val info = try { info(c.pubkey, c.relays) } catch (e: Exception) { null }
    val wallet = Wallet(
      id = ByteArray(8).also(random::nextBytes).toHex(),
      name = name.ifBlank { c.lud16 ?: "Wallet" }.take(60),
      pubkey = c.pubkey,
      relays = c.relays,
      secret = c.secret,
      lud16 = c.lud16,
      nip44 = info?.second?.contains("nip44_v2") == true,
      methods = info?.first.orEmpty(),
      createdAt = System.currentTimeMillis(),
    )
    synchronized(this) {
      val list = wallets().toMutableList()
      list.add(wallet)
      save(list)
    }
    return wallet
  }

  /** Adds a wallet as it was (from a backup); skipped if it is already here. */
  @Synchronized
  fun restore(w: Wallet): Boolean {
    if (wallets().any { it.pubkey == w.pubkey && it.secret.contentEquals(w.secret) }) return false
    save(wallets().toMutableList().apply { add(w) })
    return true
  }

  @Synchronized
  fun rename(id: String, name: String) = save(wallets().map { if (it.id == id) it.copy(name = name.take(60)) else it }.toMutableList())

  @Synchronized
  fun remove(id: String) = save(wallets().filter { it.id != id }.toMutableList())

  @Synchronized
  fun makeDefault(id: String) {
    val list = wallets().toMutableList()
    val i = list.indexOfFirst { it.id == id }
    if (i <= 0) return
    list.add(0, list.removeAt(i))
    save(list)
  }

  /** Asks the wallet again for its methods and encryption. */
  fun refresh(id: String): Wallet {
    val w = wallet(id) ?: throw IllegalArgumentException("Unknown wallet")
    val info = info(w.pubkey, w.relays) ?: throw NwcException("NOT_FOUND", "The wallet did not answer")
    val updated = w.copy(nip44 = "nip44_v2" in info.second, methods = info.first)
    synchronized(this) { save(wallets().map { if (it.id == id) updated else it }.toMutableList()) }
    return updated
  }

  private fun save(list: MutableList<Wallet>) {
    val json = JSONArray()
    for (w in list) json.put(toJson(w).put("secret", w.secret.toHex()))
    Vault.writeSealed(ENTRY, json.toString())
    cache = list
  }

  private fun load(): MutableList<Wallet> {
    val text = try { Vault.readSealed(ENTRY) } catch (e: Exception) { null } ?: return mutableListOf()
    val json = JSONArray(text)
    return (0 until json.length()).map { fromJson(json.getJSONObject(it), json.getJSONObject(it).getString("secret").hexToBytes()) }.toMutableList()
  }

  /** Everything except the secret. */
  fun toJson(w: Wallet): JSONObject = JSONObject()
    .put("id", w.id)
    .put("name", w.name)
    .put("pubkey", w.pubkey)
    .put("relays", JSONArray(w.relays))
    .put("lud16", w.lud16 ?: "")
    .put("nip44", w.nip44)
    .put("methods", JSONArray(w.methods))
    .put("createdAt", w.createdAt)

  fun fromJson(o: JSONObject, secret: ByteArray): Wallet {
    val r = o.optJSONArray("relays") ?: JSONArray()
    val m = o.optJSONArray("methods") ?: JSONArray()
    return Wallet(
      o.getString("id"), o.getString("name"), o.getString("pubkey"),
      (0 until r.length()).map { r.getString(it) }, secret,
      o.optString("lud16").ifEmpty { null }, o.optBoolean("nip44"),
      (0 until m.length()).map { m.getString(it) }, o.optLong("createdAt"),
    )
  }

  // ---------------------------------------------------------------- requests

  /** Pays a BOLT11 invoice; returns the preimage. amountMsat only for invoices without an amount. */
  fun pay(w: Wallet, invoice: String, amountMsat: Long?): String {
    val params = JSONObject().put("invoice", invoice.trim().removePrefix("lightning:"))
    if (amountMsat != null && amountMsat > 0) params.put("amount", amountMsat)
    val result = request(w, "pay_invoice", params, 90_000)
    return result.optString("preimage").ifEmpty { throw NwcException("OTHER", "The wallet sent no preimage") }
  }

  fun balanceMsat(w: Wallet): Long = request(w, "get_balance", JSONObject(), 20_000).getLong("balance")

  /** Sends one request and waits for the wallet's answer; returns "result" or throws. */
  fun request(w: Wallet, method: String, params: JSONObject, timeoutMs: Long): JSONObject {
    val payload = JSONObject().put("method", method).put("params", params).toString()
    val content = if (w.nip44) NostrCrypto.nip44Encrypt(payload, w.secret, w.pubkey) else NostrCrypto.nip04Encrypt(payload, w.secret, w.pubkey)
    val tags = JSONArray()
      .put(JSONArray().put("p").put(w.pubkey))
      .put(JSONArray().put("expiration").put((System.currentTimeMillis() / 1000 + timeoutMs / 1000).toString()))
    if (w.nip44) tags.put(JSONArray().put("encryption").put("nip44_v2"))
    val signed = NostrCrypto.signEvent(JSONObject().put("kind", REQUEST_KIND).put("content", content).put("tags", tags).toString(), w.secret)
    val filter = JSONObject()
      .put("kinds", JSONArray().put(RESPONSE_KIND))
      .put("authors", JSONArray().put(w.pubkey))
      .put("#e", JSONArray().put(signed.id))
    val event = OneShot(w.relays, w.secret, filter, signed.json, proxy()).await(timeoutMs)
      ?: throw NwcException("TIMEOUT", "The wallet did not answer in time")
    val text = event.getString("content")
    val plain = if (text.contains("?iv=")) NostrCrypto.nip04Decrypt(text, w.secret, w.pubkey) else NostrCrypto.nip44Decrypt(text, w.secret, w.pubkey)
    val reply = JSONObject(plain)
    val error = reply.optJSONObject("error")
    if (error != null) throw NwcException(error.optString("code", "OTHER"), error.optString("message").ifEmpty { error.optString("code", "Wallet error") })
    return reply.optJSONObject("result") ?: JSONObject()
  }

  /** The wallet's info event: (methods, encryption schemes), or null if none came. */
  fun info(pubkey: String, relays: List<String>): Pair<List<String>, List<String>>? {
    val filter = JSONObject().put("kinds", JSONArray().put(INFO_KIND)).put("authors", JSONArray().put(pubkey)).put("limit", 1)
    val ev = OneShot(relays, null, filter, null, proxy()).await(12_000) ?: return null
    val methods = ev.optString("content").split(' ', ',').map { it.trim() }.filter { it.isNotEmpty() }
    var enc = listOf("nip04")
    val tags = ev.optJSONArray("tags") ?: JSONArray()
    for (i in 0 until tags.length()) {
      val t = tags.optJSONArray(i) ?: continue
      if (t.optString(0) == "encryption") enc = t.optString(1).split(' ').filter { it.isNotEmpty() }
    }
    return methods to enc
  }

  private fun proxy(): java.net.Proxy = app?.let(KinkoPrefs::proxy) ?: java.net.Proxy.NO_PROXY

  /**
   * One request over short-lived connections to every relay of the wallet:
   * subscribe, publish (after a NIP-42 login if the relay asks), and wait for
   * the first matching event with a valid signature. Closes everything after.
   */
  class OneShot(
    private val relays: List<String>,
    private val authSecret: ByteArray?,
    private val filter: JSONObject,
    private val event: String?,
    proxy: java.net.Proxy,
  ) {
    private val client = OkHttpClient.Builder()
      .proxy(proxy)
      .readTimeout(0, TimeUnit.MILLISECONDS)
      .connectTimeout(if (proxy.type() == java.net.Proxy.Type.SOCKS) 60 else 15, TimeUnit.SECONDS)
      .build()
    private val latch = CountDownLatch(1)
    @Volatile private var found: JSONObject? = null
    @Volatile private var eoseLeft = relays.size
    private val sockets = mutableListOf<WebSocket>()
    private val author = filter.optJSONArray("authors")?.optString(0)
    private val wantE = filter.optJSONArray("#e")?.optString(0)

    private fun hasTag(ev: JSONObject, name: String, value: String): Boolean {
      val tags = ev.optJSONArray("tags") ?: return false
      return (0 until tags.length()).any { tags.optJSONArray(it)?.let { t -> t.optString(0) == name && t.optString(1) == value } == true }
    }

    fun await(timeoutMs: Long): JSONObject? {
      for (url in relays) synchronized(sockets) { sockets.add(client.newWebSocket(Request.Builder().url(url).build(), Listener())) }
      try {
        latch.await(timeoutMs, TimeUnit.MILLISECONDS)
      } finally {
        synchronized(sockets) { sockets.forEach { it.close(1000, null) } }
        client.dispatcher.executorService.shutdown()
      }
      return found
    }

    private inner class Listener : WebSocketListener() {
      private fun start(ws: WebSocket) {
        ws.send(JSONArray().put("REQ").put("kinko-nwc").put(filter).toString())
        event?.let { ws.send("[\"EVENT\",$it]") }
      }

      override fun onOpen(webSocket: WebSocket, response: Response) = start(webSocket)

      override fun onMessage(webSocket: WebSocket, text: String) {
        try {
          val msg = JSONArray(text)
          when (msg.optString(0)) {
            "EVENT" -> {
              val ev = msg.getJSONObject(2)
              if (author != null && ev.optString("pubkey") != author) return
              // An answer must name our request (a relay could replay an older one).
              if (wantE != null && !hasTag(ev, "e", wantE)) return
              if (!NostrCrypto.verifyEvent(ev.toString())) return
              found = ev
              latch.countDown()
            }
            // A read without a request (the info event): stop once every relay is done.
            "EOSE" -> if (event == null) {
              eoseLeft--
              if (eoseLeft <= 0) latch.countDown()
            }
            "AUTH" -> {
              val secret = authSecret ?: return
              val tags = JSONArray()
                .put(JSONArray().put("relay").put(webSocket.request().url.toString().replaceFirst("https://", "wss://").replaceFirst("http://", "ws://")))
                .put(JSONArray().put("challenge").put(msg.getString(1)))
              val auth = NostrCrypto.signEvent(JSONObject().put("kind", 22242).put("content", "").put("tags", tags).toString(), secret).json
              webSocket.send("[\"AUTH\",$auth]")
            }
            // The relay wanted a login first: send it all again once logged in.
            "OK" -> if (!msg.optBoolean(2, true) && msg.optString(3).startsWith("auth-required") && authSecret != null) {
              Thread.sleep(500)
              start(webSocket)
            }
            "CLOSED" -> if (msg.optString(2).startsWith("auth-required") && authSecret != null) {
              Thread.sleep(500)
              webSocket.send(JSONArray().put("REQ").put("kinko-nwc").put(filter).toString())
            }
          }
        } catch (e: Exception) {
          // ignore malformed relay messages
        }
      }

      override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
        if (event == null) {
          eoseLeft--
          if (eoseLeft <= 0) latch.countDown()
        }
      }
    }
  }
}
