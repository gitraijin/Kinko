package expo.modules.kinkosigner

import fr.acinq.secp256k1.Secp256k1
import java.security.MessageDigest
import java.security.SecureRandom
import java.text.Normalizer
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * NIP-06: Nostr keys from a BIP-39 mnemonic.
 *
 * 24 words (256 bits of entropy + 8 checksum bits) → PBKDF2-HMAC-SHA512,
 * 2048 rounds, salt "mnemonic" + passphrase → 512-bit seed → BIP-32 along
 * m/44'/1237'/<account>'/0/0 → the 32-byte secret key (nsec).
 *
 * Import also takes 12, 15, 18 and 21 words, as BIP-39 allows. English
 * word list only (the one NIP-06 and every Nostr client use).
 */
object Nip06 {
  private const val ROUNDS = 2048
  private const val HARDENED = 0x80000000.toInt()
  private val random = SecureRandom()

  val wordlist: List<String> by lazy {
    val text = Nip06::class.java.getResourceAsStream("/expo/modules/kinkosigner/bip39-english.txt")!!
      .use { it.readBytes().toString(Charsets.UTF_8) }
    text.lines().map { it.trim() }.filter { it.isNotEmpty() }.also { check(it.size == 2048) { "BIP-39 word list broken" } }
  }
  private val index: Map<String, Int> by lazy { wordlist.withIndex().associate { (i, w) -> w to i } }

  // ---------------------------------------------------------------- BIP-39

  /** A new mnemonic: 24 words from 256 bits of SecureRandom entropy. */
  fun newMnemonic(): String = entropyToMnemonic(ByteArray(32).also(random::nextBytes))

  fun entropyToMnemonic(entropy: ByteArray): String {
    require(entropy.size in setOf(16, 20, 24, 28, 32)) { "Bad entropy length" }
    val checksumBits = entropy.size * 8 / 32
    val hash = MessageDigest.getInstance("SHA-256").digest(entropy)
    val bits = BooleanArray(entropy.size * 8 + checksumBits)
    for (i in 0 until entropy.size * 8) bits[i] = bit(entropy, i)
    for (i in 0 until checksumBits) bits[entropy.size * 8 + i] = bit(hash, i)
    return (0 until bits.size / 11).joinToString(" ") { w ->
      var n = 0
      for (b in 0 until 11) n = (n shl 1) or (if (bits[w * 11 + b]) 1 else 0)
      wordlist[n]
    }
  }

  /** Lower case, single spaces; null if it does not look like words at all. */
  fun normalize(input: String): String =
    Normalizer.normalize(input, Normalizer.Form.NFKD).trim().lowercase().split(Regex("\\s+")).joinToString(" ")

  /** Looks like a mnemonic (several words, letters only): decides how the import field is read. */
  fun looksLikeMnemonic(input: String): Boolean {
    val words = normalize(input).split(' ')
    return words.size >= 2 && words.all { it.matches(Regex("[a-z]+")) }
  }

  /** Throws with a reason when the words are not a valid BIP-39 mnemonic (count, unknown word, checksum). */
  fun checkMnemonic(input: String) {
    val words = normalize(input).split(' ')
    require(words.size in setOf(12, 15, 18, 21, 24)) { "A recovery phrase has 12 or 24 words, this one has ${words.size}" }
    val bits = BooleanArray(words.size * 11)
    words.forEachIndexed { w, word ->
      val n = index[word] ?: throw IllegalArgumentException("Unknown word: $word")
      for (b in 0 until 11) bits[w * 11 + b] = (n shr (10 - b)) and 1 == 1
    }
    val checksumBits = bits.size / 33
    val entropy = ByteArray((bits.size - checksumBits) / 8)
    for (i in 0 until entropy.size * 8) if (bits[i]) entropy[i / 8] = (entropy[i / 8].toInt() or (0x80 ushr (i % 8))).toByte()
    val hash = MessageDigest.getInstance("SHA-256").digest(entropy)
    for (i in 0 until checksumBits) require(bits[entropy.size * 8 + i] == bit(hash, i)) { "Checksum wrong: a word is mistyped or missing" }
  }

  fun isValidMnemonic(input: String): Boolean = try { checkMnemonic(input); true } catch (e: Exception) { false }

  /** BIP-39 seed: PBKDF2-HMAC-SHA512(mnemonic, "mnemonic" + passphrase, 2048) → 64 bytes. */
  fun seed(mnemonic: String, passphrase: String = ""): ByteArray {
    val password = normalize(mnemonic).toByteArray(Charsets.UTF_8)
    val salt = ("mnemonic" + Normalizer.normalize(passphrase, Normalizer.Form.NFKD)).toByteArray(Charsets.UTF_8)
    return pbkdf2Sha512(password, salt, ROUNDS, 64).also { password.fill(0) }
  }

  private fun pbkdf2Sha512(password: ByteArray, salt: ByteArray, rounds: Int, length: Int): ByteArray {
    val mac = Mac.getInstance("HmacSHA512").apply { init(SecretKeySpec(password, "HmacSHA512")) }
    val out = ByteArray(length)
    var block = 1
    var offset = 0
    while (offset < length) {
      mac.update(salt)
      mac.update(byteArrayOf((block ushr 24).toByte(), (block ushr 16).toByte(), (block ushr 8).toByte(), block.toByte()))
      var u = mac.doFinal()
      val t = u.copyOf()
      repeat(rounds - 1) {
        u = mac.doFinal(u)
        for (i in t.indices) t[i] = (t[i].toInt() xor u[i].toInt()).toByte()
      }
      val n = minOf(t.size, length - offset)
      System.arraycopy(t, 0, out, offset, n)
      offset += n
      block++
    }
    return out
  }

  // ---------------------------------------------------------------- BIP-32

  /** m/44'/1237'/<account>'/0/0 from a BIP-39 seed. */
  fun secretFromSeed(seed: ByteArray, account: Int = 0): ByteArray {
    val master = hmac("Bitcoin seed".toByteArray(), seed)
    var key = master.copyOfRange(0, 32)
    var chain = master.copyOfRange(32, 64)
    require(Secp256k1.secKeyVerify(key)) { "Unusable seed" }
    for (i in intArrayOf(44 or HARDENED, 1237 or HARDENED, account or HARDENED, 0, 0)) {
      val data = if (i and HARDENED != 0) {
        byteArrayOf(0) + key
      } else {
        Secp256k1.pubKeyCompress(Secp256k1.pubkeyCreate(key))
      } + byteArrayOf((i ushr 24).toByte(), (i ushr 16).toByte(), (i ushr 8).toByte(), i.toByte())
      val h = hmac(chain, data)
      val tweak = h.copyOfRange(0, 32)
      // BIP-32: IL ≥ n or a zero child key means "skip to the next index"; odds are below 2^-127.
      val child = Secp256k1.privKeyTweakAdd(key, tweak)
      require(Secp256k1.secKeyVerify(child)) { "Invalid child key" }
      key.fill(0)
      key = child
      chain = h.copyOfRange(32, 64)
    }
    return key
  }

  /** The whole NIP-06 path: words → secret key. */
  fun secretFromMnemonic(mnemonic: String, passphrase: String = "", account: Int = 0): ByteArray {
    checkMnemonic(mnemonic)
    val seed = seed(mnemonic, passphrase)
    return try { secretFromSeed(seed, account) } finally { seed.fill(0) }
  }

  private fun hmac(key: ByteArray, data: ByteArray): ByteArray =
    Mac.getInstance("HmacSHA512").apply { init(SecretKeySpec(key, "HmacSHA512")) }.doFinal(data)

  private fun bit(bytes: ByteArray, i: Int): Boolean = (bytes[i / 8].toInt() shr (7 - i % 8)) and 1 == 1
}
