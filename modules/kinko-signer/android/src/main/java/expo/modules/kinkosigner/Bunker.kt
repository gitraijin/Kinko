package expo.modules.kinkosigner

import android.content.Context
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.SecureRandom
import java.util.UUID
import java.util.concurrent.Executors

/** Where a NIP-46 request came from, to send the answer back. */
data class BunkerMeta(val client: String, val account: String, val rpcId: String, val nip04: Boolean, val relays: List<String>)

/**
 * NIP-46 remote signer ("bunker"). Apps connect with a bunker:// link Kinko
 * made (one-time secret) or Kinko pairs with their nostrconnect:// link.
 * Requests arrive as kind 24133 events, NIP-44 (or old NIP-04) encrypted, and
 * go through the same rules as NIP-55: allowed ones are answered at once,
 * refused ones get an error, the rest wait for the user (notification).
 * The account key itself is the remote signer key.
 */
object Bunker : RelayPool.Listener {
  data class Invite(val secret: String, val pubkey: String, val name: String, val policy: String, val createdAt: Long)
  data class Client(val client: String, val pubkey: String, val relays: List<String>, val nip04: Boolean)

  val DEFAULT_RELAYS = listOf("wss://relay.raijinhub.com", "wss://relay.primal.net", "wss://relay.damus.io")
  const val KIND = 24133

  private lateinit var app: Context
  private val random = SecureRandom()
  private val executor = Executors.newSingleThreadExecutor()
  /** Payments wait for the wallet (seconds): never on the bunker's own thread. */
  private val payExecutor = Executors.newCachedThreadPool()
  private val seen = object : LinkedHashMap<String, Boolean>(512, 0.75f, false) {
    override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Boolean>?) = size > 1000
  }

  private var loaded = false
  private var enabled = false
  private var relays: MutableList<String> = DEFAULT_RELAYS.toMutableList()
  private val invites = mutableListOf<Invite>()
  private val clients = mutableListOf<Client>()
  @Volatile private var pool: RelayPool? = null
  /** Events sent before the service had started its relay pool (first pairing). */
  private val waiting = mutableListOf<Pair<List<String>, String>>()

  /** Module (JS event) and service (notification) want to know about changes. */
  @Volatile var statusListener: (() -> Unit)? = null
  @Volatile var serviceListener: (() -> Unit)? = null

  fun init(context: Context) {
    if (!::app.isInitialized) app = context.applicationContext
    Signer.init(context)
    synchronized(this) { if (!loaded) load() }
  }

  // ---------------------------------------------------------------- config

  @Synchronized fun isEnabled() = enabled
  @Synchronized fun relays(): List<String> = relays.toList()
  @Synchronized fun invites(): List<Invite> = invites.toList()
  @Synchronized fun client(client: String, account: String) = clients.firstOrNull { it.client == client && it.pubkey == account }
  @Synchronized fun clientFor(appKey: String, account: String) = client(appKey.removePrefix("nip46:"), account)
  val running: Boolean get() = pool != null

  /** Something to serve: the service only makes sense with clients or open invites. */
  @Synchronized fun hasWork() = clients.isNotEmpty() || invites.isNotEmpty()

  @Synchronized
  fun setEnabled(on: Boolean) {
    enabled = on
    save()
  }

  @Synchronized
  fun setRelays(list: List<String>) {
    relays = list.mapNotNull(::normalizeRelay).distinct().toMutableList().ifEmpty { DEFAULT_RELAYS.toMutableList() }
    save()
    refresh()
  }

  /** A new bunker:// link for `account` with a one-time secret. */
  fun createInvite(account: String, name: String, policy: String): String {
    val invite = Invite(randomHex(16), account, name.ifBlank { "Bunker" }, policy, System.currentTimeMillis())
    synchronized(this) {
      invites.add(invite)
      save()
    }
    refresh()
    return inviteUri(invite)
  }

  @Synchronized
  fun inviteUri(invite: Invite): String =
    "bunker://${invite.pubkey}?" + relays.joinToString("&") { "relay=" + Uri.encode(it) } + "&secret=${invite.secret}"

  @Synchronized
  fun deleteInvite(secret: String) {
    invites.removeAll { it.secret == secret }
    save()
  }

  @Synchronized
  fun removeClient(appKey: String, account: String) {
    clients.removeAll { "nip46:${it.client}" == appKey && it.pubkey == account }
    save()
  }

  @Synchronized
  fun removeAccount(account: String) {
    clients.removeAll { it.pubkey == account }
    invites.removeAll { it.pubkey == account }
    save()
  }

  // ---------------------------------------------------------------- backup

  /** NIP-46 apps (their client keys and relays) and the bunker relays. */
  @Synchronized
  fun backup(): JSONObject = JSONObject()
    .put("relays", JSONArray(relays))
    .put("clients", JSONArray().apply {
      clients.forEach { put(JSONObject().put("client", it.client).put("pubkey", it.pubkey).put("relays", JSONArray(it.relays)).put("nip04", it.nip04)) }
    })

  /** NIP-46 apps back from a backup, for accounts in `accounts`; the bunker starts if there are any. */
  fun restore(json: JSONObject, accounts: Set<String>) {
    var added = false
    synchronized(this) {
      val list = json.optJSONArray("clients") ?: JSONArray()
      for (i in 0 until list.length()) {
        val o = list.getJSONObject(i)
        val client = o.getString("client")
        val pubkey = o.getString("pubkey")
        if (pubkey !in accounts || clients.any { it.client == client && it.pubkey == pubkey }) continue
        val r = o.optJSONArray("relays") ?: JSONArray()
        clients.add(Client(client, pubkey, (0 until r.length()).map { r.getString(it) }, o.optBoolean("nip04")))
        added = true
      }
      save()
    }
    if (added) {
      ensureRunning()
      refresh()
    }
  }

  // ---------------------------------------------------------------- nostrconnect://

  data class ConnectInfo(val client: String, val relays: List<String>, val secret: String?, val name: String?, val url: String?, val perms: List<Pair<String, Int>>)

  fun parseNostrConnect(uri: String): ConnectInfo {
    val text = uri.trim()
    require(text.startsWith("nostrconnect://")) { "Not a nostrconnect:// link" }
    val client = NostrCrypto.parsePublicKey(text.removePrefix("nostrconnect://").substringBefore('?').substringBefore('/'))
    val q = Uri.parse("http://x/?" + text.substringAfter('?', ""))
    val relayList = q.getQueryParameters("relay").mapNotNull(::normalizeRelay).distinct()
    require(relayList.isNotEmpty()) { "The link names no relay" }
    val perms = (q.getQueryParameter("perms") ?: "").split(',').mapNotNull { p ->
      val parts = p.trim().split(':')
      val type = parts[0]
      if (type !in Signer.TYPES || type == Signer.GET_PUBLIC_KEY || type == Signer.PAY_INVOICE) null
      else type to (parts.getOrNull(1)?.toIntOrNull() ?: -1)
    }.distinct()
    return ConnectInfo(client, relayList, q.getQueryParameter("secret"), q.getQueryParameter("name"), q.getQueryParameter("url"), perms)
  }

  private fun displayName(info: ConnectInfo) =
    info.name?.takeIf { it.isNotBlank() } ?: info.url?.let { Uri.parse(it).host } ?: "NIP-46"

  /**
   * The app's earlier NIP-46 connections: the same client key, or the same app
   * name (websites make a new client key after every logout). Newest first.
   */
  fun previousFor(info: ConnectInfo): List<Store.App> {
    val name = displayName(info)
    val accounts = Vault.accounts().map { it.pubkey }.toSet()
    return Store.apps()
      .filter { it.key.startsWith("nip46:") && it.pubkey in accounts && (it.key == "nip46:${info.client}" || it.name == name) }
      .sortedWith(compareByDescending<Store.App> { it.key == "nip46:${info.client}" }.thenByDescending { it.lastUsed })
  }

  /** The user approved a nostrconnect:// link: connect the app and tell it. */
  fun pairNostrConnect(uri: String, account: String, policy: String, grants: List<Pair<String, Int>>): String {
    val info = parseNostrConnect(uri)
    val acc = Vault.account(account) ?: throw IllegalArgumentException("Unknown account")
    val name = displayName(info)
    val key = "nip46:${info.client}"
    // Same app, same account, old client key: carry rules and log over, drop the dead client.
    val earlier = previousFor(info).filter { it.pubkey == account && it.key != key }
    earlier.firstOrNull()?.takeIf { Store.app(Store.appId(key, account)) == null }?.let { Store.rekey(it.id, key) }
    for (old in earlier) Store.app(old.id)?.let { Store.removeApp(it.id) }
    synchronized(this) {
      val dead = earlier.map { it.key.removePrefix("nip46:") }.toSet()
      clients.removeAll { it.pubkey == account && (it.client == info.client || it.client in dead) }
      clients.add(Client(info.client, account, info.relays, false))
      save()
    }
    val appRecord = Store.connect(key, account, name, policy)
    // Kinko Gate approvals (21027) always ask: they are remembered per service only.
    for ((type, kind) in grants) if (kind != 21027) Store.setPermission(appRecord.id, type, kind, true, 0)
    Store.log(appRecord.id, Signer.GET_PUBLIC_KEY, -1, "approved", "nostrconnect")
    ensureRunning()
    refresh()
    // The connect "response" carries the app's secret back (or "ack" without one).
    send(acc, info.client, info.relays, false, JSONObject().put("id", randomHex(8)).put("result", info.secret ?: "ack"))
    return appRecord.id
  }

  // ---------------------------------------------------------------- service side

  fun start() {
    if (pool != null) return
    val p = RelayPool(this, KinkoPrefs.proxy(app))
    pool = p
    refresh()
    val queued = synchronized(waiting) { waiting.toList().also { waiting.clear() } }
    for ((targets, event) in queued) p.publish(targets, event)
  }

  fun stop() {
    pool?.stop()
    pool = null
    onChange()
  }

  fun reconnect() = pool?.reconnectAll()

  /** A new pool with the current proxy (Tor switched on or off). */
  fun restartPool() {
    if (pool == null) return
    pool?.stop()
    pool = null
    start()
  }

  fun ensureRunning() {
    synchronized(this) {
      if (!enabled) {
        enabled = true
        save()
      }
    }
    BunkerService.start(app)
  }

  fun refresh() {
    val p = pool ?: return
    val urls: Set<String>
    val pubkeys: List<String>
    synchronized(this) {
      urls = (relays + clients.flatMap { it.relays }).mapNotNull(::normalizeRelay).toSet()
      pubkeys = (clients.map { it.pubkey } + invites.map { it.pubkey }).distinct()
    }
    val filter = JSONObject()
      .put("kinds", JSONArray().put(KIND))
      .put("#p", JSONArray(pubkeys.ifEmpty { Vault.accounts().map { it.pubkey } }))
      .put("since", System.currentTimeMillis() / 1000 - 60)
    p.update(urls, filter.toString())
  }

  fun stats(): List<RelayPool.Stats> = pool?.stats().orEmpty()

  override fun onChange() {
    statusListener?.invoke()
    serviceListener?.invoke()
  }

  override fun onAuth(relay: String, challenge: String) {
    executor.execute {
      // Log in (NIP-42) with every account that has an app on this relay, not just the
      // first app's account: a private relay may admit only the account paired there.
      val url = normalizeRelay(relay)
      val pubkeys = synchronized(this) {
        val onRelay = clients.filter { c -> c.relays.any { normalizeRelay(it) == url } }.map { it.pubkey }
        // Open invites wait on the bunker relays. Accounts without an app here stay unnamed.
        val bunker = if (relays.any { normalizeRelay(it) == url }) invites.map { it.pubkey } else emptyList()
        (onRelay + bunker).distinct().ifEmpty { listOfNotNull(clients.firstOrNull()?.pubkey ?: invites.firstOrNull()?.pubkey) }
      }
      val accounts = pubkeys.mapNotNull(Vault::account).ifEmpty { listOfNotNull(Vault.accounts().firstOrNull()) }
      val tags = JSONArray().put(JSONArray().put("relay").put(relay)).put(JSONArray().put("challenge").put(challenge))
      for (account in accounts) {
        val ev = JSONObject().put("kind", 22242).put("content", "").put("tags", tags)
        pool?.auth(relay, NostrCrypto.signEvent(ev.toString(), account.secret).json)
      }
    }
  }

  override fun onEvent(relay: String, event: JSONObject) {
    executor.execute {
      try {
        handle(relay, event)
      } catch (e: Exception) {
        // a broken request must not stop the bunker
      }
    }
  }

  /** A Kinko Gate approval names its gate ("gate" tag): keep the app name in step with it. */
  private fun renameFromGate(appId: String, content: String) {
    try {
      val ev = JSONObject(content)
      if (ev.optInt("kind") != 21027) return
      val tags = ev.optJSONArray("tags") ?: return
      for (i in 0 until tags.length()) {
        val t = tags.optJSONArray(i) ?: continue
        if (t.optString(0) != "gate") continue
        val name = t.optString(1).trim().take(60)
        val app = Store.app(appId) ?: return
        if (name.isNotEmpty() && app.name != name) Store.updateApp(appId, name = name)
        return
      }
    } catch (_: Exception) {}
  }

  private fun handle(relay: String, event: JSONObject) {
    if (event.optInt("kind") != KIND) return
    val id = event.optString("id")
    synchronized(seen) {
      if (seen.containsKey(id)) return
      seen[id] = true
    }
    // Old requests (e.g. replayed after a reconnect) are ignored.
    if (event.optLong("created_at") < System.currentTimeMillis() / 1000 - 120) return
    if (!NostrCrypto.verifyEvent(event.toString())) return
    val tags = event.getJSONArray("tags")
    var target: String? = null
    for (i in 0 until tags.length()) {
      val t = tags.optJSONArray(i) ?: continue
      if (t.optString(0) == "p") target = t.optString(1)
    }
    val account = target?.let(Vault::account) ?: return
    val from = event.getString("pubkey")
    val content = event.getString("content")
    val nip04 = content.contains("?iv=")
    val plain = if (nip04) NostrCrypto.nip04Decrypt(content, account.secret, from) else NostrCrypto.nip44Decrypt(content, account.secret, from)
    val rpc = JSONObject(plain)
    val rpcId = rpc.optString("id")
    val method = rpc.optString("method")
    val params = rpc.optJSONArray("params") ?: JSONArray()

    val known = client(from, account.pubkey)
    val replyRelays = (known?.relays ?: emptyList()).ifEmpty { listOf(relay) }
    fun reply(result: String?, error: String? = null) {
      val msg = JSONObject().put("id", rpcId)
      if (error != null) msg.put("error", error) else msg.put("result", result ?: "")
      send(account, from, replyRelays, nip04, msg)
    }

    if (known != null && known.nip04 != nip04) {
      synchronized(this) {
        clients.replaceAll { if (it === known) it.copy(nip04 = nip04) else it }
        save()
      }
    }

    when (method) {
      "connect" -> {
        if (known != null) return reply("ack")
        val secret = params.optString(1, "")
        val invite = synchronized(this) { invites.firstOrNull { it.pubkey == account.pubkey && it.secret == secret && secret.isNotEmpty() } }
          ?: return reply(null, "unauthorized")
        synchronized(this) {
          invites.remove(invite)
          clients.add(Client(from, account.pubkey, (relays + relay).distinct(), nip04))
          save()
        }
        val appRecord = Store.connect("nip46:$from", account.pubkey, invite.name, invite.policy)
        Store.log(appRecord.id, Signer.GET_PUBLIC_KEY, -1, "approved", "bunker")
        refresh()
        statusListener?.invoke()
        KinkoNotifications.connected(app, invite.name)
        reply("ack")
      }
      "ping" -> reply("pong")
      "get_public_key" -> if (known != null) reply(account.pubkey) else reply(null, "unauthorized")
      "sign_event", "nip04_encrypt", "nip04_decrypt", "nip44_encrypt", "nip44_decrypt", "pay_invoice" -> {
        if (known == null) return reply(null, "unauthorized")
        val sign = method == "sign_event"
        // Kinko extension: ["<bolt11>", "<amount msat, only for invoices without one>"].
        val pay = method == Signer.PAY_INVOICE
        if (sign) renameFromGate(Store.appId("nip46:$from", account.pubkey), params.optString(0))
        val req = SignRequest(
          id = UUID.randomUUID().toString(),
          clientId = rpcId,
          type = method,
          content = if (sign || pay) params.optString(0) else params.optString(1),
          pubkey = if (sign || pay) null else params.optString(0).takeIf { it.length == 64 },
          currentUser = account.pubkey,
          appKey = "nip46:$from",
          appName = Store.app(Store.appId("nip46:$from", account.pubkey))?.name ?: "NIP-46",
          callingPackage = null,
          permissions = null,
          returnType = "event",
          compressionType = "none",
          callbackUrl = null,
          bunker = BunkerMeta(from, account.pubkey, rpcId, nip04, replyRelays),
          amountMsat = if (pay) params.optString(1).toLongOrNull() else null,
        )
        val appId = Store.appId(req.appKey, account.pubkey)
        when (Signer.decide(req)) {
          Decision.ALLOW -> if (pay) payExecutor.execute {
            try {
              val out = Signer.execute(req, account)
              Store.touch(appId)
              Store.log(appId, req.type, req.kind, "auto", Signer.detail(req))
              reply(out.result)
            } catch (e: Exception) {
              Store.log(appId, req.type, req.kind, "error", listOf(Signer.detail(req), e.message ?: "").filter { it.isNotEmpty() }.joinToString(" · "))
              reply(null, e.message ?: "error")
            }
          } else try {
            val out = Signer.execute(req, account)
            Store.touch(appId)
            // Session checks of Kinko Gate come every few minutes: not one log line each.
            if (!Signer.isRenew(req)) Store.log(appId, req.type, req.kind, "auto", Signer.detail(req))
            reply(if (sign) out.event else out.result)
          } catch (e: Exception) {
            Store.log(appId, req.type, req.kind, "error", e.message ?: "")
            reply(null, e.message ?: "error")
          }
          Decision.REJECT -> {
            Store.log(appId, req.type, req.kind, "auto_rejected", if (Signer.isRenew(req) || pay) Signer.detail(req) else "")
            reply(null, if (pay) Signer.payRejectReason(req) else "rejected")
          }
          Decision.ASK -> {
            Session.addBunker(req)
            KinkoNotifications.request(app, req)
          }
        }
      }
      else -> reply(null, "unsupported method: $method")
    }
  }

  /** Answer for a request the user decided in the approval screen. */
  fun answer(req: SignRequest, output: SignOutput?, error: String?) {
    val meta = req.bunker ?: return
    val account = Vault.account(meta.account) ?: return
    val msg = JSONObject().put("id", meta.rpcId)
    if (output == null) msg.put("error", error ?: "rejected")
    else msg.put("result", if (req.type == Signer.SIGN_EVENT) output.event else output.result)
    executor.execute { send(account, meta.client, meta.relays, meta.nip04, msg) }
    KinkoNotifications.cancelRequest(app, req)
  }

  private fun send(account: Vault.Account, to: String, targets: List<String>, nip04: Boolean, msg: JSONObject) {
    val plain = msg.toString()
    val content = if (nip04) NostrCrypto.nip04Encrypt(plain, account.secret, to) else NostrCrypto.nip44Encrypt(plain, account.secret, to)
    val ev = JSONObject().put("kind", KIND).put("content", content).put("tags", JSONArray().put(JSONArray().put("p").put(to)))
    val signed = NostrCrypto.signEvent(ev.toString(), account.secret).json
    val urls = targets.mapNotNull(::normalizeRelay)
    // The first nostrconnect:// pairing starts the service right here: its
    // pool is not there yet, and the app's connect answer must not get lost.
    val p = pool ?: synchronized(waiting) {
      pool ?: run {
        waiting.add(urls to signed)
        null
      }
    }
    p?.publish(urls, signed)
  }

  // ---------------------------------------------------------------- persistence

  private fun file() = File(File(app.filesDir, "kinko").apply { mkdirs() }, "bunker.json")

  private fun load() {
    loaded = true
    val f = file()
    if (!f.exists()) return
    try {
      val o = JSONObject(f.readText())
      enabled = o.optBoolean("enabled")
      o.optJSONArray("relays")?.let { a -> relays = (0 until a.length()).map { a.getString(it) }.toMutableList() }
      o.optJSONArray("invites")?.let { a ->
        for (i in 0 until a.length()) a.getJSONObject(i).run {
          invites.add(Invite(getString("secret"), getString("pubkey"), getString("name"), getString("policy"), getLong("createdAt")))
        }
      }
      o.optJSONArray("clients")?.let { a ->
        for (i in 0 until a.length()) a.getJSONObject(i).run {
          val r = getJSONArray("relays")
          clients.add(Client(getString("client"), getString("pubkey"), (0 until r.length()).map { r.getString(it) }, optBoolean("nip04")))
        }
      }
    } catch (e: Exception) {
      // start fresh
    }
  }

  private fun save() {
    val o = JSONObject()
      .put("enabled", enabled)
      .put("relays", JSONArray(relays))
      .put("invites", JSONArray().apply {
        invites.forEach { put(JSONObject().put("secret", it.secret).put("pubkey", it.pubkey).put("name", it.name).put("policy", it.policy).put("createdAt", it.createdAt)) }
      })
      .put("clients", JSONArray().apply {
        clients.forEach { put(JSONObject().put("client", it.client).put("pubkey", it.pubkey).put("relays", JSONArray(it.relays)).put("nip04", it.nip04)) }
      })
    val tmp = File(file().parentFile, "bunker.json.tmp")
    tmp.writeText(o.toString())
    tmp.renameTo(file())
  }

  private fun randomHex(bytes: Int) = ByteArray(bytes).also(random::nextBytes).toHex()
}
