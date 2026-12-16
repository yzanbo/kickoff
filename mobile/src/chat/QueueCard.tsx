// 送信待ちのカード（並んでいる指示と、外すボタン。つながる前は見えるだけ）
import { Pressable, Text, View } from "react-native";
import type { QueueState } from "@shared/chat/chatLive";
import { queueActionOf } from "@shared/chat/queueActions";
import { queueHoldView } from "@shared/chat/queueHold";
import { QUEUE_ACTION_LABELS } from "@shared/chat/types";
import { colors, ui } from "../ui/theme";

export function QueueCard({ queue, onRemove }: { queue: QueueState; onRemove: ((queueId: string) => void) | null }) {
  // 保留の理由は止めている間・作業中も出す。見出しは止めている間は「一時停止中」を先に見せる（パソコンと同じ決まり）
  const gateHold = queueHoldView(queue, queue.paused);
  return (
    <View style={ui.card}>
      <Text style={ui.muted}>
        送信待ち {queue.messages.length} 件{queue.paused ? "（一時停止中）" : gateHold.headReason ? "（保留中）" : ""}
      </Text>
      {gateHold.notice && <Text style={{ color: colors.warn, fontSize: 13 }}>保留中: {gateHold.notice.reason}</Text>}
      {queue.messages.map((m) => {
        const action = queueActionOf(m);
        const body = action ? QUEUE_ACTION_LABELS[action] : m.text || "（添付だけ）";
        const label = m.gate ? `[${m.gate.label}] ${body}` : body;
        return (
          <View key={m.id} style={ui.row}>
            <Text style={[ui.text, { flex: 1 }]} numberOfLines={2}>
              {label}
            </Text>
            {onRemove && (
              <Pressable onPress={() => onRemove(m.id)} hitSlop={8}>
                <Text style={{ color: colors.ng }}>外す</Text>
              </Pressable>
            )}
          </View>
        );
      })}
    </View>
  );
}
