// 新しいチャット（作成先の本体で、作成先の既定の選択で始める。共通なら共通の作業フォルダ）。送る前に作成先をチップで変えられる。
// 最初の指示の書きかけは本体ごとに端末に残す（作ったら消す）。入力欄の下に要約の行（AI は作成先のプロジェクトの AI）
import { useState } from "react";
import { Text, TextInput, View } from "react-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { EMPTY_GROUP_LAYOUT, type ProjectGroupLayout } from "@shared/projects/groups";
import type { Project } from "@shared/projects/types";
import { ChatTargetPicker } from "../../chat/ChatTargetPicker";
import { SummaryProposal, SummaryRow } from "../../chat/summary/DraftSummary";
import { summaryKeyOf, useDraftSummary } from "../../chat/summary/useDraftSummary";
import { withoutSent } from "../../lib/drafts";
import { loadProjectGroups } from "../../lib/hostApi";
import { useHostSession } from "../../state/hosts";
import { useHostQuery } from "../../state/useHostQuery";
import { useHostDrafts } from "../../state/drafts";
import { Button } from "../../ui/Button";
import { ui } from "../../ui/theme";

const NO_CHOICES: { projects: Project[]; groupLayout: ProjectGroupLayout } = { projects: [], groupLayout: EMPTY_GROUP_LAYOUT };

export default function NewChatScreen() {
  const { host, project } = useLocalSearchParams<{ host: string; project: string }>();
  const router = useRouter();
  const { session } = useHostSession(host);
  const [target, setTarget] = useState(Number(project));
  // 作成先の選択肢（読めなくても、URL の作成先でそのまま始められる。グループだけ読めなければ、グループなしの並びで出す）
  const { projects, groupLayout } = useHostQuery(
    session,
    "choices",
    async (client) => {
      const [projects, groupLayout] = await Promise.all([client.api("GET /api/projects"), loadProjectGroups(client).catch(() => EMPTY_GROUP_LAYOUT)]);
      return { projects, groupLayout };
    },
    { initial: NO_CHOICES, when: "now" },
  ).data;
  const [drafts, updateDrafts] = useHostDrafts(host);
  const text = drafts.newChat;
  const setText = (next: string) => updateDrafts((d) => ({ ...d, newChat: next }));
  // 作成先のプロジェクトが読めなければ AI が分からないので、要約は押せない
  const provider = projects.find((p) => p.id === target)?.provider ?? null;
  const summary = useDraftSummary({ session, summaryKey: summaryKeyOf(host, null), provider, unknownProvider: "作成先のプロジェクトを読めないので、要約に使う AI が分かりません", text, setText });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      const chat = await session.client.api("POST /api/projects/:projectId/chats", { params: { projectId: target }, body: { text: text.trim() } });
      updateDrafts((d) => withoutSent(d, text));
      summary.forget();
      router.replace(`/${encodeURIComponent(host)}/chat/${chat.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  return (
    <View style={[ui.screen, ui.pad]}>
      <Stack.Screen options={{ title: "新しいチャット" }} />
      <ChatTargetPicker projects={projects} groupLayout={groupLayout} value={target} onPick={setTarget} />
      <SummaryProposal s={summary} />
      <TextInput style={[ui.input, { minHeight: 140, textAlignVertical: "top" }]} multiline autoFocus placeholder="最初の指示を書く" placeholderTextColor="#666" value={text} onChangeText={setText} onSelectionChange={summary.onSelectionChange} />
      <SummaryRow s={summary} />
      <Button primary label="始める" disabled={!text.trim()} busy={busy} onPress={() => void start()} />
      {error && <Text style={ui.error}>{error}</Text>}
    </View>
  );
}
