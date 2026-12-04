package expo.modules.kinkosigner

/** Bech32 (BIP-173, not bech32m) as NIP-19 uses it; no length limit. */
object Bech32 {
  private const val CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"
  private val GEN = intArrayOf(0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3)

  fun encode(hrp: String, data: ByteArray): String {
    val values = convertBits(data.map { it.toInt() and 0xff }, 8, 5, true)
    val checksum = checksum(hrp, values)
    return hrp + "1" + (values + checksum).joinToString("") { CHARSET[it].toString() }
  }

  fun decode(text: String): Pair<String, ByteArray> {
    val s = text.lowercase()
    val pos = s.lastIndexOf('1')
    require(pos >= 1 && pos + 7 <= s.length) { "Invalid bech32" }
    val hrp = s.substring(0, pos)
    val values = s.substring(pos + 1).map { c -> CHARSET.indexOf(c).also { require(it >= 0) { "Invalid bech32 character" } } }
    require(polymod(expand(hrp) + values) == 1) { "Invalid bech32 checksum" }
    val bytes = convertBits(values.dropLast(6), 5, 8, false)
    return hrp to ByteArray(bytes.size) { bytes[it].toByte() }
  }

  private fun polymod(values: List<Int>): Int {
    var chk = 1
    for (v in values) {
      val top = chk ushr 25
      chk = ((chk and 0x1ffffff) shl 5) xor v
      for (i in 0 until 5) if ((top ushr i) and 1 == 1) chk = chk xor GEN[i]
    }
    return chk
  }

  private fun expand(hrp: String): List<Int> = hrp.map { it.code ushr 5 } + 0 + hrp.map { it.code and 31 }

  private fun checksum(hrp: String, values: List<Int>): List<Int> {
    val mod = polymod(expand(hrp) + values + List(6) { 0 }) xor 1
    return (0 until 6).map { (mod ushr (5 * (5 - it))) and 31 }
  }

  private fun convertBits(data: List<Int>, from: Int, to: Int, pad: Boolean): List<Int> {
    var acc = 0
    var bits = 0
    val out = ArrayList<Int>()
    val maxv = (1 shl to) - 1
    for (v in data) {
      acc = (acc shl from) or v
      bits += from
      while (bits >= to) {
        bits -= to
        out.add((acc ushr bits) and maxv)
      }
    }
    if (pad) {
      if (bits > 0) out.add((acc shl (to - bits)) and maxv)
    } else {
      require(bits < from && ((acc shl (to - bits)) and maxv) == 0) { "Invalid padding" }
    }
    return out
  }
}
