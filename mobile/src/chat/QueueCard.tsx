// 送信待ちのカード（並んでいる指示と、外すボタン。作業場所を移す予約の行は ReservationCard。つながる前は見えるだけ）
import { Pressable, Text, View } from "react-native";
import type { QueueState } from "@shared/chat/chatLive";
import { queueActionOf } from "@shared/chat/queueActions";
import { staysPaused } from "@shared/chat/queueHold";
import { isMoveRow } from "@shared/chat/reservation";
import { QUEUE_ACTION_LABELS } from "@shared/chat/types";
import { colors, ui } from "../ui/theme";
import { ReservationCard, type ReservationActions } from "./ReservationCard";

/** working = 別の指示が作業中か */
export function QueueCard({ queue, working, onRemove, reservation }: { queue: QueueState; working: boolean; onRemove: ((queueId: string) => void) | null; reservation: ReservationActions | null }) {
  return (
    <View style={ui.card}>
      <Text style={ui.muted}>送信待ち {queue.messages.length} 件{staysPaused(queue) ? "（一時停止中）" : ""}</Text>
      {queue.messages.map((m, i) => {
        if (isMoveRow(m)) return <ReservationCard key={m.id} row={m} ahead={i} queue={queue} working={working} actions={reservation} />;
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
