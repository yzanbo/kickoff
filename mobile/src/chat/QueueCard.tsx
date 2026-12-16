// 送信待ちのカード（並んでいる指示と、外すボタン。つながる前は見えるだけ）
import { Pressable, Text, View } from "react-native";
import type { QueueState } from "@shared/chat/chatLive";
import { queueActionOf } from "@shared/chat/queueActions";
import { QUEUE_ACTION_LABELS } from "@shared/chat/types";
import { colors, ui } from "../ui/theme";

export function QueueCard({ queue, onRemove }: { queue: QueueState; onRemove: ((queueId: string) => void) | null }) {
  const gateHold = queue.waiting === "gate" ? queue.hold : null;
  return (
    <View style={ui.card}>
      <Text style={ui.muted}>
        送信待ち {queue.messages.length} 件{queue.paused ? "（一時停止中）" : gateHold ? "（保留中）" : ""}
      </Text>
      {gateHold && <Text style={{ color: colors.warn, fontSize: 13 }}>保留中: {gateHold.reason}</Text>}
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
