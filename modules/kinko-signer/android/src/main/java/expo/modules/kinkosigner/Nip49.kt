package expo.modules.kinkosigner

import java.math.BigInteger
import java.security.MessageDigest
import java.security.SecureRandom
import java.text.Normalizer
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * NIP-49: a private key encrypted with a password (ncryptsec1…).
 * scrypt(NFKC password, salt, 2^logN, r=8, p=1) → XChaCha20-Poly1305 with
 * one byte of associated data (key security: 0x02 = unknown).
 */
object Nip49 {
  private const val VERSION: Byte = 0x02
  private const val KEY_SECURITY_UNKNOWN: Byte = 0x02

  fun encrypt(secret: ByteArray, password: String, logN: Int = 16): String {
    require(secret.size == 32)
    val random = SecureRandom()
    val salt = ByteArray(16).also(random::nextBytes)
    val nonce = ByteArray(24).also(random::nextBytes)
    val key = scrypt(normalize(password), salt, logN)
    val ad = byteArrayOf(KEY_SECURITY_UNKNOWN)
    val sealed = XChaCha20Poly1305.seal(key, nonce, secret, ad)
    val data = byteArrayOf(VERSION, logN.toByte()) + salt + nonce + ad + sealed
    return Bech32.encode("ncryptsec", data)
  }

  /** The 32-byte key, or an exception for a wrong password or a broken string. */
  fun decrypt(ncryptsec: String, password: String): ByteArray {
    val (hrp, data) = Bech32.decode(ncryptsec.trim())
    require(hrp == "ncryptsec" && data.size == 91) { "Not an ncryptsec" }
    require(data[0] == VERSION) { "Unknown ncryptsec version" }
    val logN = data[1].toInt() and 0xff
    require(logN in 1..18) { "Unsupported scrypt cost" } // 2^18 = 256 MiB, like rust-nostr
    val salt = data.copyOfRange(2, 18)
    val nonce = data.copyOfRange(18, 42)
    val ad = data.copyOfRange(42, 43)
    val sealed = data.copyOfRange(43, 91)
    val key = scrypt(normalize(password), salt, logN)
    return XChaCha20Poly1305.open(key, nonce, sealed, ad)
  }

  fun isNcryptsec(text: String) = text.trim().lowercase().startsWith("ncryptsec1")

  private fun normalize(password: String) = Normalizer.normalize(password, Normalizer.Form.NFKC).toByteArray(Charsets.UTF_8)

  // ---------------------------------------------------------------- scrypt (RFC 7914), r = 8, p = 1

  fun scrypt(password: ByteArray, salt: ByteArray, logN: Int, dkLen: Int = 32): ByteArray {
    val n = 1 shl logN
    val r = 8
    val b = pbkdf2(password, salt, 128 * r)
    val x = IntArray(32 * r)
    for (i in x.indices) x[i] = le32(b, i * 4)
    val v = IntArray(32 * r * n)
    val y = IntArray(32 * r)
    for (i in 0 until n) {
      System.arraycopy(x, 0, v, i * 32 * r, 32 * r)
      blockMix(x, y, r)
    }
    for (i in 0 until n) {
      val j = x[(2 * r - 1) * 16] and (n - 1)
      for (k in 0 until 32 * r) x[k] = x[k] xor v[j * 32 * r + k]
      blockMix(x, y, r)
    }
    for (i in x.indices) for (k in 0 until 4) b[i * 4 + k] = (x[i] ushr (8 * k)).toByte()
    return pbkdf2(password, b, dkLen)
  }

  private fun blockMix(b: IntArray, y: IntArray, r: Int) {
    val x = b.copyOfRange((2 * r - 1) * 16, 2 * r * 16)
    for (i in 0 until 2 * r) {
      for (k in 0 until 16) x[k] = x[k] xor b[i * 16 + k]
      salsa8(x)
      // even blocks first, then odd ones
      val dest = (if (i % 2 == 0) i / 2 else r + i / 2) * 16
      System.arraycopy(x, 0, y, dest, 16)
    }
    System.arraycopy(y, 0, b, 0, 32 * r)
  }

  private fun salsa8(b: IntArray) {
    val x = b.copyOf()
    fun r(a: Int, n: Int) = Integer.rotateLeft(a, n)
    repeat(4) {
      x[4] = x[4] xor r(x[0] + x[12], 7); x[8] = x[8] xor r(x[4] + x[0], 9)
      x[12] = x[12] xor r(x[8] + x[4], 13); x[0] = x[0] xor r(x[12] + x[8], 18)
      x[9] = x[9] xor r(x[5] + x[1], 7); x[13] = x[13] xor r(x[9] + x[5], 9)
      x[1] = x[1] xor r(x[13] + x[9], 13); x[5] = x[5] xor r(x[1] + x[13], 18)
      x[14] = x[14] xor r(x[10] + x[6], 7); x[2] = x[2] xor r(x[14] + x[10], 9)
      x[6] = x[6] xor r(x[2] + x[14], 13); x[10] = x[10] xor r(x[6] + x[2], 18)
      x[3] = x[3] xor r(x[15] + x[11], 7); x[7] = x[7] xor r(x[3] + x[15], 9)
      x[11] = x[11] xor r(x[7] + x[3], 13); x[15] = x[15] xor r(x[11] + x[7], 18)
      x[1] = x[1] xor r(x[0] + x[3], 7); x[2] = x[2] xor r(x[1] + x[0], 9)
      x[3] = x[3] xor r(x[2] + x[1], 13); x[0] = x[0] xor r(x[3] + x[2], 18)
      x[6] = x[6] xor r(x[5] + x[4], 7); x[7] = x[7] xor r(x[6] + x[5], 9)
      x[4] = x[4] xor r(x[7] + x[6], 13); x[5] = x[5] xor r(x[4] + x[7], 18)
      x[11] = x[11] xor r(x[10] + x[9], 7); x[8] = x[8] xor r(x[11] + x[10], 9)
      x[9] = x[9] xor r(x[8] + x[11], 13); x[10] = x[10] xor r(x[9] + x[8], 18)
      x[12] = x[12] xor r(x[15] + x[14], 7); x[13] = x[13] xor r(x[12] + x[15], 9)
      x[14] = x[14] xor r(x[13] + x[12], 13); x[15] = x[15] xor r(x[14] + x[13], 18)
    }
    for (i in 0 until 16) b[i] += x[i]
  }

  /** PBKDF2-HMAC-SHA256 with one iteration, as scrypt uses it (password may be empty). */
  private fun pbkdf2(password: ByteArray, salt: ByteArray, len: Int): ByteArray {
    val mac = Mac.getInstance("HmacSHA256")
    // HMAC with an empty key: javax refuses empty keys, and a zero byte gives the same HMAC.
    mac.init(SecretKeySpec(if (password.isEmpty()) ByteArray(1) else password, "HmacSHA256"))
    val out = ByteArray(len)
    var block = 1
    var offset = 0
    while (offset < len) {
      mac.update(salt)
      mac.update(byteArrayOf((block ushr 24).toByte(), (block ushr 16).toByte(), (block ushr 8).toByte(), block.toByte()))
      val u = mac.doFinal()
      val n = minOf(32, len - offset)
      System.arraycopy(u, 0, out, offset, n)
      offset += n
      block++
    }
    return out
  }

  private fun le32(b: ByteArray, i: Int): Int =
    (b[i].toInt() and 0xff) or ((b[i + 1].toInt() and 0xff) shl 8) or
      ((b[i + 2].toInt() and 0xff) shl 16) or ((b[i + 3].toInt() and 0xff) shl 24)
}

/** XChaCha20-Poly1305 (draft-irtf-cfrg-xchacha): HChaCha20 subkey + RFC 8439 AEAD. */
object XChaCha20Poly1305 {
  fun seal(key: ByteArray, nonce: ByteArray, plain: ByteArray, ad: ByteArray): ByteArray {
    val (subkey, n12) = derive(key, nonce)
    val cipher = ChaCha20.xor(subkey, n12, plain, 1)
    return cipher + tag(subkey, n12, cipher, ad)
  }

  fun open(key: ByteArray, nonce: ByteArray, sealed: ByteArray, ad: ByteArray): ByteArray {
    require(sealed.size >= 16)
    val (subkey, n12) = derive(key, nonce)
    val cipher = sealed.copyOfRange(0, sealed.size - 16)
    val given = sealed.copyOfRange(sealed.size - 16, sealed.size)
    require(MessageDigest.isEqual(given, tag(subkey, n12, cipher, ad))) { "Wrong password" }
    return ChaCha20.xor(subkey, n12, cipher, 1)
  }

  private fun derive(key: ByteArray, nonce: ByteArray): Pair<ByteArray, ByteArray> {
    require(key.size == 32 && nonce.size == 24)
    val subkey = ChaCha20.hchacha(key, nonce.copyOfRange(0, 16))
    val n12 = ByteArray(4) + nonce.copyOfRange(16, 24)
    return subkey to n12
  }

  private fun tag(key: ByteArray, nonce: ByteArray, cipher: ByteArray, ad: ByteArray): ByteArray {
    val polyKey = ChaCha20.xor(key, nonce, ByteArray(32), 0)
    fun pad(n: Int) = ByteArray((16 - n % 16) % 16)
    fun le64(v: Long) = ByteArray(8) { (v ushr (8 * it)).toByte() }
    val msg = ad + pad(ad.size) + cipher + pad(cipher.size) + le64(ad.size.toLong()) + le64(cipher.size.toLong())
    return Poly1305.mac(polyKey, msg)
  }
}

/** Poly1305 (RFC 8439) with BigInteger: only ever used on a few bytes here. */
object Poly1305 {
  private val P = BigInteger.ONE.shiftLeft(130).subtract(BigInteger.valueOf(5))
  private val CLAMP = BigInteger("0ffffffc0ffffffc0ffffffc0fffffff", 16)

  fun mac(key: ByteArray, msg: ByteArray): ByteArray {
    val r = le(key.copyOfRange(0, 16)).and(CLAMP)
    val s = le(key.copyOfRange(16, 32))
    var acc = BigInteger.ZERO
    var i = 0
    while (i < msg.size) {
      val chunk = msg.copyOfRange(i, minOf(i + 16, msg.size)) + byteArrayOf(1)
      acc = acc.add(le(chunk)).multiply(r).mod(P)
      i += 16
    }
    val out = acc.add(s).toByteArray().reversedArray()
    return ByteArray(16) { if (it < out.size) out[it] else 0 }
  }

  private fun le(b: ByteArray) = BigInteger(1, b.reversedArray())
}
