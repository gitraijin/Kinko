package expo.modules.kinkosigner

/**
 * Just enough of BOLT11 to show what a payment is about before it is approved:
 * network, amount, description, expiry, payment hash. The signature is not
 * checked here: the wallet checks the invoice when it pays.
 */
object Bolt11 {
  data class Invoice(
    val network: String,
    /** null: the invoice has no amount (the payer chooses). */
    val amountMsat: Long?,
    val timestamp: Long,
    val expiry: Long,
    val description: String?,
    val descriptionHash: String?,
    val paymentHash: String?,
  ) {
    val expiresAt: Long get() = timestamp + expiry
    fun expired(nowSeconds: Long = System.currentTimeMillis() / 1000) = nowSeconds > expiresAt
  }

  private const val CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"

  fun looksLike(text: String): Boolean {
    val t = text.trim().lowercase().removePrefix("lightning:")
    return t.startsWith("lnbc") || t.startsWith("lntb") || t.startsWith("lntbs") || t.startsWith("lnbcrt")
  }

  fun decode(input: String): Invoice {
    val text = input.trim().removePrefix("lightning:").removePrefix("LIGHTNING:")
    require(text == text.lowercase() || text == text.uppercase()) { "Mixed case invoice" }
    val lower = text.lowercase()
    val sep = lower.lastIndexOf('1')
    require(sep > 2 && lower.length - sep > 7) { "Not a Lightning invoice" }
    val hrp = lower.substring(0, sep)
    require(hrp.startsWith("ln")) { "Not a Lightning invoice" }
    val words = lower.substring(sep + 1).map {
      val v = CHARSET.indexOf(it)
      require(v >= 0) { "Bad character in invoice" }
      v
    }
    require(polymod(expand(hrp) + words) == 1) { "Invoice checksum is wrong" }
    val data = words.dropLast(6)
    require(data.size > 7 + 104) { "Invoice too short" }

    // hrp: "ln" + network + optional amount (digits + multiplier).
    val rest = hrp.substring(2)
    val networks = listOf("bcrt", "tbs", "bc", "tb", "sb")
    val network = networks.firstOrNull { rest.startsWith(it) } ?: throw IllegalArgumentException("Unknown network")
    val amountPart = rest.substring(network.length)
    val amountMsat = if (amountPart.isEmpty()) null else parseAmount(amountPart)

    val timestamp = toLong(data.subList(0, 7))
    var expiry = 3600L
    var description: String? = null
    var descriptionHash: String? = null
    var paymentHash: String? = null
    var i = 7
    val end = data.size - 104
    while (i + 3 <= end) {
      val type = data[i]
      val len = data[i + 1] * 32 + data[i + 2]
      val start = i + 3
      if (start + len > end) break
      val field = data.subList(start, start + len)
      when (CHARSET[type]) {
        'd' -> description = String(toBytes(field), Charsets.UTF_8)
        'h' -> if (len == 52) descriptionHash = toBytes(field).toHex()
        'p' -> if (len == 52) paymentHash = toBytes(field).toHex()
        'x' -> expiry = toLong(field)
      }
      i = start + len
    }
    return Invoice(network, amountMsat, timestamp, expiry, description, descriptionHash, paymentHash)
  }

  /** "2500u" → 250 000 000 msat. */
  private fun parseAmount(text: String): Long {
    val last = text.last()
    val digits = if (last.isDigit()) text else text.dropLast(1)
    require(digits.isNotEmpty() && digits.all { it.isDigit() } && !(digits.length > 1 && digits[0] == '0')) { "Bad invoice amount" }
    val n = digits.toBigInteger()
    val msatPerBtc = java.math.BigInteger.valueOf(100_000_000_000L)
    val msat = when (last) {
      'm' -> n * msatPerBtc / java.math.BigInteger.valueOf(1_000)
      'u' -> n * msatPerBtc / java.math.BigInteger.valueOf(1_000_000)
      'n' -> n * msatPerBtc / java.math.BigInteger.valueOf(1_000_000_000)
      'p' -> {
        require(n.mod(java.math.BigInteger.TEN).signum() == 0) { "Bad invoice amount" }
        n / java.math.BigInteger.TEN
      }
      else -> {
        require(last.isDigit()) { "Bad invoice amount" }
        n * msatPerBtc
      }
    }
    require(msat.bitLength() < 63) { "Invoice amount too large" }
    return msat.toLong()
  }

  private fun toLong(words: List<Int>): Long = words.fold(0L) { acc, w -> (acc shl 5) or w.toLong() }

  /** 5-bit words → bytes, dropping the incomplete last bits. */
  private fun toBytes(words: List<Int>): ByteArray {
    var acc = 0
    var bits = 0
    val out = java.io.ByteArrayOutputStream()
    for (w in words) {
      acc = (acc shl 5) or w
      bits += 5
      if (bits >= 8) {
        bits -= 8
        out.write((acc shr bits) and 0xff)
      }
    }
    return out.toByteArray()
  }

  private fun polymod(values: List<Int>): Int {
    val gen = intArrayOf(0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3)
    var chk = 1
    for (v in values) {
      val top = chk ushr 25
      chk = ((chk and 0x1ffffff) shl 5) xor v
      for (i in 0 until 5) if ((top ushr i) and 1 == 1) chk = chk xor gen[i]
    }
    return chk
  }

  private fun expand(hrp: String): List<Int> = hrp.map { it.code ushr 5 } + 0 + hrp.map { it.code and 31 }
}
