// 親の流れの中の子チャットのカード（読むだけ。押すと、その子チャットをふつうのチャットの画面で開く）と、入力欄の上の回答待ちの帯。
// 中身の決まりはパソコンのカードと同じ（childCardView・childCallsOf）。答える・送るのは子チャットの画面で
import { Pressable, Text, View } from "react-native";
import type { Approval } from "@shared/chat/approvalTypes";
import { STATE_LOOKS } from "@shared/chat/stateLooks";
import type { ChildCall } from "@shared/childChats/calls";
import { UNTITLED_CHAT_TITLE } from "@shared/chat/types";
import type { ChildCardView } from "../lib/childCards";
import { colors, ui } from "../ui/theme";
import { TONE_COLORS } from "../ui/colors";

export function ChildChatCard({ view, onOpen }: { view: ChildCardView; onOpen: () => void }) {
  const tone = TONE_COLORS[STATE_LOOKS[view.state].tone];
  const calling = view.state === "needs_input";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`子チャット「${view.title}」を開く`}
      onPress={onOpen}
      style={({ pressed }) => [
        { marginLeft: 14, borderRadius: 10, borderWidth: calling ? 2 : 1, borderColor: calling ? colors.warn : colors.accent, backgroundColor: colors.elev, paddingHorizontal: 10, paddingVertical: 8, gap: 4 },
        pressed && { backgroundColor: colors.hover },
      ]}
    >
      <View style={[ui.row, { gap: 6 }]}>
        <Text style={[ui.muted, { fontSize: 11 }]}>子チャット</Text>
        <Text style={[ui.text, { flexShrink: 1, fontWeight: "600" }]} numberOfLines={1}>
          {view.title}
        </Text>
        <Text style={{ color: view.state === "read" ? colors.muted : tone, fontSize: 12, fontWeight: calling ? "600" : "400" }}>● {view.stateLabel}</Text>
      </View>
      {!view.folded && view.spec.length > 0 && (
        <Text style={[ui.muted, { fontSize: 11 }]} numberOfLines={1}>
          {view.spec.map((item, i) => (
            <Text key={item.key} style={specItemStyle(item)}>
              {i > 0 ? " · " : ""}
              {item.text}
            </Text>
          ))}
        </Text>
      )}
      {view.line && (
        <Text style={ui.muted} numberOfLines={2}>
          <Text style={{ fontSize: 11 }}>{view.line.label}　</Text>
          <Text style={{ color: colors.text }}>{view.line.text}</Text>
        </Text>
      )}
    </Pressable>
  );
}

/** 入力欄の上の帯: 子孫のチャットが答えを待っている（自動では開かず、ここで知らせる。押すと、いちばん前から待っている子チャットを開く） */
export function ChildCallBand({ calls, onOpen }: { calls: readonly ChildCall<Approval>[]; onOpen: (chatId: number) => void }) {
  const lead = calls[0];
  if (!lead) return null;
  const name = [...lead.path, lead.chat.title].map((t) => t || UNTITLED_CHAT_TITLE).join(" › ");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`子チャット「${name}」が答えを待っています。開く`}
      onPress={() => onOpen(lead.chat.id)}
      style={({ pressed }) => [{ marginHorizontal: 12, marginBottom: 8, borderRadius: 8, borderWidth: 1, borderColor: colors.warn, paddingHorizontal: 12, paddingVertical: 8 }, pressed && { backgroundColor: colors.hover }]}
    >
      <Text style={ui.text} numberOfLines={1}>
        <Text style={{ color: colors.warn }}>● </Text>
        <Text style={{ fontWeight: "600" }}>{name}</Text>
        <Text style={{ color: colors.muted }}> が答えを待っています{calls.length > 1 ? `（ほか ${calls.length - 1} 件）` : ""}　›</Text>
      </Text>
    </Pressable>
  );
}

/** バッジの項目の見た目（パソコンと同じ: 親と違う・予定と違う実際の深さは太字、実際の深さがまだ届いていない予定は薄く） */
function specItemStyle(item: ChildCardView["spec"][number]) {
  return [item.differs && { color: colors.text, fontWeight: "700" as const }, item.changed && { fontWeight: "700" as const }, item.planned && { color: colors.faint }];
}
