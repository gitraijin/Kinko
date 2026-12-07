package expo.modules.kinkosigner

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class Nip49Test {
  private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }
  private fun bytes(h: String) = ByteArray(h.length / 2) { h.substring(it * 2, it * 2 + 2).toInt(16).toByte() }

  @Test fun poly1305Rfc8439() {
    val tag = Poly1305.mac(bytes("85d6be7857556d337f4452fe42d506a80103808afb0db2fd4abff6af4149f51b"), "Cryptographic Forum Research Group".toByteArray())
    assertEquals("a8061dc1305136c6c22b8baf0c0127a9", hex(tag))
  }

  @Test fun scryptRfc7914() {
    val dk = Nip49.scrypt("pleaseletmein".toByteArray(), "SodiumChloride".toByteArray(), 14, 64)
    assertEquals(
      "7023bdcb3afd7348461c06cd81fd38ebfda8fbba904f8e3ea9b543f6545da1f2d5432955613f0fcf62d49705242a9af9e61e85dc0d651e40dfcf017b45575887",
      hex(dk),
    )
  }

  /** The test vector from NIP-49. */
  @Test fun decryptsNip49Vector() {
    val key = Nip49.decrypt(
      "ncryptsec1qgg9947rlpvqu76pj5ecreduf9jxhselq2nae2kghhvd5g7dgjtcxfqtd67p9m0w57lspw8gsq6yphnm8623nsl8xn9j4jdzz84zm3frztj3z7s35vpzmqf6ksu8r89qk5z2zxfmu5gv8th8wclt0h4p",
      "nostr",
    )
    assertEquals("3501454135014541350145413501453fefb02227e449e57cf4d3a3ce05378683", hex(key))
  }

  /** Made by rust-nostr (EncryptedSecretKey::new, log_n 12): an independent implementation. */
  @Test fun decryptsRustNostr() {
    val key = Nip49.decrypt(
      "ncryptsec1qgx0lgvpl20t9zyurt7zx3gvyr4eqd2zyj6vp6fr3tqglph3q6xa3hqa7n6ftx0cpsrq9vfwkmxsd566chclu3284t94lw3qm94tz3g0epmjw4q2awzcrj8upw6f4lnmmnn3dzkn7gqnlz6y3uwjp0zj",
      "Pässwort 1",
    )
    assertEquals("3501454135014541350145413501453fefb02227e449e57cf4d3a3ce05378683", hex(key))
    // The other direction: rust-nostr decrypts this file (see the Kinko README).
    java.io.File("build/kinko-out-ncryptsec.txt").writeText(Nip49.encrypt(key, "Pässwort 1", 12))
  }

  @Test fun roundTripAndWrongPassword() {
    val secret = bytes("3501454135014541350145413501454135014541350145413501454135014541")
    val enc = Nip49.encrypt(secret, "Pässwort ①", 12)
    assertTrue(enc.startsWith("ncryptsec1"))
    assertEquals(hex(secret), hex(Nip49.decrypt(enc, "Pässwort 1")))  // NFKC: ① == 1
    val wrong = runCatching { Nip49.decrypt(enc, "falsch") }
    assertTrue(wrong.isFailure)
  }
}
