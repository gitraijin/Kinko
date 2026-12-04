import 'expo-router/entry';

import { AppRegistry } from 'react-native';

import SignRoot from '@/sign/SignRoot';

// Second root for SignActivity (modules/kinko-signer), the NIP-55 approval screen.
AppRegistry.registerComponent('KinkoSign', () => SignRoot);
