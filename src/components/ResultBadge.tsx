import type { StringKey } from '@/i18n';
import { useT } from '@/lib/preferences';
import { useTheme } from '@/theme';

import { Badge } from './ui';

export function ResultBadge({ result }: { result: string }) {
  const { colors } = useTheme();
  const t = useT();
  const color = result === 'approved' || result === 'auto' ? colors.success : result === 'error' ? colors.warning : colors.danger;
  return <Badge label={t(`result.${result}` as StringKey)} color={color} />;
}
