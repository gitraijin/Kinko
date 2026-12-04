package expo.modules.kinkosigner

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Cross-checks against vectors made with nostr-tools (src/test/resources/vectors.json). */
class NostrCryptoTest {
  private val v = JSONObject(javaClass.getResource("/vectors.json")!!.readText())
  private val sk1 = v.getString("sk1").hexToBytes()
  private val sk2 = v.getString("sk2").hexToBytes()

  @Test fun keysAndBech32() {
    assertEquals(v.getString("pk1"), NostrCrypto.publicKey(sk1))
    assertEquals(v.getString("pk2"), NostrCrypto.publicKey(sk2))
    assertEquals(v.getString("npub2"), NostrCrypto.npub(v.getString("pk2")))
    assertEquals(v.getString("nsec2"), NostrCrypto.nsec(sk2))
    assertEquals(v.getString("sk2"), NostrCrypto.parseSecret(v.getString("nsec2")).toHex())
    assertEquals(v.getString("pk2"), NostrCrypto.parsePublicKey(v.getString("npub2")))
  }

  @Test fun eventIdAndSignature() {
    val signed = NostrCrypto.signEvent(v.getString("event"), sk2)
    assertEquals(v.getString("eventId"), signed.id)
    assertTrue(NostrCrypto.verifyEvent(signed.json))
    File("build/kinko-out-event.json").writeText(signed.json)
  }

  @Test fun nip44() {
    val ck = NostrCrypto.nip44ConversationKey(sk1, v.getString("pk2"))
    assertEquals(v.getString("nip44ConversationKey"), ck.toHex())
    assertEquals(ck.toHex(), NostrCrypto.nip44ConversationKey(sk2, v.getString("pk1")).toHex())
    val nonce = ByteArray(32).also { it[31] = 1 }
    assertEquals(v.getString("nip44Payload"), NostrCrypto.nip44EncryptWith(v.getString("nip44Plain"), ck, nonce))
    assertEquals(v.getString("nip44LongPayload"), NostrCrypto.nip44EncryptWith(v.getString("nip44LongPlain"), ck, nonce))
    assertEquals("Hallo 🌩 Kinko", NostrCrypto.nip44Decrypt(v.getString("nip44Random"), sk2, v.getString("pk1")))
    File("build/kinko-out-nip44.txt").writeText(NostrCrypto.nip44Encrypt("Von Kinko 🌩", sk2, v.getString("pk1")))
  }

  @Test fun nip04() {
    assertEquals("Hallo NIP-04 🌩", NostrCrypto.nip04Decrypt(v.getString("nip04From1"), sk2, v.getString("pk1")))
    val ct = NostrCrypto.nip04Encrypt("Von Kinko 04", sk2, v.getString("pk1"))
    assertEquals("Von Kinko 04", NostrCrypto.nip04Decrypt(ct, sk1, v.getString("pk2")))
    File("build/kinko-out-nip04.txt").writeText(ct)
  }

  @Test fun padding() {
    val cases = mapOf(1 to 32, 32 to 32, 33 to 64, 37 to 64, 64 to 64, 65 to 96, 100 to 128, 256 to 256, 257 to 320, 1000 to 1024, 65535 to 65536)
    for ((len, padded) in cases) assertEquals("len $len", padded, NostrCrypto.nip44PaddedLength(len))
  }
}
