package expo.modules.kinkosigner

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * The accounts (Nostr secret keys). Stored as one AES-GCM blob whose key
 * lives in the Android Keystore and never leaves it; the secrets themselves
 * only ever exist in this process, never in JavaScript (except for an explicit
 * backup export).
 */
object Vault {
  private const val KEY_ALIAS = "kinko.vault.v1"
  private const val PREFS = "kinko.vault"
  private const val ENTRY = "accounts"

  /** mnemonic: the NIP-06 recovery words the key came from, when Kinko made it or it was imported from words. */
  data class Account(val pubkey: String, val name: String, val secret: ByteArray, val createdAt: Long, val mnemonic: String? = null)

  private lateinit var app: Context
  private var cache: MutableList<Account>? = null

  fun init(context: Context) {
    if (!::app.isInitialized) app = context.applicationContext
  }

  @Synchronized
  fun accounts(): List<Account> {
    cache?.let { return it }
    val loaded = load()
    cache = loaded
    return loaded
  }

  @Synchronized
  fun account(pubkey: String): Account? = accounts().firstOrNull { it.pubkey == pubkey }

  @Synchronized
  fun add(secret: ByteArray, name: String, mnemonic: String? = null): Account {
    require(NostrCrypto.isValidSecret(secret)) { "Invalid secret key" }
    val pubkey = NostrCrypto.publicKey(secret)
    val list = accounts().toMutableList()
    list.firstOrNull { it.pubkey == pubkey }?.let { throw IllegalStateException("This key is already in Kinko") }
    val account = Account(pubkey, name.ifBlank { "Account ${list.size + 1}" }, secret.copyOf(), System.currentTimeMillis(), mnemonic)
    list.add(account)
    save(list)
    return account
  }

  @Synchronized
  fun rename(pubkey: String, name: String) {
    val list = accounts().map { if (it.pubkey == pubkey) it.copy(name = name) else it }
    save(list.toMutableList())
  }

  @Synchronized
  fun remove(pubkey: String) {
    save(accounts().filter { it.pubkey != pubkey }.toMutableList())
  }

  /** Moves an account to the front: the first account is the default. */
  @Synchronized
  fun makeDefault(pubkey: String) {
    val list = accounts().toMutableList()
    val i = list.indexOfFirst { it.pubkey == pubkey }
    if (i <= 0) return
    list.add(0, list.removeAt(i))
    save(list)
  }

  /** Encrypts other secrets (NWC connections) with the same Keystore key, Base64 out. */
  fun seal(text: String): String {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, key())
    val ct = cipher.doFinal(text.toByteArray(Charsets.UTF_8))
    return Base64.encodeToString(cipher.iv + ct, Base64.NO_WRAP)
  }

  fun unseal(stored: String): String {
    val blob = Base64.decode(stored, Base64.NO_WRAP)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, blob, 0, 12))
    return String(cipher.doFinal(blob, 12, blob.size - 12), Charsets.UTF_8)
  }

  /** Extra encrypted entries in the vault's preferences ("nwc"). */
  fun readSealed(entry: String): String? = prefs().getString(entry, null)?.let(::unseal)

  fun writeSealed(entry: String, text: String) {
    check(prefs().edit().putString(entry, seal(text)).commit()) { "Could not save" }
  }

  private fun save(list: MutableList<Account>) {
    val json = JSONArray()
    for (a in list) {
      json.put(JSONObject().put("pubkey", a.pubkey).put("name", a.name).put("secret", a.secret.toHex()).put("createdAt", a.createdAt).apply { a.mnemonic?.let { put("mnemonic", it) } })
    }
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, key())
    val ct = cipher.doFinal(json.toString().toByteArray(Charsets.UTF_8))
    val blob = cipher.iv + ct
    val ok = prefs().edit().putString(ENTRY, Base64.encodeToString(blob, Base64.NO_WRAP)).commit()
    check(ok) { "Could not save the keys" }
    cache = list
  }

  private fun load(): MutableList<Account> {
    val stored = prefs().getString(ENTRY, null) ?: return mutableListOf()
    val blob = Base64.decode(stored, Base64.NO_WRAP)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, blob, 0, 12))
    val json = JSONArray(String(cipher.doFinal(blob, 12, blob.size - 12), Charsets.UTF_8))
    return (0 until json.length()).map { i ->
      val o = json.getJSONObject(i)
      Account(o.getString("pubkey"), o.getString("name"), o.getString("secret").hexToBytes(), o.getLong("createdAt"), o.optString("mnemonic").ifEmpty { null })
    }.toMutableList()
  }

  private fun prefs() = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun key(): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    generator.init(
      KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build(),
    )
    return generator.generateKey()
  }
}
