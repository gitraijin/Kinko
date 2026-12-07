import { View, type ViewProps } from 'react-native';

export type { KinkoScanViewProps } from './index';

/** No camera on the web build (used only for screenshots): an empty box. */
export const KinkoScanView = View as unknown as React.ComponentType<ViewProps>;
