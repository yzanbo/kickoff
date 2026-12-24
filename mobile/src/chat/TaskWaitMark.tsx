// タスクの完了待ちの印（「0126・0143 の完了待ち」。文と、数える相手はパソコンと同じ @shared/chat/chatWaits）。
// 待ちを知らない本体からは waits が届かないので、そのときも済んでいない相手がいないのと同じに何も出さない
import { Pressable, Text } from "react-native";
import type { ChatTask } from "@shared/chat/chatTask";
import { openWaitsOf, waitsLabel } from "@shared/chat/chatWaits";
import { colors, ui } from "../ui/theme";

/** 一覧の行の 2 行目（待っているチャットだけ。押す範囲は行のまま。左は名前の頭にそろえる = 状態の丸 8 ＋ 間 10） */
export function TaskWaitLine({ task }: { task: ChatTask | null }) {
  const label = task ? waitsLabel(openWaitsOf(task)) : "";
  if (label === "") return null;
  return (
    <Text style={[ui.muted, { marginLeft: 18, fontSize: 12, lineHeight: 17 }]} numberOfLines={1}>
      {label}
    </Text>
  );
}

/** 会話の見出しの印（押すと相手と理由のシート）。横に並ぶ PR の印は縮めず、狭ければこちらの文を省く */
export function TaskWaitMark({ task, onPress }: { task: ChatTask | null; onPress: () => void }) {
  const label = task ? waitsLabel(openWaitsOf(task)) : "";
  if (label === "") return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}（押すと、待っているタスクと理由を見ます）`}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [{ flexShrink: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 999, backgroundColor: colors.hover }, pressed && { opacity: 0.6 }]}
    >
      <Text style={{ color: colors.muted, fontSize: 11, lineHeight: 17, paddingHorizontal: 7 }} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}
