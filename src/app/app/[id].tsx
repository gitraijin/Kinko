import { router, useLocalSearchParams } from "expo-router";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";

import { AppIcon } from "@/components/AppIcon";
import { ResultBadge } from "@/components/ResultBadge";
import { SessionTimer } from "@/components/SessionTimer";
import {
  Badge,
  Button,
  Card,
  Dim,
  Header,
  Row,
  Screen,
  Segmented,
  Txt,
} from "@/components/ui";
import { useLoad } from "@/lib/data";
import { ago, dateTime, requestLabel, shortKey, useNow } from "@/lib/format";
import { usePreferences } from "@/lib/preferences";
import { type Policy, signer } from "@signer";
import { fonts, makeStyles, useTheme } from "@/theme";

export default function AppScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, lang } = usePreferences();
  const s = useStyles();
  const { colors } = useTheme();
  const { data, reload } = useLoad(async () => {
    const [app, permissions, log, accounts] = await Promise.all([
      signer().getApp(id),
      signer().getPermissions(id),
      signer().getLog(id, 30),
      signer().getAccounts(),
    ]);
    return {
      app,
      permissions,
      log,
      account: accounts.find((a) => a.pubkey === app?.pubkey),
      timed: permissions.some((p) => p.until > Date.now()),
    };
  }, id);
  const now = useNow(!!data?.timed);

  if (!data?.app) return null;
  const { app, permissions, log, account } = data;

  const setPolicy = async (policy: Policy) => {
    await signer().updateApp(app.id, null, policy);
    reload();
  };

  const remove = () =>
    Alert.alert(t("app.remove"), t("app.removeConfirm", { name: app.name }), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("app.remove"),
        style: "destructive",
        onPress: async () => {
          await signer().deleteApp(app.id);
          router.back();
        },
      },
    ]);

  return (
    <Screen>
      <Header title={app.name} />
      <Card>
        <Row
          left={<AppIcon appKey={app.key} name={app.name} size={52} />}
          title={app.name}
          subtitle={
            app.web
              ? app.key.replace("web:", "")
              : app.nip46
                ? `NIP-46 · ${shortKey(app.key.replace("nip46:", ""), 8, 6)}`
                : app.key
          }
        />
        {app.nip46 && app.relays.length ? (
          <Row
            title={t("app.relays")}
            subtitle={app.relays
              .map((r) => r.replace(/^wss?:\/\//, ""))
              .join(", ")}
          />
        ) : null}
        <Row
          title={t("app.account")}
          subtitle={
            account
              ? `${account.name} · ${shortKey(account.npub, 12, 6)}`
              : shortKey(app.pubkey)
          }
          onPress={
            account
              ? () =>
                  router.push({
                    pathname: "/account/[pubkey]",
                    params: { pubkey: account.pubkey },
                  })
              : undefined
          }
        />
      </Card>

      <Card label={t("app.policy")}>
        <Segmented<Policy>
          options={[
            { value: "basic", label: t("policy.basic") },
            { value: "manual", label: t("policy.manual") },
          ]}
          value={app.policy}
          onChange={setPolicy}
        />
        <Dim>
          {app.policy === "basic"
            ? t("policy.basicText")
            : t("policy.manualText")}
        </Dim>
      </Card>

      <Card label={t("app.rules")}>
        {permissions.length === 0 ? <Dim>{t("app.noRules")}</Dim> : null}
        {permissions.map((p) => (
          <Row
            key={`${p.type}:${p.kind}`}
            title={requestLabel(t, p.type, p.kind)}
            subtitle={
              !p.until
                ? t("app.forever")
                : p.until > now
                  ? t("app.until", { time: dateTime(p.until, lang) })
                  : t("app.expired")
            }
            right={
              <View style={s.ruleRight}>
                {p.until > now ? (
                  <SessionTimer
                    until={p.until}
                    now={now}
                    small
                    rejected={!p.allow}
                  />
                ) : null}
                <Pressable
                  onPress={async () => {
                    await signer().setPermission(
                      app.id,
                      p.type,
                      p.kind,
                      !p.allow,
                      p.until,
                    );
                    reload();
                  }}
                >
                  <Badge
                    label={p.allow ? t("app.allowed") : t("app.rejected")}
                    color={p.allow ? colors.success : colors.danger}
                  />
                </Pressable>
                <Pressable
                  hitSlop={10}
                  accessibilityLabel={t("common.delete")}
                  onPress={async () => {
                    await signer().deletePermission(app.id, p.type, p.kind);
                    reload();
                  }}
                >
                  <Text style={s.remove}>×</Text>
                </Pressable>
              </View>
            }
          />
        ))}
      </Card>

      <Card label={t("app.activity")}>
        {log.length === 0 ? <Dim>{t("activity.empty")}</Dim> : null}
        {log.map((e, i) => (
          <View key={`${e.time}-${i}`} style={s.logRow}>
            <View style={s.flex}>
              <Txt numberOfLines={1}>{requestLabel(t, e.type, e.kind)}</Txt>
              {e.detail ? (
                <Dim numberOfLines={1} style={s.small}>
                  {e.detail}
                </Dim>
              ) : null}
            </View>
            <View style={s.logRight}>
              <ResultBadge result={e.result} />
              <Dim style={s.small}>{ago(t, e.time)}</Dim>
            </View>
          </View>
        ))}
      </Card>

      <Button label={t("app.remove")} variant="danger" onPress={remove} />
    </Screen>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    ruleRight: { flexDirection: "row", alignItems: "center", gap: 12 },
    remove: {
      fontSize: 24,
      color: c.textFaint,
      fontFamily: fonts.medium,
      paddingHorizontal: 4,
    },
    logRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingVertical: 6,
    },
    logRight: { alignItems: "flex-end", gap: 2 },
    flex: { flex: 1 },
    small: { fontSize: 12, lineHeight: 16 },
  }),
);
