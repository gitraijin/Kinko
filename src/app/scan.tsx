import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Dim, Header, Screen } from '@/components/ui';
import { ensureCamera } from '@/lib/permissions';
import { useT } from '@/lib/preferences';
import { deliverScan } from '@/lib/scan';
import { KinkoScanView } from '@scan';
import { makeStyles, shape, space } from '@/theme';

export default function Scan() {
  const t = useT();
  const s = useStyles();
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const done = useRef(false);

  useEffect(() => {
    ensureCamera().then(setAllowed);
  }, []);

  return (
    <Screen scroll={false}>
      <Header title={t('scan.title')} />
      {allowed ? (
        <View style={s.frame}>
          <KinkoScanView
            style={StyleSheet.absoluteFill}
            onScan={({ nativeEvent }) => {
              if (done.current) return;
              done.current = true;
              deliverScan(nativeEvent.data);
              router.back();
            }}
          />
        </View>
      ) : allowed === false ? (
        <>
          <Dim>{t('scan.noPermission')}</Dim>
          <Button label={t('scan.allow')} onPress={() => ensureCamera().then(setAllowed)} />
        </>
      ) : null}
    </Screen>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    frame: { flex: 1, borderRadius: shape.radius, overflow: 'hidden', backgroundColor: c.surface, marginBottom: space.md },
  }),
);
