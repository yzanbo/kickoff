// 一覧のプロジェクトのグループの見出し（押すと開閉する。閉じている間は、中のチャットの状態ごとの数を出す）
import { Pressable, Text } from "react-native";
import { COUNTED_COLUMNS } from "@shared/chat/stateCounts";
import { COLUMN_LOOKS } from "@shared/chat/stateLooks";
import type { GroupHead } from "../lib/hostState";
import { colors, TONE_COLORS } from "../ui/colors";
import { ui } from "../ui/theme";

export function ProjectGroupHead({ head, onToggle }: { head: GroupHead; onToggle: () => void }) {
  const counts = head.open ? [] : COUNTED_COLUMNS.filter((c) => head.counts[c] > 0);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: head.open }}
      onPress={onToggle}
      style={({ pressed }) => [ui.row, { marginTop: 14, paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1, borderColor: colors.border }, pressed && { backgroundColor: colors.hover }]}
    >
      <Text style={ui.muted}>{head.open ? "▾" : "▸"}</Text>
      <Text style={[ui.text, { flexShrink: 1, fontWeight: "600" }]} numberOfLines={1}>
        {head.label}
      </Text>
      <Text style={[ui.muted, { flex: 1 }]}>{head.projects}</Text>
      {counts.map((c) => (
        <Text key={c} style={[ui.muted, { color: TONE_COLORS[COLUMN_LOOKS[c].tone] }]}>{`${COLUMN_LOOKS[c].label} ${head.counts[c]}`}</Text>
      ))}
    </Pressable>
  );
}
