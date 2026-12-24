// 完了待ちのシート（会話の見出しの印から開く。枠の形は片付けのシート PrCleanupSheet と同じ）。相手ごとに番号・名前・状態と理由を見せるだけで、
// 付け外しはパソコンの画面かチャットで行う。開いている間もチャットの今のタスクから描き、済んでいない相手がいなくなったら閉じる
import { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import type { ChatTask } from "@shared/chat/chatTask";
import { openWaitsOf, waitText, waitsLabel, type ChatTaskWait } from "@shared/chat/chatWaits";
import { Button } from "../ui/Button";
import { colors, ui } from "../ui/theme";

export function useTaskWaitsSheet(task: ChatTask | null) {
  const [opened, setOpened] = useState(false);
  const waits = task ? openWaitsOf(task) : [];
  // 描かないだけにすると、相手が作業に戻ったときにひとりでに開き直す
  const gone = opened && waits.length === 0;
  useEffect(() => {
    if (gone) setOpened(false);
  }, [gone]);
  const sheet = opened && waits.length > 0 ? <TaskWaitsSheet waits={waits} onClose={() => setOpened(false)} /> : null;
  return { waiting: waits.length > 0, open: () => setOpened(true), sheet };
}

function TaskWaitsSheet({ waits, onClose }: { waits: readonly ChatTaskWait[]; onClose: () => void }) {
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="閉じる" onPress={onClose} style={{ flex: 1, backgroundColor: "#0008" }} />
      <View style={{ maxHeight: "88%", backgroundColor: colors.elev, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderTopWidth: 1, borderColor: colors.border }}>
        <ScrollView contentContainerStyle={[ui.pad, { paddingBottom: 8 }]}>
          <Text style={ui.title}>{waitsLabel(waits)}</Text>
          {waits.map((w) => (
            <View key={w.number} style={{ gap: 2 }}>
              <Text style={ui.text}>{waitText(w)}</Text>
              {w.reason !== null && <Text style={ui.muted}>{w.reason}</Text>}
            </View>
          ))}
          <Text style={[ui.muted, { fontSize: 12 }]}>付ける・外すは、Mac の Kickoff のタスクの画面で行うか、チャットで AI に頼みます。</Text>
        </ScrollView>
        <View style={[ui.row, { padding: 16, paddingTop: 8, justifyContent: "flex-end" }]}>
          <Button label="閉じる" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}
