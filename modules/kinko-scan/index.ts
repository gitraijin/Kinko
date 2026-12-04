import { requireNativeView } from 'expo';
import type { ViewProps } from 'react-native';

export type QrScanEvent = { nativeEvent: { data: string } };

export type KinkoScanViewProps = ViewProps & {
  torch?: boolean;
  onScan?: (event: QrScanEvent) => void;
};

/** Android camera preview that reports QR codes (CameraX + ZXing, no Google services). */
export const KinkoScanView = requireNativeView<KinkoScanViewProps>('KinkoScan');
