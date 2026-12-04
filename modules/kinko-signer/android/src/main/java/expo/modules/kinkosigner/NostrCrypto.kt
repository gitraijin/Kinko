package expo.modules.kinkosigner

import fr.acinq.secp256k1.Secp256k1
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.IvParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Nostr cryptography without Android dependencies (unit-tested on the JVM):
 * keys, event ids and BIP-340 signatures (NIP-01), NIP-04, NIP-44 v2 and
 * private zap decryption (NIP-57). Secrets are 32-byte arrays; public keys
 * are x-only hex strings, as everywhere in Nostr.
 */
object NostrCrypto {
  private val random = SecureRandom()

  // ---------------------------------------------------------------- keys

  fun newSecret(): ByteArray {
    while (true) {
      val key = ByteArray(32).also(random::nextBytes)
      if (Secp256k1.secKeyVerify(key)) return key
    }
  }

  fun isValidSecret(secret: ByteArray): Boolean = secret.size == 32 && Secp256k1.secKeyVerify(secret)

  fun publicKey(secret: ByteArray): String {
    val full = Secp256k1.pubkeyCreate(secret)
    return Secp256k1.pubKeyCompress(full).copyOfRange(1, 33).toHex()
  }

  /** nsec1…, hex secret or (for display only) nothing else. */
  fun parseSecret(input: String): ByteArray {
    val text = input.trim()
    val secret = when {
      text.startsWith("nsec1", ignoreCase = true) -> {
        val (hrp, data) = Bech32.decode(text.lowercase())
        require(hrp == "nsec") { "not an nsec" }
        data
      }
      Regex("^[0-9a-fA-F]{64}$").matches(text) -> text.hexToBytes()
      else -> throw IllegalArgumentException("Unknown key format")
    }
    require(isValidSecret(secret)) { "Invalid secret key" }
    return secret
  }

  /** Hex or npub1… to x-only hex. */
  fun parsePublicKey(input: String): String {
    val text = input.trim()
    if (text.startsWith("npub1", ignoreCase = true)) {
      val (hrp, data) = Bech32.decode(text.lowercase())
      require(hrp == "npub" && data.size == 32) { "not an npub" }
      return data.toHex()
    }
    require(Regex("^[0-9a-fA-F]{64}$").matches(text)) { "Invalid public key" }
    return text.lowercase()
  }

  fun npub(pubkeyHex: String): String = Bech32.encode("npub", pubkeyHex.hexToBytes())
  fun nsec(secret: ByteArray): String = Bech32.encode("nsec", secret)

  // ---------------------------------------------------------------- events

  /**
   * Fills in pubkey (always the signing account) and created_at (if missing),
   * computes the id and signs. Returns the complete event as canonical JSON.
   */
  fun signEvent(eventJson: String, secret: ByteArray, now: Long = System.currentTimeMillis() / 1000): SignedEvent {
    val input = JSONObject(eventJson)
    val pubkey = publicKey(secret)
    val createdAt = if (input.has("created_at") && !input.isNull("created_at")) input.getLong("created_at") else now
    val kind = input.getInt("kind")
    val tags = input.optJSONArray("tags") ?: JSONArray()
    val content = input.optString("content", "")
    val tagList = (0 until tags.length()).map { i ->
      val tag = tags.getJSONArray(i)
      (0 until tag.length()).map { j -> tag.get(j).let { if (it == JSONObject.NULL) "" else it.toString() } }
    }
    val id = eventId(pubkey, createdAt, kind, tagList, content)
    val sig = Secp256k1.signSchnorr(id, secret, ByteArray(32).also(random::nextBytes)).toHex()
    val json = buildString {
      append("{\"id\":").append(quote(id.toHex()))
      append(",\"pubkey\":").append(quote(pubkey))
      append(",\"created_at\":").append(createdAt)
      append(",\"kind\":").append(kind)
      append(",\"tags\":").append(tagsJson(tagList))
      append(",\"content\":").append(quote(content))
      append(",\"sig\":").append(quote(sig))
      append('}')
    }
    return SignedEvent(id.toHex(), sig, json)
  }

  data class SignedEvent(val id: String, val sig: String, val json: String)

  fun eventId(pubkey: String, createdAt: Long, kind: Int, tags: List<List<String>>, content: String): ByteArray {
    val serialized = "[0,${quote(pubkey)},$createdAt,$kind,${tagsJson(tags)},${quote(content)}]"
    return sha256(serialized.toByteArray(Charsets.UTF_8))
  }

  fun verifyEvent(eventJson: String): Boolean {
    val e = JSONObject(eventJson)
    val tags = e.getJSONArray("tags")
    val tagList = (0 until tags.length()).map { i ->
      val tag = tags.getJSONArray(i)
      (0 until tag.length()).map { j -> tag.getString(j) }
    }
    val id = eventId(e.getString("pubkey"), e.getLong("created_at"), e.getInt("kind"), tagList, e.getString("content"))
    if (id.toHex() != e.getString("id")) return false
    return Secp256k1.verifySchnorr(e.getString("sig").hexToBytes(), id, e.getString("pubkey").hexToBytes())
  }

  private fun tagsJson(tags: List<List<String>>): String =
    tags.joinToString(",", "[", "]") { tag -> tag.joinToString(",", "[", "]") { quote(it) } }

  /** NIP-01 string escaping: only ", \, and control characters; UTF-8 stays as is. */
  fun quote(s: String): String {
    val out = StringBuilder(s.length + 2).append('"')
    for (c in s) {
      when (c) {
        '"' -> out.append("\\\"")
        '\\' -> out.append("\\\\")
        '\n' -> out.append("\\n")
        '\r' -> out.append("\\r")
        '\t' -> out.append("\\t")
        '\b' -> out.append("\\b")
        '\u000C' -> out.append("\\f")
        else -> if (c < ' ') out.append(String.format("\\u%04x", c.code)) else out.append(c)
      }
    }
    return out.append('"').toString()
  }

  // ---------------------------------------------------------------- ECDH

  /** Unhashed x coordinate of secret * pubkey (as NIP-04 and NIP-44 need it). */
  fun sharedX(secret: ByteArray, pubkeyHex: String): ByteArray {
    val point = Secp256k1.pubKeyTweakMul(byteArrayOf(2) + pubkeyHex.hexToBytes(), secret)
    return point.copyOfRange(1, 33)
  }

  // ---------------------------------------------------------------- NIP-04

  fun nip04Encrypt(plaintext: String, secret: ByteArray, pubkeyHex: String): String {
    val iv = ByteArray(16).also(random::nextBytes)
    val cipher = Cipher.getInstance("AES/CBC/PKCS5Padding")
    cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(sharedX(secret, pubkeyHex), "AES"), IvParameterSpec(iv))
    val ct = cipher.doFinal(plaintext.toByteArray(Charsets.UTF_8))
    return b64(ct) + "?iv=" + b64(iv)
  }

  fun nip04Decrypt(payload: String, secret: ByteArray, pubkeyHex: String): String {
    val parts = payload.split("?iv=")
    require(parts.size == 2) { "Invalid NIP-04 payload" }
    val cipher = Cipher.getInstance("AES/CBC/PKCS5Padding")
    cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(sharedX(secret, pubkeyHex), "AES"), IvParameterSpec(unb64(parts[1])))
    return String(cipher.doFinal(unb64(parts[0])), Charsets.UTF_8)
  }

  // ---------------------------------------------------------------- NIP-44 v2

  fun nip44ConversationKey(secret: ByteArray, pubkeyHex: String): ByteArray =
    hmac("nip44-v2".toByteArray(), sharedX(secret, pubkeyHex))

  fun nip44Encrypt(plaintext: String, secret: ByteArray, pubkeyHex: String): String =
    nip44EncryptWith(plaintext, nip44ConversationKey(secret, pubkeyHex), ByteArray(32).also(random::nextBytes))

  fun nip44EncryptWith(plaintext: String, conversationKey: ByteArray, nonce: ByteArray): String {
    val (chachaKey, chachaNonce, hmacKey) = nip44MessageKeys(conversationKey, nonce)
    val padded = nip44Pad(plaintext)
    val ct = ChaCha20.xor(chachaKey, chachaNonce, padded)
    val mac = hmac(hmacKey, nonce + ct)
    return b64(byteArrayOf(2) + nonce + ct + mac)
  }

  fun nip44Decrypt(payload: String, secret: ByteArray, pubkeyHex: String): String =
    nip44DecryptWith(payload, nip44ConversationKey(secret, pubkeyHex))

  fun nip44DecryptWith(payload: String, conversationKey: ByteArray): String {
    require(payload.isNotEmpty() && payload[0] != '#') { "Unknown NIP-44 version" }
    val data = unb64(payload)
    require(data.size in 99..65603) { "Invalid NIP-44 payload size" }
    require(data[0].toInt() == 2) { "Unknown NIP-44 version ${data[0]}" }
    val nonce = data.copyOfRange(1, 33)
    val ct = data.copyOfRange(33, data.size - 32)
    val mac = data.copyOfRange(data.size - 32, data.size)
    val (chachaKey, chachaNonce, hmacKey) = nip44MessageKeys(conversationKey, nonce)
    require(MessageDigest.isEqual(mac, hmac(hmacKey, nonce + ct))) { "Invalid MAC" }
    val padded = ChaCha20.xor(chachaKey, chachaNonce, ct)
    val len = ((padded[0].toInt() and 0xff) shl 8) or (padded[1].toInt() and 0xff)
    require(len in 1..65535 && padded.size == 2 + nip44PaddedLength(len)) { "Invalid padding" }
    return String(padded, 2, len, Charsets.UTF_8)
  }

  private fun nip44MessageKeys(conversationKey: ByteArray, nonce: ByteArray): Triple<ByteArray, ByteArray, ByteArray> {
    require(conversationKey.size == 32 && nonce.size == 32)
    val keys = hkdfExpand(conversationKey, nonce, 76)
    return Triple(keys.copyOfRange(0, 32), keys.copyOfRange(32, 44), keys.copyOfRange(44, 76))
  }

  fun nip44PaddedLength(len: Int): Int {
    if (len <= 32) return 32
    val nextPower = 1 shl (32 - Integer.numberOfLeadingZeros(len - 1))
    val chunk = if (nextPower <= 256) 32 else nextPower / 8
    return chunk * ((len - 1) / chunk + 1)
  }

  private fun nip44Pad(plaintext: String): ByteArray {
    val bytes = plaintext.toByteArray(Charsets.UTF_8)
    require(bytes.size in 1..65535) { "Plaintext must be 1 to 65535 bytes" }
    val out = ByteArray(2 + nip44PaddedLength(bytes.size))
    out[0] = (bytes.size shr 8).toByte()
    out[1] = bytes.size.toByte()
    System.arraycopy(bytes, 0, out, 2, bytes.size)
    return out
  }

  // ---------------------------------------------------------------- NIP-57 private zaps

  /**
   * Decrypts the "anon" tag of a private zap request (kind 9734) and returns
   * the inner, signed zap request as JSON. Works for the receiver (the p tag)
   * and the sender (who derived the request's one-time key from their secret).
   */
  fun decryptZapEvent(eventJson: String, secret: ByteArray): String {
    val event = JSONObject(eventJson)
    val tags = event.getJSONArray("tags")
    var anon: String? = null
    var recipient: String? = null
    var zappedEvent: String? = null
    for (i in 0 until tags.length()) {
      val tag = tags.getJSONArray(i)
      if (tag.length() < 2) continue
      when (tag.getString(0)) {
        "anon" -> anon = tag.getString(1)
        "p" -> if (recipient == null) recipient = tag.getString(1)
        "e" -> if (zappedEvent == null) zappedEvent = tag.getString(1)
      }
    }
    requireNotNull(anon) { "Not a private zap" }
    val me = publicKey(secret)
    return if (recipient == me) {
      privateZapDecrypt(anon, secret, event.getString("pubkey"))
    } else {
      // Sender: the one-time key is sha256(secret hex + zapped id + created_at).
      val target = zappedEvent ?: recipient ?: throw IllegalArgumentException("No recipient")
      val oneTime = sha256((secret.toHex() + target + event.getLong("created_at")).toByteArray(Charsets.UTF_8))
      privateZapDecrypt(anon, oneTime, requireNotNull(recipient) { "No recipient" })
    }
  }

  private fun privateZapDecrypt(anon: String, secret: ByteArray, pubkeyHex: String): String {
    val parts = anon.split("_")
    require(parts.size == 2) { "Invalid private zap" }
    val ct = Bech32.decode(parts[0]).second
    val iv = Bech32.decode(parts[1]).second
    val cipher = Cipher.getInstance("AES/CBC/PKCS5Padding")
    cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(sharedX(secret, pubkeyHex), "AES"), IvParameterSpec(iv))
    return String(cipher.doFinal(ct), Charsets.UTF_8)
  }

  // ---------------------------------------------------------------- primitives

  fun sha256(data: ByteArray): ByteArray = MessageDigest.getInstance("SHA-256").digest(data)

  fun hmac(key: ByteArray, data: ByteArray): ByteArray {
    val mac = Mac.getInstance("HmacSHA256")
    mac.init(SecretKeySpec(key, "HmacSHA256"))
    return mac.doFinal(data)
  }

  private fun hkdfExpand(prk: ByteArray, info: ByteArray, length: Int): ByteArray {
    val out = java.io.ByteArrayOutputStream()
    var t = ByteArray(0)
    var i = 1
    while (out.size() < length) {
      t = hmac(prk, t + info + byteArrayOf(i.toByte()))
      out.write(t)
      i++
    }
    return out.toByteArray().copyOf(length)
  }

  private fun b64(data: ByteArray): String = Base64.getEncoder().encodeToString(data)
  private fun unb64(text: String): ByteArray = Base64.getDecoder().decode(text)
}

fun ByteArray.toHex(): String {
  val chars = CharArray(size * 2)
  val digits = "0123456789abcdef"
  for (i in indices) {
    val v = this[i].toInt() and 0xff
    chars[i * 2] = digits[v ushr 4]
    chars[i * 2 + 1] = digits[v and 0x0f]
  }
  return String(chars)
}

fun String.hexToBytes(): ByteArray {
  require(length % 2 == 0) { "Odd hex length" }
  return ByteArray(length / 2) { i -> substring(i * 2, i * 2 + 2).toInt(16).toByte() }
}
