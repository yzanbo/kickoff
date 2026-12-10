// チャットの名前の部品: タスクのチャットは番号を前に付け、状態のバッジを添える（パソコンの chat の ChatLabel と同じ並び。中身は @shared/chat/chatLabel が決める）
import { Text, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { chatLabelParts, type ChatLabelSource } from "@shared/chat/chatLabel";
import { TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";
import { colors, TASK_STATE_COLORS } from "../ui/colors";
import { ui } from "../ui/theme";

/**
 * 名前（番号と状態は切らず、名前だけを 1 行で切る）。nameStyle は名前の文字（一覧はふつう・見出しは大きい太字。番号も同じ大きさで薄く）、
 * style は並べる箱（一覧の行では残りの幅を取る）
 */
export function ChatLabel({ chat, nameStyle, style }: { chat: ChatLabelSource; nameStyle: StyleProp<TextStyle>; style?: StyleProp<ViewStyle> }) {
  const parts = chatLabelParts(chat, "ui");
  return (
    <View style={[ui.row, { minWidth: 0, gap: 6 }, style]}>
      {parts.number !== null && <Text style={[nameStyle, { flexShrink: 0, color: colors.muted, fontWeight: "400", fontVariant: ["tabular-nums"] }]}>{parts.number}</Text>}
      <Text style={[nameStyle, { flexShrink: 1 }]} numberOfLines={1}>
        {parts.name}
      </Text>
      {parts.state !== null && <TaskStateBadge state={parts.state} />}
    </View>
  );
}

/** タスクの状態のバッジ（見るだけ。パソコンのバッジと同じく、色の文字とその色の 16% の地。名前が長くても縮めない） */
function TaskStateBadge({ state }: { state: TaskState }) {
  const color = TASK_STATE_COLORS[state];
  return <Text style={{ flexShrink: 0, color, backgroundColor: `${color}29`, borderRadius: 999, overflow: "hidden", paddingHorizontal: 6, fontSize: 11, lineHeight: 18 }}>{TASK_STATE_LABELS[state]}</Text>;
}
