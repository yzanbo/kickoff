// ワークツリーの PR がマージされた・閉じられた印（パソコンの印と同じ名前と色。マージ済み = 紫・閉じた = 赤）。押すと片付けのボトムシートを開く。
// 消している間は「片付け中」にして押せない（どこで頼んだ片付けでも。本体の知らせの cleaning）
import { Pressable, Text } from "react-native";
import type { WorktreePrNotice } from "@shared/git/types";
import { prNoticeMarkLabel, prNoticeTitle } from "@shared/worktrees/prNotice";
import { colors } from "../ui/theme";

/** 印の形の代わりの字（一覧の行は名前の後ろに字だけ） */
const glyphOf = (n: WorktreePrNotice) => (n.cleaning ? "…" : n.pr.state === "MERGED" ? "✓" : "✕");

/** iconOnly: 一覧の行（名前の後ろに字だけ）。ふだんはチャットの見出し（名前の下に名前つき） */
export function PrNoticeMark({ notice, iconOnly = false, onPress }: { notice: WorktreePrNotice; iconOnly?: boolean; onPress: () => void }) {
  const color = notice.cleaning ? colors.muted : notice.pr.state === "MERGED" ? colors.chart4 : colors.ng;
  const label = prNoticeMarkLabel(notice);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${prNoticeTitle(notice)}（${notice.cleaning ? label : "押すと片付けのボトムシートを開きます"}）`}
      accessibilityState={{ disabled: notice.cleaning }}
      disabled={notice.cleaning}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [{ flexShrink: 0, alignSelf: "flex-start", borderWidth: 1, borderColor: color, borderRadius: 999, backgroundColor: `${color}1f` }, pressed && { opacity: 0.6 }]}
    >
      <Text style={{ color, fontSize: 11, lineHeight: 17, paddingHorizontal: iconOnly ? 5 : 7 }}>{iconOnly ? glyphOf(notice) : `${glyphOf(notice)} ${label}`}</Text>
    </Pressable>
  );
}
