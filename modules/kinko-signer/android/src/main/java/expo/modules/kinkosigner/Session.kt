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

  /** Set by the native module: tells JavaScript that the queue changed. */
  @Volatile var listener: (() -> Unit)? = null

  @Synchronized
  fun attach(a: SignActivity) {
    if (activity?.get() !== a) {
      pending.clear()
      done.clear()
    }
    activity = WeakReference(a)
  }

  @Synchronized
  fun detach(a: SignActivity) {
    if (activity?.get() === a) {
      activity = null
      pending.clear()
      done.clear()
    }
  }

  @Synchronized fun pending(): List<SignRequest> = pending.toList()

  /** A new request from the intent: answered at once if the rules allow, else queued. */
  fun accept(context: Context, req: SignRequest) {
    synchronized(this) {
      when (Signer.decide(req)) {
        Decision.ALLOW -> {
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
          Signer.account(req)?.let { Store.log(Store.appId(req.appKey, it.pubkey), req.type, req.kind, "auto_rejected") }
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
  fun approve(context: Context, ids: List<String>, accountPubkey: String?, policy: String?, remember: String, until: Long, grants: List<Pair<String, Int>>): List<String> {
    val errors = mutableListOf<String>()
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
          for ((type, kind) in grants) Store.setPermission(app.id, type, kind, true, 0)
        }
        try {
          val output = Signer.execute(req, account)
          if (req.type != Signer.GET_PUBLIC_KEY) rememberRule(app.id, req, true, remember, until)
          Store.touch(app.id)
          Store.log(app.id, req.type, req.kind, "approved", Signer.detail(req))
          done.add(Done(req, output))
        } catch (e: Exception) {
          Store.log(app.id, req.type, req.kind, "error", e.message ?: "")
          errors.add(e.message ?: "Error")
          done.add(Done(req, null))
        }
      }
    }
    listener?.invoke()
    finishIfDone(context)
    return errors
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
        done.add(Done(req, null))
      }
    }
    listener?.invoke()
    finishIfDone(context)
  }

  /** Back button or the screen closed: everything still open counts as rejected. */
  fun cancelAll(context: Context) {
    reject(context, pending().map { it.id }, "once", 0)
  }

  private fun rememberRule(appId: String, req: SignRequest, allow: Boolean, remember: String, until: Long) {
    when (remember) {
      "always" -> Store.setPermission(appId, req.type, req.kind, allow, 0)
      "until" -> if (until > System.currentTimeMillis()) Store.setPermission(appId, req.type, req.kind, allow, until)
    }
  }

  // ---------------------------------------------------------------- answering

  private fun finishIfDone(context: Context) {
    val answers: List<Done>
    val a: SignActivity
    synchronized(this) {
      if (pending.isNotEmpty() || done.isEmpty()) return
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

    val apps = answers.filter { !it.req.isWeb }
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
    a.finish()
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
