// 送信待ちの中の、作業場所を移してから送る予約の行: 様子・移ったら送る文・進めるとやめるのボタン。文とボタンの決まりはパソコンと同じ reservationViewOf。
// 予約を新しく作る・移す先を直すのはパソコンだけ（スマホの［やり直す］は同じ内容でやり直す）
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, Text, View } from "react-native";
import { isUnreadableMove, type ReservedRow } from "@shared/chat/reservation";
import { overtakeNote, RESERVATION_BUSY_NOTE, RESERVATION_LEAVE_NOTE, reservationViewOf, type ReservationContext } from "@shared/chat/reservationView";
import type { HostSession } from "../state/hostSession";
import { colors, ui } from "../ui/theme";

/** 予約の操作（どれも行の ID を渡す。別の画面で変わったあとの予約には効かせない） */
export interface ReservationActions {
  start: (id: string) => Promise<unknown>;
  cancel: (id: string, leave?: boolean) => Promise<unknown>;
}

/** 前に指示が残っているときは、カードが確かめてから呼ぶ（なので confirmed を付ける） */
export const reservationActions = ({ api }: HostSession["client"], chatId: number): ReservationActions => ({
  start: (id) => api("POST /api/chats/:chatId/reservation/start", { params: { chatId }, body: { id, confirmed: true } }),
  cancel: (id, leave = false) => api("POST /api/chats/:chatId/reservation/cancel", { params: { chatId }, body: { id, ...(leave ? { leave } : {}) } }),
});

export function ReservationCard({ row, ahead, queue, working, actions }: { row: ReservedRow; ahead: number; queue: ReservationContext["queue"]; working: boolean; actions: ReservationActions | null }) {
  const [asking, setAsking] = useState(false);
  const view = reservationViewOf(row, { queue, ahead, working });
  const run = (failed: string, action: () => Promise<unknown>) => {
    setAsking(true);
    void action()
      .catch((e: unknown) => Alert.alert(failed, e instanceof Error ? e.message : String(e)))
      .finally(() => setAsking(false));
  };
  const { cancel, leave } = view;
  // 移す先を読めない予約は、同じ内容ではやり直せない（コアも断る）
  const unreadable = isUnreadableMove(row.move);
  const start = unreadable ? null : view.start;
  const begin = () => {
    const send = () => run("進められませんでした", () => actions!.start(row.id));
    const note = overtakeNote(ahead);
    if (!start || note === null) return send();
    Alert.alert("先に移りますか？", `${note}。止めたまま残し、予約だけを先に動かします。`, [
      { text: "戻る", style: "cancel" },
      { text: start.label, onPress: send },
    ]);
  };
  return (
    <View style={{ gap: 6 }}>
      <View style={ui.row}>
        {view.working && <ActivityIndicator size="small" color={colors.muted} />}
        <Text style={[ui.text, { flex: 1 }]}>{view.text}</Text>
      </View>
      {view.error !== null && <Text style={ui.error}>{view.error}</Text>}
      {unreadable && <Text style={ui.muted}>パソコンの Kickoff で移す先を選び直してください</Text>}
      {start?.kind === "retry" && row.move.fix !== null && <Text style={ui.muted}>同じ内容でやり直します。名前や移す先を直すのは、パソコンの Kickoff で行います</Text>}
      {!row.move.move_only && (
        <Text style={ui.muted} numberOfLines={3}>
          {row.move.stage === "moved" ? "送る文" : "移ったら送ります"}: {row.gate ? `[${row.gate.label}] ` : ""}
          {row.text || "（添付だけ）"}
        </Text>
      )}
      {actions && (start || cancel !== null) && (
        <View style={ui.row}>
          {start && (
            <Pressable onPress={begin} disabled={asking || start.blocked} style={[ui.button, ui.buttonPrimary, { opacity: asking || start.blocked ? 0.5 : 1 }]}>
              <Text style={ui.buttonText}>{start.label}</Text>
            </Pressable>
          )}
          {cancel !== null && (
            <Pressable onPress={() => run("やめられませんでした", () => actions.cancel(row.id))} disabled={asking} style={[ui.button, { opacity: asking ? 0.5 : 1 }]}>
              <Text style={ui.buttonText}>{cancel}</Text>
            </Pressable>
          )}
          {leave !== null && (
            <Pressable onPress={() => run("外せませんでした", () => actions.cancel(row.id, true))} disabled={asking} style={[ui.button, { opacity: asking ? 0.5 : 1 }]}>
              <Text style={ui.buttonText}>{leave}</Text>
            </Pressable>
          )}
        </View>
      )}
      {actions && leave !== null && <Text style={ui.muted}>［{leave}］: {RESERVATION_LEAVE_NOTE}</Text>}
      {start?.blocked && <Text style={ui.muted}>{RESERVATION_BUSY_NOTE}</Text>}
    </View>
  );
}
