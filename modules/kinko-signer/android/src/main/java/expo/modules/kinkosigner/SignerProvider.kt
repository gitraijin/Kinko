package expo.modules.kinkosigner

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri

/**
 * NIP-55 content provider: apps sign and decrypt in the background,
 * content://<package>.SIGN_EVENT etc. Only requests the rules allow are
 * answered; "rejected" when a rule refuses, null when the user must decide
 * (the app then opens the approval screen with an intent). The caller is
 * identified by Android (getCallingPackage), never by what it claims.
 */
class SignerProvider : ContentProvider() {
  override fun onCreate(): Boolean = true

  override fun query(uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?, sortOrder: String?): Cursor? {
    val ctx = context ?: return null
    val caller = callingPackage ?: return null
    val type = Signer.AUTHORITY_TYPES[uri.authority?.substringAfterLast('.')] ?: return null
    Signer.init(ctx)
    val req = Signer.fromProvider(ctx, type, caller, projection) ?: return null
    return try {
      when (Signer.decide(req)) {
        Decision.ASK -> null
        Decision.REJECT -> {
          Signer.account(req)?.let { Store.log(Store.appId(req.appKey, it.pubkey), req.type, req.kind, "auto_rejected", Signer.rejectDetail(req)) }
          MatrixCursor(arrayOf("rejected")).apply { addRow(arrayOf("true")) }
        }
        Decision.ALLOW -> {
          val account = Signer.account(req)!!
          val appId = Store.appId(req.appKey, account.pubkey)
          val out = Signer.execute(req, account)
          Store.touch(appId)
          Store.log(appId, req.type, req.kind, "auto", Signer.detail(req))
          MatrixCursor(arrayOf("signature", "event", "result")).apply {
            addRow(arrayOf(out.result, out.event ?: out.result, out.result))
          }
        }
      }
    } catch (e: Exception) {
      Signer.account(req)?.let { Store.log(Store.appId(req.appKey, it.pubkey), req.type, req.kind, "error", e.message ?: "") }
      null
    }
  }

  override fun getType(uri: Uri): String? = null
  override fun insert(uri: Uri, values: ContentValues?): Uri? = null
  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0
  override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = 0
}
