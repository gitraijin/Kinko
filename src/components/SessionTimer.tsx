import { StyleSheet, Text, View } from "react-native";

import { countdown } from "@/lib/format";
import { fonts, makeStyles, shape } from "@/theme";

/** Highlighted countdown of a session that runs out (allowed for an hour, a day). */
export function SessionTimer({
  until,
  now,
  small = false,
  rejected = false,
}: {
  until: number;
  now: number;
  small?: boolean;
  rejected?: boolean;
}) {
  const s = useStyles();
  const soon = until - now < 5 * 60_000;
  return (
    <View
      style={[
        s.pill,
        small && s.pillSmall,
        rejected ? s.rejected : soon ? s.soon : null,
      ]}
    >
      <Text style={[s.glyph, small && s.textSmall, rejected && s.rejectedText]}>
        ⏱
      </Text>
      <Text style={[s.text, small && s.textSmall, rejected && s.rejectedText]}>
        {countdown(until, now)}
      </Text>
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    pill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      backgroundColor: c.primary,
      borderRadius: shape.pill,
      paddingHorizontal: 12,
      paddingVertical: 5,
    },
    pillSmall: { paddingHorizontal: 8, paddingVertical: 2, gap: 3 },
    soon: { backgroundColor: c.warning },
    rejected: { backgroundColor: c.danger + "26" },
    glyph: { fontSize: 13, color: c.onPrimary },
    text: {
      fontFamily: fonts.bold,
      fontSize: 15,
      color: c.onPrimary,
      fontVariant: ["tabular-nums"],
    },
    textSmall: { fontSize: 12 },
    rejectedText: { color: c.danger },
  }),
);
