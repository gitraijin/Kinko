import * as Clipboard from "expo-clipboard";
import { Redirect, router } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";

import { AppIcon } from "@/components/AppIcon";
import { Avatar } from "@/components/Avatar";
import { BrandMark } from "@/components/BrandMark";
import { SessionTimer } from "@/components/SessionTimer";
import {
  Badge,
  Button,
  Card,
  Dim,
  ErrorText,
  IconButton,
  Label,
  Row,
  Screen,
  Title,
  Txt,
} from "@/components/ui";
import { useBunker } from "@/lib/bunker";
import { useLoad } from "@/lib/data";
import { ago, requestLabel, shortKey, useNow } from "@/lib/format";
import { useT } from "@/lib/preferences";
import { useProfiles } from "@/lib/profiles";
import { type ActiveSession, type ConnectedApp, signer } from "@signer";
import { fonts, makeStyles, space, useTheme } from "@/theme";

export default function Home() {
  const t = useT();
  const s = useStyles();
  const { colors } = useTheme();
  const { bunker } = useBunker();
  const [pubkeys, setPubkeys] = useState<string[]>([]);
  const [pasteError, setPasteError] = useState(false);
  const profiles = useProfiles(pubkeys);
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const { data, reload } = useLoad(async () => {
    const [accounts, apps, sessions] = await Promise.all([
      signer().getAccounts(),
      signer().getApps(),
      signer().getActiveSessions(),
    ]);
    setPubkeys(accounts.map((a) => a.pubkey));
    return { accounts, apps, sessions };
  });
  const now = useNow((data?.sessions.length ?? 0) > 0);

  if (!data) return null;
  if (data.accounts.length === 0) return <Redirect href="/welcome" />;

  const main = data.accounts[0];
  const names = new Map(data.accounts.map((a) => [a.pubkey, a.name]));
  const several = data.accounts.length > 1;
  const sessions = data.sessions.filter((x) => x.until > now);
  const appById = new Map(data.apps.map((a) => [a.id, a]));
  const groups = groupApps(data.apps);
  // The soonest-ending running session per app (shown on its row).
  const appTimer = new Map<string, ActiveSession>();
  for (const x of sessions)
    if (!appTimer.has(x.appId)) appTimer.set(x.appId, x);

  const openApp = (id: string) =>
    router.push({ pathname: "/app/[id]", params: { id } });
  const toggleGroup = (name: string) =>
    setOpenGroups((old) => {
      const next = new Set(old);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  const pickAccount = async (pubkey: string) => {
    await signer().makeDefaultAccount(pubkey);
    setAccountsOpen(false);
    reload();
  };

  const endSession = async (x: ActiveSession) => {
    await signer().deletePermission(x.appId, x.type, x.kind);
    reload();
  };

  const disconnectAll = () =>
    Alert.alert(
      t("home.disconnectAll"),
      t("home.disconnectAllConfirm", { n: data.apps.length }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("home.disconnectAll"),
          style: "destructive",
          onPress: async () => {
            await signer().deleteAllApps();
            setOpenGroups(new Set());
            reload();
          },
        },
      ],
    );

  const appSubtitle = (app: ConnectedApp, withName: boolean) =>
    [
      withName && several ? names.get(app.pubkey) : null,
      app.nip46 ? t("app.nip46") : null,
      app.policy === "basic" ? t("policy.basic") : t("policy.manual"),
      t("home.lastUsed", { when: ago(t, app.lastUsed) }),
    ]
      .filter(Boolean)
      .join(" · ");

  const timerFor = (ids: string[]) => {
    const x = ids
      .map((id) => appTimer.get(id))
      .filter((v): v is ActiveSession => !!v)
      .sort((a, b) => a.until - b.until)[0];
    return x ? (
      <SessionTimer until={x.until} now={now} small rejected={!x.allow} />
    ) : undefined;
  };

  return (
    <Screen>
      <View style={s.top}>
        <BrandMark size={34} color={colors.primary} />
        <Title style={s.brand}>Kinko</Title>
        <IconButton
          glyph="◷"
          label={t("home.activity")}
          onPress={() => router.push("/activity")}
        />
        <IconButton
          glyph="⚙"
          label={t("home.settings")}
          onPress={() => router.push("/settings")}
        />
      </View>

      <Card style={s.accountCard}>
        <Row
          left={<Avatar name={main.name} profile={profiles[main.pubkey]} />}
          title={main.name}
          subtitle={[profiles[main.pubkey]?.name, shortKey(main.npub, 10, 6)]
            .filter(Boolean)
            .join(" · ")}
          onPress={() =>
            router.push({
              pathname: "/account/[pubkey]",
              params: { pubkey: main.pubkey },
            })
          }
        />
        <Row
          title={t("home.accounts")}
          subtitle={
            several
              ? accountsOpen
                ? t("home.accountsPick")
                : undefined
              : undefined
          }
          right={
            <View style={s.inline}>
              <Badge label={String(data.accounts.length)} />
              <Text style={s.caret}>
                {several ? (accountsOpen ? "▴" : "▾") : "›"}
              </Text>
            </View>
          }
          onPress={
            several
              ? () => setAccountsOpen(!accountsOpen)
              : () => router.push("/accounts")
          }
        />
        {accountsOpen ? (
          <View style={s.nested}>
            {data.accounts.slice(1).map((a) => (
              <Row
                key={a.pubkey}
                left={
                  <Avatar
                    name={a.name}
                    profile={profiles[a.pubkey]}
                    size={36}
                    filled={false}
                  />
                }
                title={a.name}
                subtitle={[profiles[a.pubkey]?.name, shortKey(a.npub, 10, 6)]
                  .filter(Boolean)
                  .join(" · ")}
                right={
                  <Pressable
                    hitSlop={10}
                    accessibilityLabel={t("home.accountDetails")}
                    onPress={() =>
                      router.push({
                        pathname: "/account/[pubkey]",
                        params: { pubkey: a.pubkey },
                      })
                    }
                  >
                    <Text style={s.chevron}>›</Text>
                  </Pressable>
                }
                onPress={() => pickAccount(a.pubkey)}
              />
            ))}
            <Row
              title={t("home.manageAccounts")}
              onPress={() => router.push("/accounts")}
            />
          </View>
        ) : null}
      </Card>

      <Card style={s.accountCard}>
        <Row
          title={t("bunker.title")}
          subtitle={
            bunker?.killSwitch
              ? t("bunker.killActive")
              : bunker?.enabled
                ? t("bunker.relaysConnected", {
                    n: bunker.status.filter((r) => r.connected).length,
                    m: bunker.status.length,
                  })
                : t("bunker.off")
          }
          left={
            <View
              style={[
                s.dot,
                {
                  backgroundColor: bunker?.killSwitch
                    ? colors.danger
                    : bunker?.enabled
                      ? colors.success
                      : colors.textFaint,
                },
              ]}
            />
          }
          onPress={() => router.push("/bunker")}
        />
      </Card>

      {sessions.length ? (
        <Card
          style={s.sessions}
          label={t("home.sessions")}
          right={<Badge label={String(sessions.length)} />}
        >
          {sessions.map((x) => {
            const app = appById.get(x.appId);
            return (
              <Row
                key={`${x.appId}:${x.type}:${x.kind}`}
                left={
                  <AppIcon
                    appKey={app?.key ?? ""}
                    name={app?.name ?? "?"}
                    size={40}
                  />
                }
                title={app?.name ?? "?"}
                subtitle={[
                  requestLabel(t, x.type, x.kind),
                  x.allow ? t("app.allowed") : t("app.rejected"),
                  several && app ? names.get(app.pubkey) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                right={
                  <View style={s.inline}>
                    <SessionTimer
                      until={x.until}
                      now={now}
                      rejected={!x.allow}
                    />
                    <Pressable
                      hitSlop={10}
                      accessibilityLabel={t("home.endSession")}
                      onPress={() => endSession(x)}
                    >
                      <Text style={s.remove}>×</Text>
                    </Pressable>
                  </View>
                }
                onPress={() => openApp(x.appId)}
              />
            );
          })}
        </Card>
      ) : null}

      <Card style={s.connect}>
        <Txt style={s.emptyTitle}>{t("home.connect")}</Txt>
        <Dim>{t("home.connectText")}</Dim>
        <Button
          label={t("home.scan")}
          onPress={() =>
            router.push({ pathname: "/scan", params: { next: "nostrconnect" } })
          }
        />
        <View style={s.buttons}>
          <Button
            label={t("home.paste")}
            variant="secondary"
            style={s.half}
            onPress={async () => {
              const text = (await Clipboard.getStringAsync()).trim();
              setPasteError(!text.startsWith("nostrconnect://"));
              if (text.startsWith("nostrconnect://"))
                router.push({
                  pathname: "/nostrconnect",
                  params: { uri: text },
                });
            }}
          />
          <Button
            label={t("home.newBunker")}
            variant="secondary"
            style={s.half}
            onPress={() => router.push("/bunker-new")}
          />
        </View>
        {pasteError ? <ErrorText>{t("home.noLink")}</ErrorText> : null}
      </Card>

      <View style={s.sectionHead}>
        <Label style={s.section}>{t("home.apps")}</Label>
        {data.apps.length ? <Badge label={String(data.apps.length)} /> : null}
      </View>
      {data.apps.length === 0 ? (
        <Card>
          <Txt style={s.emptyTitle}>{t("home.noApps")}</Txt>
          <Dim>{t("home.noAppsText")}</Dim>
        </Card>
      ) : (
        <>
          <Card>
            {groups.map((g) => {
              const first = g.apps[0];
              if (g.apps.length === 1)
                return (
                  <Row
                    key={first.id}
                    left={<AppIcon appKey={first.key} name={first.name} />}
                    title={first.name}
                    subtitle={appSubtitle(first, true)}
                    right={timerFor([first.id])}
                    onPress={() => openApp(first.id)}
                  />
                );
              const open = openGroups.has(g.name);
              const accounts = new Set(g.apps.map((a) => a.pubkey)).size;
              return (
                <View key={g.name}>
                  <Row
                    left={<AppIcon appKey={first.key} name={first.name} />}
                    title={first.name}
                    subtitle={[
                      t("home.connections", { n: g.apps.length }),
                      several && accounts > 1
                        ? t("home.inAccounts", { n: accounts })
                        : null,
                      t("home.lastUsed", {
                        when: ago(
                          t,
                          Math.max(...g.apps.map((a) => a.lastUsed)),
                        ),
                      }),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    right={
                      <View style={s.inline}>
                        {timerFor(g.apps.map((a) => a.id))}
                        <Badge label={String(g.apps.length)} />
                        <Text style={s.caret}>{open ? "▴" : "▾"}</Text>
                      </View>
                    }
                    onPress={() => toggleGroup(g.name)}
                  />
                  {open ? (
                    <View style={s.nested}>
                      {g.apps.map((app) => (
                        <Row
                          key={app.id}
                          title={
                            several
                              ? (names.get(app.pubkey) ?? shortKey(app.pubkey))
                              : app.nip46
                                ? `NIP-46 · ${shortKey(app.key.replace("nip46:", ""), 8, 6)}`
                                : app.key
                          }
                          subtitle={appSubtitle(app, false)}
                          right={timerFor([app.id])}
                          onPress={() => openApp(app.id)}
                        />
                      ))}
                    </View>
                  ) : null}
                </View>
              );
            })}
          </Card>
          <Button
            label={t("home.disconnectAll")}
            variant="danger"
            onPress={disconnectAll}
          />
        </>
      )}
    </Screen>
  );
}

/** Connections of the same app (same name: other accounts, paired again) go under one row. */
function groupApps(
  apps: ConnectedApp[],
): { name: string; apps: ConnectedApp[] }[] {
  const groups = new Map<string, ConnectedApp[]>();
  for (const app of apps) {
    const key = app.name.trim().toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), app]);
  }
  return [...groups.entries()]
    .map(([name, list]) => ({
      name,
      apps: list.sort((a, b) => b.lastUsed - a.lastUsed),
    }))
    .sort((a, b) => b.apps[0].lastUsed - a.apps[0].lastUsed);
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    top: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingVertical: space.sm,
    },
    brand: { flex: 1 },
    accountCard: { gap: 0 },
    section: { marginLeft: space.sm },
    sectionHead: {
      flexDirection: "row",
      alignItems: "center",
      gap: space.sm,
      marginTop: space.sm,
    },
    sessions: { borderWidth: 1.5, borderColor: c.primary, gap: 0 },
    inline: { flexDirection: "row", alignItems: "center", gap: 8 },
    caret: {
      fontSize: 16,
      color: c.textDim,
      fontFamily: fonts.medium,
      paddingLeft: 2,
    },
    chevron: {
      fontSize: 24,
      color: c.textFaint,
      fontFamily: fonts.regular,
      paddingHorizontal: 4,
    },
    remove: {
      fontSize: 24,
      color: c.textFaint,
      fontFamily: fonts.medium,
      paddingHorizontal: 2,
    },
    nested: {
      marginLeft: space.md,
      paddingLeft: space.sm,
      borderLeftWidth: 2,
      borderLeftColor: c.raised,
    },
    dot: { width: 12, height: 12, borderRadius: 6, marginHorizontal: 16 },
    emptyTitle: { fontFamily: fonts.bold, fontSize: 17 },
    connect: { gap: space.sm },
    buttons: { flexDirection: "row", gap: space.sm },
    half: { flex: 1 },
  }),
);
