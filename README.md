# Kinko

Nostr signer for Android, part of the RaijinHub family. Kinko (金庫, "vault")
keeps your Nostr secret keys on the phone and signs for your Nostr apps. It
speaks the standard signer protocols (NIP-55 on the phone, NIP-46 over
relays), so apps whose button says "log in with Amber" work with Kinko too.

- **NIP-55 intents** (`nostrsigner:`): get_public_key, sign_event, nip04/nip44
  encrypt and decrypt, decrypt_zap_event; several requests are answered
  together (`results`), web apps get their answer through `callbackUrl` or the clipboard
- **NIP-55 content provider** (`content://com.raijin.kinko.SIGN_EVENT` etc.):
  background signing for whatever the rules allow; `rejected` for refused
  requests, nothing (null) when the user has to decide
- **Rules per app**: apps connect per account, with "basic actions" (silently
  sign notes, reactions, reposts, DMs, zaps, logins …) or "ask every time";
  remembered choices per request type and event kind, just this time,
  1 hour, 24 hours or always
- **NIP-46 bunker**: bunker:// links with a one-time secret (QR, copy) and
  nostrconnect:// pairing (paste or scan); requests go through the same rules,
  anything that needs you comes as a notification; a foreground service keeps
  the relays and shows their state in a notification ("2 of 3 relays connected", per
  relay latency, sent and errors) with reconnect, kill switch and stop; starts
  again after a reboot
- "Connect an app" on the home screen: scan a nostrconnect:// QR code, paste
  a link or create a bunker:// link
- Kill switch: rejects every request at once
- Several accounts; new keys come from 24 recovery words (NIP-06,
  m/44'/1237'/0'/0/0), shown behind the screen lock; import recovery words
  (12–24), nsec/hex or ncryptsec; nsec backup
  (screen lock, screenshots blocked), encrypted backup as ncryptsec (NIP-49,
  scrypt log_n 16, checked against rust-nostr both ways), npub QR code
- Backup file: connected apps, rules and NIP-46 apps, optionally with every
  key as NIP-49 ncryptsec under one password; saved on the phone (system save
  dialog) or shared; "Restore backup" on the welcome screen brings back keys
  first, then apps
- Tor through Orbot: the bunker's relay connections use Orbot's SOCKS port
  (127.0.0.1:9050, host names resolved by Tor)
- Trusted relays for logins: NIP-42 logins (kind 22242) for these relays are
  signed for every app without asking
- Activity log per app and overall
- Optional lock for the app and for every approval: the screen lock, or
  Kinko's own PIN (PBKDF2 hash in SecureStore, pauses after wrong tries,
  fingerprint as an alternative)
- Feedback link and update check (raijinhub.com/kinko/version.json)
- Kumo style (Space Grotesk, soft filled cards and pills) with themes and accent colors
- Nine languages

## Security

Secret keys never reach JavaScript (except an explicit nsec backup). They live
in `modules/kinko-signer` (Kotlin): one AES-GCM blob whose key is in the
Android Keystore. Signing uses libsecp256k1 (`fr.acinq.secp256k1`), NIP-44 is
implemented and tested against nostr-tools vectors. The content provider
identifies the calling app by Android's `getCallingPackage()`, never by what
the app claims. Android backup is off (the Keystore key cannot be restored).

## Tech stack

- React Native + TypeScript with Expo (Expo Router), one shared React host
  with two roots: the app (`main`) and the approval screen (`KinkoSign`,
  started by `SignActivity`)
- `modules/kinko-signer`: local Expo module (Android) with crypto, vault,
  rules, log, `SignActivity` and `SignerProvider`
- `modules/kinko-scan`: QR scanner (CameraX + ZXing, no Google services)
- `plugins/withKinkoSigner.js` registers activity and provider in the manifest

## Download

- Website (APK, signed checksums): https://raijinhub.com/kinko/
- Zapstore: https://zapstore.dev/apps/com.raijin.kinko

## Building

```bash
npm install
npx expo prebuild --platform android
cd android && ./gradlew :kinko-signer:testDebugUnitTest   # crypto tests
./gradlew assembleRelease
```

Release builds are signed with the RaijinHub release key when
`RAIJIN_RELEASE_*` is set in `~/.gradle/gradle.properties` (see
`plugins/withReleaseSigning.js`).

## License

AGPL-3.0-only

## Screenshots

The themed screenshots for the website and Zapstore come from the web build
with sample data: `EXPO_PUBLIC_KINKO_DEMO=1 npx expo start --web`. Then
`modules/kinko-signer/demo.ts` stands in for the native signer (no keys, no
signing) and keeps settings in localStorage; the Android app never loads it.
