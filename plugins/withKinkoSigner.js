// Registers Kinko's NIP-55 entry points in the app manifest:
//  - SignActivity: answers nostrsigner: intents (the approval screen)
//  - SignerProvider: background signing at content://<package>.SIGN_EVENT etc.
// Both classes live in modules/kinko-signer.
const { withAndroidManifest } = require('expo/config-plugins');

const TYPES = ['GET_PUBLIC_KEY', 'SIGN_EVENT', 'NIP04_ENCRYPT', 'NIP04_DECRYPT', 'NIP44_ENCRYPT', 'NIP44_DECRYPT', 'DECRYPT_ZAP_EVENT', 'PAY_INVOICE'];

module.exports = function withKinkoSigner(config) {
  return withAndroidManifest(config, (cfg) => {
    const pkg = cfg.android?.package;
    if (!pkg) throw new Error('withKinkoSigner: android.package is required');
    const app = cfg.modResults.manifest.application[0];

    app.activity = (app.activity ?? []).filter((a) => a.$['android:name'] !== 'expo.modules.kinkosigner.SignActivity');
    app.activity.push({
      $: {
        'android:name': 'expo.modules.kinkosigner.SignActivity',
        'android:exported': 'true',
        'android:launchMode': 'singleTop',
        'android:excludeFromRecents': 'true',
        // Own task when opened from a notification, so opening Kinko does not close it.
        'android:taskAffinity': '',
        'android:theme': '@style/AppTheme',
        'android:windowSoftInputMode': 'adjustResize',
        'android:configChanges': 'keyboard|keyboardHidden|orientation|screenSize|screenLayout|uiMode|smallestScreenSize|density|fontScale',
      },
      'intent-filter': [
        {
          action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
          category: [
            { $: { 'android:name': 'android.intent.category.DEFAULT' } },
            { $: { 'android:name': 'android.intent.category.BROWSABLE' } },
          ],
          data: [{ $: { 'android:scheme': 'nostrsigner' } }],
        },
      ],
    });

    app.provider = (app.provider ?? []).filter((p) => p.$['android:name'] !== 'expo.modules.kinkosigner.SignerProvider');
    app.provider.push({
      $: {
        'android:name': 'expo.modules.kinkosigner.SignerProvider',
        'android:authorities': TYPES.map((t) => `${pkg}.${t}`).join(';'),
        'android:exported': 'true',
      },
    });
    return cfg;
  });
};
