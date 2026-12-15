package expo.modules.kinkosigner

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File

class NwcTest {
  private val pk = "b889ff5b1513b641e2a139f661a661364979c5beee91842f8f0ef42ab558e9d4"
  private val sk = "71a8c14c1407c113601079c4302dab36460f0ccd0ad506f1f2dc73b5100e4f3c"

  @Test fun parsesConnectionLinks() {
    val c = Nwc.parse("nostr+walletconnect://$pk?relay=wss%3A%2F%2Frelay.example.com%2Fv1&relay=wss://Relay.Two.com/&secret=$sk&lud16=me%40example.com")
    assertEquals(pk, c.pubkey)
    assertEquals(listOf("wss://relay.example.com/v1", "wss://relay.two.com"), c.relays)
    assertEquals(sk, c.secret.toHex())
    assertEquals("me@example.com", c.lud16)
    assertTrue(Nwc.isUri("NOSTR+WALLETCONNECT://x"))
    assertFalse(Nwc.isUri("nostrconnect://x"))
  }

  @Test fun rejectsBrokenLinks() {
    assertThrows(IllegalArgumentException::class.java) { Nwc.parse("nostr+walletconnect://$pk?secret=$sk") }
    assertThrows(IllegalArgumentException::class.java) { Nwc.parse("nostr+walletconnect://$pk?relay=wss://r.example.com") }
    assertThrows(IllegalArgumentException::class.java) { Nwc.parse("nostr+walletconnect://abc?relay=wss://r.example.com&secret=$sk") }
    assertThrows(IllegalArgumentException::class.java) { Nwc.parse("bunker://$pk?relay=wss://r.example.com&secret=$sk") }
  }

  /**
   * Against a local relay with fake NIP-47 wallets (scratch script
   * relay-wallet.mjs): NWC_E2E=<path to its uris.json>. Skipped otherwise.
   */
  private fun uris(): JSONObject {
    val path = System.getenv("NWC_E2E")
    assumeTrue("NWC_E2E not set", path != null)
    return JSONObject(File(path!!).readText())
  }

  private fun wallet(uri: String): Nwc.Wallet {
    val c = Nwc.parse(uri)
    val info = Nwc.info(c.pubkey, c.relays)!!
    return Nwc.Wallet("t", "test", c.pubkey, c.relays, c.secret, c.lud16, "nip44_v2" in info.second, info.first, 0)
  }

  @Test fun paysOverNip44AndNip04() {
    val u = uris()
    val w44 = wallet(u.getString("w44"))
    assertTrue(w44.nip44)
    assertTrue("pay_invoice" in w44.methods)
    assertEquals("ab".repeat(32), Nwc.pay(w44, "lnbc1test", null))
    assertEquals(21_000_000L, Nwc.balanceMsat(w44))

    val w04 = wallet(u.getString("w04"))
    assertFalse(w04.nip44)
    assertEquals("ab".repeat(32), Nwc.pay(w04, "lightning:lnbc1test", 5000))
  }

  @Test fun walletErrorsComeThrough() {
    val w = wallet(uris().getString("w44"))
    val e = assertThrows(NwcException::class.java) { Nwc.pay(w, "lnbc1fail", null) }
    assertEquals("INSUFFICIENT_BALANCE", e.code)
    assertEquals("not enough sats", e.message)
    val n = assertThrows(NwcException::class.java) { Nwc.request(w, "make_invoice", JSONObject(), 10_000) }
    assertEquals("NOT_IMPLEMENTED", n.code)
  }

  @Test fun logsInWhereTheRelayAsks() {
    val u = uris()
    // The info read needs no login; the request does (NIP-42 with the connection key).
    val c = Nwc.parse(u.getString("w44_auth"))
    val w = Nwc.Wallet("t", "test", c.pubkey, c.relays, c.secret, null, true, emptyList(), 0)
    assertEquals("ab".repeat(32), Nwc.pay(w, "lnbc1test", null))
  }

  @Test fun noAnswerTimesOut() {
    val c = Nwc.parse(uris().getString("w44"))
    // Nobody listens for this wallet key.
    val w = Nwc.Wallet("t", "test", pk, c.relays, c.secret, null, true, emptyList(), 0)
    val e = assertThrows(NwcException::class.java) { Nwc.request(w, "get_balance", JSONObject(), 3_000) }
    assertEquals("TIMEOUT", e.code)
  }
}
