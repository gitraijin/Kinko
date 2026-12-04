package expo.modules.kinkosigner

/** ChaCha20 (RFC 8439, 96-bit nonce, counter from 0) for NIP-44. */
object ChaCha20 {
  fun xor(key: ByteArray, nonce: ByteArray, data: ByteArray): ByteArray {
    require(key.size == 32 && nonce.size == 12)
    val state = IntArray(16)
    state[0] = 0x61707865; state[1] = 0x3320646e; state[2] = 0x79622d32; state[3] = 0x6b206574
    for (i in 0 until 8) state[4 + i] = le32(key, i * 4)
    state[12] = 0
    for (i in 0 until 3) state[13 + i] = le32(nonce, i * 4)

    val out = ByteArray(data.size)
    val block = ByteArray(64)
    var offset = 0
    while (offset < data.size) {
      keystream(state, block)
      val n = minOf(64, data.size - offset)
      for (i in 0 until n) out[offset + i] = (data[offset + i].toInt() xor block[i].toInt()).toByte()
      offset += n
      state[12]++
    }
    return out
  }

  private fun keystream(input: IntArray, out: ByteArray) {
    val x = input.copyOf()
    repeat(10) {
      quarter(x, 0, 4, 8, 12); quarter(x, 1, 5, 9, 13); quarter(x, 2, 6, 10, 14); quarter(x, 3, 7, 11, 15)
      quarter(x, 0, 5, 10, 15); quarter(x, 1, 6, 11, 12); quarter(x, 2, 7, 8, 13); quarter(x, 3, 4, 9, 14)
    }
    for (i in 0 until 16) {
      val v = x[i] + input[i]
      out[i * 4] = v.toByte()
      out[i * 4 + 1] = (v ushr 8).toByte()
      out[i * 4 + 2] = (v ushr 16).toByte()
      out[i * 4 + 3] = (v ushr 24).toByte()
    }
  }

  private fun quarter(x: IntArray, a: Int, b: Int, c: Int, d: Int) {
    x[a] += x[b]; x[d] = Integer.rotateLeft(x[d] xor x[a], 16)
    x[c] += x[d]; x[b] = Integer.rotateLeft(x[b] xor x[c], 12)
    x[a] += x[b]; x[d] = Integer.rotateLeft(x[d] xor x[a], 8)
    x[c] += x[d]; x[b] = Integer.rotateLeft(x[b] xor x[c], 7)
  }

  private fun le32(b: ByteArray, i: Int): Int =
    (b[i].toInt() and 0xff) or ((b[i + 1].toInt() and 0xff) shl 8) or
      ((b[i + 2].toInt() and 0xff) shl 16) or ((b[i + 3].toInt() and 0xff) shl 24)
}
