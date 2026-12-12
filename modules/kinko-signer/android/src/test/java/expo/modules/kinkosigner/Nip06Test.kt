package expo.modules.kinkosigner

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Vectors from NIP-06, BIP-39 (Trezor list) and BIP-32. */
class Nip06Test {
  @Test fun nip06Vectors() {
    assertEquals(
      "7f7ff03d123792d6ac594bfa67bf6d0c0ab55b6b1fdb6249303fe861f1ccba9a",
      Nip06.secretFromMnemonic("leader monkey parrot ring guide accident before fence cannon height naive bean").toHex(),
    )
    val sk = Nip06.secretFromMnemonic(
      "what bleak badge arrange retreat wolf trade produce cricket blur garlic valid proud rude strong choose busy staff weather area salt hollow arm fade",
    )
    assertEquals("c15d739894c81a2fcfd3a2df85a0d2c0dbc47a280d092799f144d73d7ae78add", sk.toHex())
    assertEquals("d41b22899549e1f3d335a31002cfd382174006e166d3e658e3a5eecdb6463573", NostrCrypto.publicKey(sk))
  }

  @Test fun bip39Vectors() {
    assertEquals("abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about", Nip06.entropyToMnemonic(ByteArray(16)))
    assertEquals(
      "c55257c360c07c72029aebc1b53c05ed0362ada38ead3e3e9efa3708e53495531f09a6987599d18264c1e1c92f2cf141630c7a3c4ab7c81b2f001698e7463b04",
      Nip06.seed("abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about", "TREZOR").toHex(),
    )
    val legal = "legal winner thank year wave sausage worth useful legal winner thank year wave sausage worth useful legal winner thank year wave sausage worth title"
    assertEquals(legal, Nip06.entropyToMnemonic(ByteArray(32) { 0x7f }))
    assertEquals(
      "bc09fca1804f7e69da93c2f2028eb238c227f2e9dda30cd63699232578480a4021b146ad717fbb7e451ce9eb835f43620bf5c514db0f8add49f5d121449d3e87",
      Nip06.seed(legal, "TREZOR").toHex(),
    )
  }

  @Test fun newMnemonicHas24ValidWords() {
    val m = Nip06.newMnemonic()
    assertEquals(24, m.split(' ').size)
    assertTrue(Nip06.isValidMnemonic(m))
    assertTrue(Nip06.isValidMnemonic("  " + m.uppercase().replace(" ", "\n  ") + " "))
    assertTrue(NostrCrypto.isValidSecret(Nip06.secretFromMnemonic(m)))
  }

  /** Generation and recovery give the same key, even from sloppily typed words. */
  @Test fun generateThenRecover() {
    repeat(20) {
      val words = Nip06.newMnemonic()
      val created = Nip06.secretFromMnemonic(words)
      val typed = "  " + words.uppercase().replace(" ", "  \n ") + "\n"
      assertTrue(Nip06.looksLikeMnemonic(typed))
      val recovered = Nip06.secretFromMnemonic(Nip06.normalize(typed))
      assertEquals(created.toHex(), recovered.toHex())
      assertEquals(NostrCrypto.publicKey(created), NostrCrypto.publicKey(recovered))
    }
  }

  @Test fun rejectsBadPhrases() {
    assertFalse(Nip06.isValidMnemonic("abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon"))
    assertFalse(Nip06.isValidMnemonic("leader monkey parrot ring guide accident before fence cannon height naive"))
    assertFalse(Nip06.isValidMnemonic("leader monkey parrot ring guide accident before fence cannon height naive beanx"))
    assertTrue(Nip06.looksLikeMnemonic("leader monkey parrot"))
    assertFalse(Nip06.looksLikeMnemonic("nsec1abc"))
  }
}
