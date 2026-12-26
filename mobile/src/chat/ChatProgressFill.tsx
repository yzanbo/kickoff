// チャットの行の背景に塗る、タスクの作業の進み（パソコンの RowProgress と同じく、左から進んだ割合の幅まで薄い青。割合は @shared/chat/chatProgress）。
// 進みを知らない本体からは届かないので、そのときも進みがないのと同じに何も出さない
import { StyleSheet, View } from "react-native";
import { ratioOf, type ChatTaskProgress } from "@shared/chat/chatProgress";
import { colors } from "../ui/colors";

/** 進みの青（バッジの地と同じく、色の後ろに濃さを付ける） */
const FILL = `${colors.running}29`;
/** 0 でも細く見せる幅（React Native の幅には calc を書けないので、始めの幅と、残りの幅の割合を横に並べる） */
const START = 3;

/** 行（position: relative の親）いっぱいに敷く。文字より先に置く（後ろに描いたものが上に重なる） */
export function ChatProgressFill({ progress }: { progress: ChatTaskProgress | null }) {
  const ratio = progress ? ratioOf(progress.checked, progress.total) : null;
  if (ratio === null) return null;
  return (
    <View style={[StyleSheet.absoluteFill, { flexDirection: "row" }]} pointerEvents="none">
      <View style={{ width: START, backgroundColor: FILL }} />
      <View style={{ flex: 1 }}>
        <View style={{ width: `${ratio * 100}%`, height: "100%", backgroundColor: FILL }} />
      </View>
    </View>
  );
}
