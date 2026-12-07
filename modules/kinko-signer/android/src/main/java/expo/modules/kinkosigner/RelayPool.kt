package expo.modules.kinkosigner

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Relay connections for the NIP-46 bunker: one WebSocket per relay, one
 * subscription ("kinko") with the current filter, reconnect with backoff,
 * messages queued while a relay is down, and the numbers for the
 * notification (latency, sent, errors).
 */
class RelayPool(private val listener: Listener, proxy: java.net.Proxy = java.net.Proxy.NO_PROXY) {
  interface Listener {
    fun onEvent(relay: String, event: JSONObject)
    fun onAuth(relay: String, challenge: String)
    fun onChange()
  }

  data class Stats(val url: String, val connected: Boolean, val latency: Long, val sent: Int, val received: Int, val errors: Int)

  private val client = OkHttpClient.Builder()
    .proxy(proxy)
    .pingInterval(30, TimeUnit.SECONDS)
    .readTimeout(0, TimeUnit.MILLISECONDS)
    // Tor needs longer to build a circuit.
    .connectTimeout(if (proxy.type() == java.net.Proxy.Type.SOCKS) 60 else 15, TimeUnit.SECONDS)
    .build()
  private val scheduler = Executors.newSingleThreadScheduledExecutor()
  private val relays = ConcurrentHashMap<String, Relay>()
  @Volatile private var filter: String = "{}"
  @Volatile private var stopped = false

  private inner class Relay(val url: String) : WebSocketListener() {
    @Volatile var socket: WebSocket? = null
    @Volatile var connected = false
    @Volatile var closed = false
    var latency = 0L
    var sent = 0
    var received = 0
    var errors = 0
    private var attempts = 0
    private var startedAt = 0L
    private val outbox = ArrayDeque<String>()

    fun connect() {
      if (closed || stopped) return
      startedAt = System.currentTimeMillis()
      socket = try {
        client.newWebSocket(Request.Builder().url(url).build(), this)
      } catch (e: Exception) {
        errors++
        scheduleReconnect()
        null
      }
    }

    fun close() {
      closed = true
      connected = false
      socket?.close(1000, null)
      socket = null
    }

    fun subscribe() {
      socket?.send("[\"REQ\",\"kinko\",$filter]")
    }

    @Synchronized
    fun send(message: String, counts: Boolean) {
      if (counts) sent++
      val s = socket
      if (connected && s != null && s.send(message)) return
      outbox.addLast(message)
      while (outbox.size > 50) outbox.removeFirst()
    }

    @Synchronized
    private fun flush() {
      val s = socket ?: return
      while (outbox.isNotEmpty()) if (!s.send(outbox.removeFirst())) break
    }

    override fun onOpen(webSocket: WebSocket, response: Response) {
      if (webSocket !== socket) return
      connected = true
      attempts = 0
      latency = System.currentTimeMillis() - startedAt
      subscribe()
      flush()
      listener.onChange()
    }

    override fun onMessage(webSocket: WebSocket, text: String) {
      if (webSocket !== socket) return
      try {
        val msg = JSONArray(text)
        when (msg.optString(0)) {
          "EVENT" -> {
            received++
            listener.onEvent(url, msg.getJSONObject(2))
          }
          "AUTH" -> listener.onAuth(url, msg.getString(1))
          "OK" -> if (!msg.optBoolean(2, true)) {
            errors++
            listener.onChange()
          }
          // auth-required: the relay wants NIP-42 first; ask again once authenticated.
          "CLOSED" -> if (msg.optString(2).startsWith("auth-required")) {
            scheduler.schedule({ subscribe() }, 2, TimeUnit.SECONDS)
          }
        }
      } catch (e: Exception) {
        // ignore malformed relay messages
      }
    }

    override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
      if (webSocket !== socket) return
      connected = false
      errors++
      listener.onChange()
      scheduleReconnect()
    }

    override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
      if (webSocket !== socket) return
      connected = false
      listener.onChange()
      scheduleReconnect()
    }

    private fun scheduleReconnect() {
      if (closed || stopped) return
      val delay = minOf(60L, 1L shl minOf(attempts, 6))
      attempts++
      scheduler.schedule({ connect() }, delay, TimeUnit.SECONDS)
    }

    fun stats() = Stats(url, connected, latency, sent, received, errors)
  }

  /** Connects to exactly `urls` with `filterJson`; others are closed. */
  fun update(urls: Set<String>, filterJson: String) {
    val changed = filterJson != filter
    filter = filterJson
    for ((url, relay) in relays) if (url !in urls) {
      relay.close()
      relays.remove(url)
    }
    for (url in urls) {
      val existing = relays[url]
      if (existing == null) {
        val relay = Relay(url)
        relays[url] = relay
        relay.connect()
      } else if (changed && existing.connected) {
        existing.subscribe()
      }
    }
    listener.onChange()
  }

  /** Sends an event to these relays (all connected ones if none of them is known). */
  fun publish(urls: Collection<String>, eventJson: String) {
    val targets = urls.mapNotNull { relays[it] }.ifEmpty { relays.values.filter { it.connected } }
    for (r in targets) r.send("[\"EVENT\",$eventJson]", true)
    listener.onChange()
  }

  fun auth(url: String, eventJson: String) {
    relays[url]?.send("[\"AUTH\",$eventJson]", false)
  }

  fun reconnectAll() {
    for (relay in relays.values) {
      relay.socket?.cancel()
      relay.socket = null
      relay.connected = false
      relay.connect()
    }
    listener.onChange()
  }

  fun stop() {
    stopped = true
    for (relay in relays.values) relay.close()
    relays.clear()
    scheduler.shutdownNow()
  }

  fun stats(): List<Stats> = relays.values.map { it.stats() }.sortedBy { it.url }
}

fun normalizeRelay(url: String): String? {
  val u = url.trim().trimEnd('/')
  if (!(u.startsWith("wss://") || u.startsWith("ws://"))) return null
  return u.lowercase()
}
