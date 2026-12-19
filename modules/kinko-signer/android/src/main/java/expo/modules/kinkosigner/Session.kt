package expo.modules.kinkosigner

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.lang.ref.WeakReference
import java.util.zip.GZIPOutputStream

/**
 * The requests of the open approval screen (SignActivity). Like Amber, requests
 * that arrive while the screen is open are queued and answered together: one
 * result goes back as single extras, several as a "results" JSON array.
 */
object Session {
  private data class Done(val req: SignRequest, val output: SignOutput?)

  private val pending = mutableListOf<SignRequest>()
  private val done = mutableListOf<Done>()
  private var activity: WeakReference<SignActivity>? = null
  /** Payments on their way to the wallet: the screen stays until they are answered. */
  private var running = 0

  /** Set by the native module: tells JavaScript that the queue changed. */
  @Volatile var listener: (() -> Unit)? = null

  // NIP-46 requests stay queued without a screen (they wait for the notification tap);
  // intent requests belong to the screen that received them.
  @Synchronized
  fun attach(a: SignActivity) {
    if (activity?.get() !== a) {
      pending.removeAll { it.bunker == null }
      done.clear()
    }
    activity = WeakReference(a)
  }

  @Synchronized
  fun detach(a: SignActivity) {
    if (activity?.get() === a) {
      activity = null
      pending.removeAll { it.bunker == null }
      done.clear()
    }
  }

  /** A NIP-46 request that needs the user. Old ones (the app gave up) are dropped. */
  fun addBunker(req: SignRequest) {
    pending()
    synchronized(this) { pending.add(req) }
    listener?.invoke()
  }

  /** NIP-46 apps stop waiting after a while; older requests are answered with "timeout". */
  const val BUNKER_EXPIRY = 3 * 60_000L

  /**
   * After NIP-46 approvals the screen stays this long: Kinko Gate often sends the
   * next request right after the first (a session to renew, the next login), and
   * it should show up here, not only as a notification that is easy to miss.
   */
  private const val LINGER_MS = 4_000L

  fun pending(): List<SignRequest> {
    val expired: List<SignRequest>
    val list: List<SignRequest>
    synchronized(this) {
      val cutoff = System.currentTimeMillis() - BUNKER_EXPIRY
      expired = pending.filter { it.bunker != null && it.receivedAt < cutoff }
      pending.removeAll(expired)
      list = pending.toList()
    }
    expired.forEach { Bunker.answer(it, null, "timeout") }
    return list
  }

  /** A new request from the intent: answered at once if the rules allow, else queued. */
  fun accept(context: Context, req: SignRequest) {
    synchronized(this) {
      when (if (Signer.asksAccount(req)) Decision.ASK else Signer.decide(req)) {
        Decision.ALLOW -> if (req.type == Signer.PAY_INVOICE) {
          // The wallet needs seconds: not on the main thread.
          running++
          val account = Signer.account(req)!!
          Thread { finishPayment(context, req, account, "auto") }.start()
        } else {
          val account = Signer.account(req)!!
          val appId = Store.appId(req.appKey, account.pubkey)
          try {
            val output = Signer.execute(req, account)
            Store.touch(appId)
            Store.log(appId, req.type, req.kind, "auto", Signer.detail(req))
            done.add(Done(req, output))
          } catch (e: Exception) {
            Store.log(appId, req.type, req.kind, "error", e.message ?: "")
            done.add(Done(req, null))
          }
        }
        Decision.REJECT -> {
          Signer.account(req)?.let { Store.log(Store.appId(req.appKey, it.pubkey), req.type, req.kind, "auto_rejected", Signer.rejectDetail(req)) }
          done.add(Done(req, null))
        }
        Decision.ASK -> pending.add(req)
      }
    }
    listener?.invoke()
    finishIfDone(context)
  }

  /**
   * The user approved. For get_public_key `accountPubkey`, `policy` and
   * `grants` set up the connection; `remember` ("once" | "always" | "until")
   * stores a rule for the type (and the event kind).
   */
  fun approve(context: Context, ids: List<String>, accountPubkey: String?, policy: String?, remember: String, until: Long, grants: List<Pair<String, Int>>, budgetSats: Long = 0): List<String> {
    val errors = mutableListOf<String>()
    val payments = mutableListOf<Pair<SignRequest, Vault.Account>>()
    synchronized(this) {
      for (id in ids) {
        val req = pending.firstOrNull { it.id == id } ?: continue
        pending.remove(req)
        val account = (if (req.type == Signer.GET_PUBLIC_KEY) accountPubkey?.let(Vault::account) else null) ?: Signer.account(req)
        if (account == null) {
          errors.add("No account for ${req.appName}")
          done.add(Done(req, null))
          continue
        }
        val existing = Store.app(Store.appId(req.appKey, account.pubkey))
        val app = if (req.type == Signer.GET_PUBLIC_KEY || existing == null) {
          Store.connect(req.appKey, account.pubkey, req.appName, policy ?: existing?.policy ?: "manual")
        } else existing
        if (req.type == Signer.GET_PUBLIC_KEY) {
          for ((type, kind) in grants) if (kind != 21027 && type != Signer.PAY_INVOICE) Store.setPermission(app.id, type, kind, true, 0)
        }
        if (req.type == Signer.PAY_INVOICE) {
          // "Up to X sats a day without asking" from now on; paid below, outside the lock.
          if (budgetSats > 0) Store.setBudget(app.id, budgetSats, budgetSats)
          running++
          payments.add(req to account)
          continue
        }
        try {
          // The rule first: a Kinko Gate approval carries the end of the chosen time.
          if (req.type != Signer.GET_PUBLIC_KEY) rememberRule(app.id, req, true, remember, until)
          val output = Signer.execute(req, account)
          Store.touch(app.id)
          Store.log(app.id, req.type, req.kind, "approved", Signer.detail(req))
          if (req.bunker != null) Bunker.answer(req, output, null)
          done.add(Done(req, output))
        } catch (e: Exception) {
          Store.log(app.id, req.type, req.kind, "error", e.message ?: "")
          if (req.bunker != null) Bunker.answer(req, null, e.message ?: "error")
          errors.add(e.message ?: "Error")
          done.add(Done(req, null))
        }
      }
    }
    // The approval screen waits (spinner on the button) while the wallet pays.
    for ((req, account) in payments) finishPayment(context, req, account, "approved")?.let(errors::add)
    listener?.invoke()
    finishIfDone(context)
    return errors
  }

  /** Pays through the wallet, logs, answers the app; returns the error, if any. */
  private fun finishPayment(context: Context, req: SignRequest, account: Vault.Account, result: String): String? {
    val appId = Store.appId(req.appKey, account.pubkey)
    var error: String? = null
    val output = try {
      Signer.execute(req, account).also {
        Store.touch(appId)
        Store.log(appId, req.type, req.kind, result, Signer.detail(req))
      }
    } catch (e: Exception) {
      error = e.message ?: "Payment failed"
      Store.log(appId, req.type, req.kind, "error", listOf(Signer.detail(req), error).joinToString(" · "))
      null
    }
    if (req.bunker != null) Bunker.answer(req, output, error)
    synchronized(this) {
      running--
      done.add(Done(req, output))
    }
    listener?.invoke()
    finishIfDone(context)
    return error
  }

  fun reject(context: Context, ids: List<String>, remember: String, until: Long) {
    synchronized(this) {
      for (id in ids) {
        val req = pending.firstOrNull { it.id == id } ?: continue
        pending.remove(req)
        val account = Signer.account(req)
        val app = account?.let { Store.app(Store.appId(req.appKey, it.pubkey)) }
        if (app != null) {
          if (req.type != Signer.GET_PUBLIC_KEY) rememberRule(app.id, req, false, remember, until)
          Store.log(app.id, req.type, req.kind, "rejected", Signer.detail(req))
        }
        if (req.bunker != null) Bunker.answer(req, null, "rejected")
        done.add(Done(req, null))
      }
    }
    listener?.invoke()
    finishIfDone(context)
  }

  /** Back button or the screen closed: everything still open counts as rejected. */
  fun cancelAll(context: Context) {
    // NIP-46 requests stay: they can still be decided from the notification.
    reject(context, pending().filter { it.bunker == null }.map { it.id }, "once", 0)
    finishNow()
  }

  /** Closes the screen (nothing to show, or only NIP-46 requests left). */
  fun finishNow() {
    val a = synchronized(this) { activity?.get() } ?: return
    a.runOnUiThread { if (!a.isFinishing) a.finish() }
  }

  private fun rememberRule(appId: String, req: SignRequest, allow: Boolean, remember: String, until: Long) {
    // Payments are allowed by budget, never by a rule; only "no" is remembered.
    if (req.type == Signer.PAY_INVOICE && allow) return
    val (scope, label) = Signer.scope(req) ?: ("" to "")
    when (remember) {
      "always" -> Store.setPermission(appId, req.type, req.kind, allow, 0, scope, label)
      "until" -> if (until > System.currentTimeMillis()) Store.setPermission(appId, req.type, req.kind, allow, until, scope, label)
    }
  }

  // ---------------------------------------------------------------- answering

  private fun finishIfDone(context: Context) {
    val answers: List<Done>
    val a: SignActivity
    synchronized(this) {
      if (pending.isNotEmpty() || done.isEmpty() || running > 0) return
      a = activity?.get() ?: return
      answers = done.toList()
      done.clear()
    }
    a.runOnUiThread { answer(a, answers) }
  }

  private fun answer(a: SignActivity, answers: List<Done>) {
    // Web apps get their answer through the callback URL or the clipboard.
    val web = answers.filter { it.req.isWeb && it.output != null }
    for (d in web) deliverToWeb(a, d.req, d.output!!)

    // NIP-46 answers already went out over the relays.
    val apps = answers.filter { !it.req.isWeb && it.req.bunker == null }
    if (apps.size == 1) {
      val d = apps[0]
      if (d.output == null) {
        a.setResult(Activity.RESULT_CANCELED, Intent().putExtra("rejected", true).apply { d.req.clientId?.let { putExtra("id", it) } })
      } else {
        a.setResult(Activity.RESULT_OK, resultIntent(a, d))
      }
    } else if (apps.size > 1) {
      val results = JSONArray()
      for (d in apps) {
        val o = JSONObject().put("package", a.packageName)
        d.req.clientId?.let { o.put("id", it) }
        if (d.output == null) o.put("rejected", true) else {
          o.put("result", d.output.result)
          d.output.event?.let { o.put("event", it) }
        }
        results.put(o)
      }
      val last = apps.last()
      val intent = if (last.output != null) resultIntent(a, last) else Intent()
      a.setResult(Activity.RESULT_OK, intent.putExtra("results", results.toString()))
    }
    // An app waits for its result: close at once. Only NIP-46 answers: stay a moment.
    if (apps.isNotEmpty() || web.isNotEmpty()) {
      a.finish()
      return
    }
    android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
      val idle = synchronized(this) { pending.isEmpty() && running == 0 && activity?.get() === a }
      if (idle && !a.isFinishing) a.finish()
    }, LINGER_MS)
  }

  private fun resultIntent(a: SignActivity, d: Done): Intent = Intent().apply {
    val out = d.output!!
    putExtra("result", out.result)
    putExtra("signature", out.result)
    putExtra("package", a.packageName)
    d.req.clientId?.let { putExtra("id", it) }
    out.event?.let { putExtra("event", it) }
  }

  private fun deliverToWeb(context: Context, req: SignRequest, out: SignOutput) {
    var value = if (req.returnType == "event" && out.event != null) out.event else out.result
    if (req.compressionType == "gzip") {
      val bytes = ByteArrayOutputStream()
      GZIPOutputStream(bytes).use { it.write(value.toByteArray(Charsets.UTF_8)) }
      value = "Signer1" + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
    }
    val callback = req.callbackUrl
    if (callback != null && (callback.startsWith("https://") || callback.startsWith("http://"))) {
      try {
        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(callback + Uri.encode(value))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        return
      } catch (e: Exception) {
        // fall through to the clipboard
      }
    }
    val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    clipboard.setPrimaryClip(ClipData.newPlainText("Kinko", value))
  }
}
