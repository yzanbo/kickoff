// 本体のチャット一覧（共通を先頭にプロジェクトごと。グループの見出しで区切り、押すと畳む。回答待ち → 作業中 → 未読 → 最後に動いた順）。押すとチャットへ。
// いちばん上の「新しいチャット」は共通に作る（送る前に作成先を変えられる）。節ごとに新しいチャット・ターミナル。ワークツリーの PR の印を押すと片付けのボトムシート
import { useMemo } from "react";
import { progressOf, progressText } from "@shared/chat/chatProgress";
import { STATE_LOOKS } from "@shared/chat/stateLooks";
import type { WorktreePrNotice } from "@shared/git/types";
import { isActiveUserProject, isCommonProject } from "@shared/projects/kinds";
import { Pressable, SectionList, Text, View } from "react-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { ChatLabel } from "../../chat/ChatLabel";
import { ChatProgressFill } from "../../chat/ChatProgressFill";
import { ProjectGroupHead } from "../../chat/ProjectGroupHead";
import { PrNoticeMark } from "../../chat/PrNoticeMark";
import { TaskWaitLine } from "../../chat/TaskWaitMark";
import { usePrNoticeSheet } from "../../chat/usePrNoticeSheet";
import { chatSections, newChatTarget, prNoticeOf } from "../../lib/hostState";
import { useClosedGroups } from "../../state/closedGroups";
import { useHosts } from "../../state/hosts";
import { useHostState } from "../../state/useHostState";
import { ConnectionNotice } from "../../ui/ConnectionNotice";
import { Button } from "../../ui/Button";
import { TONE_COLORS } from "../../ui/colors";
import { colors, ui } from "../../ui/theme";


export default function ChatListScreen() {
  const { host } = useLocalSearchParams<{ host: string }>();
  const router = useRouter();
  const { hosts } = useHosts();
  const record = hosts.find((h) => h.host_id === host);
  const { session, connection, state, error } = useHostState(host);
  // ワークツリーの PR の印から開く片付けのボトムシート
  const prSheet = usePrNoticeSheet(host, session, state);
  const [closedGroups, toggleGroup] = useClosedGroups(host);
  const sections = useMemo(() => chatSections(state, closedGroups).map((s) => ({ ...s, data: s.rows })), [state, closedGroups]);
  const target = newChatTarget(state);
  const noUserProjects = connection.kind === "open" && sections.length > 0 && !state.projects.some(isActiveUserProject);
  const base = `/${encodeURIComponent(host)}`;
  return (
    <View style={ui.screen}>
      <Stack.Screen options={{ title: record?.name ?? "本体" }} />
      <ConnectionNotice state={connection} />
      {error && <Text style={[ui.error, { padding: 12 }]}>{error}</Text>}
      <SectionList
        sections={sections}
        keyExtractor={(row) => String(row.chat.id)}
        contentContainerStyle={{ paddingBottom: 24 }}
        ListHeaderComponent={target !== null ? <Button primary label="新しいチャット" onPress={() => router.push(`${base}/new?project=${target}`)} style={{ marginHorizontal: 16, marginTop: 12 }} /> : undefined}
        renderSectionHeader={({ section: { group, project } }) => (
          <>
            {group && <ProjectGroupHead head={group} onToggle={() => toggleGroup(group.id, state.groupLayout)} />}
            {project && (
              <View style={[ui.row, { paddingHorizontal: 16, paddingTop: 18, paddingBottom: 6, backgroundColor: colors.bg }]}>
                <Text style={[ui.muted, { flex: 1, fontWeight: "600" }]}>{project.name}</Text>
                <Pressable onPress={() => router.push(`${base}/new?project=${project.id}`)} hitSlop={10}>
                  <Text style={{ color: colors.accent }}>＋ 新しいチャット</Text>
                </Pressable>
                <Pressable onPress={() => router.push(`${base}/terminals?project=${project.id}`)} hitSlop={10}>
                  <Text style={{ color: colors.accent, marginLeft: 12 }}>ターミナル</Text>
                </Pressable>
              </View>
            )}
          </>
        )}
        renderSectionFooter={({ section }) =>
          section.project && isCommonProject(section.project) && section.rows.length === 0 ? <Text style={[ui.muted, { paddingHorizontal: 16, paddingVertical: 8 }]}>どのプロジェクトにも属さない相談・調べものはここで。始めたチャットは、ここに並びます。</Text> : null
        }
        renderItem={({ item }) => {
          // 一覧には親のないチャットだけが並ぶので、チャットに添えた進みをそのまま塗る（子チャットの作業なら、親の行に）
          const progress = progressOf(item.chat);
          return (
            <Pressable accessibilityValue={progress ? { text: progressText(progress) } : undefined} onPress={() => router.push(`${base}/chat/${item.chat.id}`)} style={({ pressed }) => [{ paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderColor: colors.border }, pressed && { backgroundColor: colors.hover }]}>
              <ChatProgressFill progress={progress} />
              <View style={ui.row}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: TONE_COLORS[STATE_LOOKS[item.state].tone] }} />
                <ChatLabel chat={item.chat} nameStyle={ui.text} style={{ flexShrink: 1 }} />
                <RowPrMark notice={prNoticeOf(state.prNotices, item.chat)} onOpen={prSheet.open} />
                <View style={{ flex: 1 }} />
                {item.state !== "read" && <Text style={[ui.muted, { color: TONE_COLORS[STATE_LOOKS[item.state].tone] }]}>{STATE_LOOKS[item.state].label}</Text>}
              </View>
              <TaskWaitLine task={item.chat.task} />
            </Pressable>
          );
        }}
        ListEmptyComponent={connection.kind === "open" ? <Text style={[ui.muted, { padding: 16 }]}>プロジェクトがありません</Text> : undefined}
        ListFooterComponent={noUserProjects ? <Text style={[ui.muted, { padding: 16 }]}>プロジェクトがまだありません</Text> : undefined}
      />
      {prSheet.sheet}
    </View>
  );
}

/** 一覧の行の名前の後ろの印（ワークツリーの PR がマージされた・閉じられた。なければ出さない） */
function RowPrMark({ notice, onOpen }: { notice: WorktreePrNotice | null; onOpen: (n: WorktreePrNotice) => void }) {
  return notice ? <PrNoticeMark notice={notice} iconOnly onPress={() => onOpen(notice)} /> : null;
}
