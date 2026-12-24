// 片付けのボトムシート（パソコンの片付けのダイアログと同じ中身を、画面の下からせり上げて出す）: ワークツリー（ブランチも消す / ワークツリーだけ消す / 残す）と、
// そのワークツリーのチャット（子チャットも。アーカイブ / 削除 / そのまま）・消すときのチェック・注意・「次回から表示しない」。決め方はパソコンと同じ @shared/worktrees/prNotice。
// 「片付ける」で、失うものがあれば Alert でもう 1 回確かめてから本体に頼み、すぐ閉じる（済んだ・失敗はプッシュで届く）。「あとで」はこの端末だけに覚える
import { useState } from "react";
import { Alert, Modal, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { CHAT_CLEANUP_ACTION_LABELS, effectiveChatCleanup, type ChatCleanupAction } from "@shared/chat/chatCleanup";
import { familyOrder, pinnedInFamilies } from "@shared/chat/family";
import type { Chat } from "@shared/chat/types";
import type { WorktreePrNotice } from "@shared/git/types";
import { closeTerminalsCheck, downVolumesCheck, dropConnectionsCheck, type RemovalCheck } from "@shared/worktrees/removal";
import {
  PR_CHAT_ACTION_ORDER,
  PR_WORKTREE_ACTIONS,
  PR_WORKTREE_ACTION_LABELS,
  defaultWorktreeAction,
  isPrNoticeChat,
  prNoticeBlocked,
  prNoticeBranchHeld,
  prNoticeDoesNothing,
  prNoticeTitle,
  prNoticeWarnings,
  type PrWorktreeAction,
} from "@shared/worktrees/prNotice";
import { cleanupBodyOf, riskConfirmText } from "../lib/prCleanup";
import type { HostSession } from "../state/hostSession";
import { Button } from "../ui/Button";
import { colors, ui } from "../ui/theme";
import { usePrCleanupFacts } from "./usePrCleanup";

interface SheetProps {
  session: HostSession | null;
  notice: WorktreePrNotice;
  projectName: string;
  /** 本体のチャット（そのワークツリーのものを拾う） */
  chats: readonly Chat[];
  onClose: () => void;
}

export function PrCleanupSheet({ session, notice, projectName, chats, onClose }: SheetProps) {
  const facts = usePrCleanupFacts(session, notice);
  const mine = chats.filter((c) => isPrNoticeChat(c, notice));
  const running = mine.filter((c) => c.status === "running").length;
  const [worktreeAction, setWorktreeAction] = useState<PrWorktreeAction>(defaultWorktreeAction(notice));
  const [chatAction, setChatAction] = useState<ChatCleanupAction>("archive");
  const [downVolumes, setDownVolumes] = useState(true);
  const [dropConnections, setDropConnections] = useState(true);
  const [closeTerminals, setCloseTerminals] = useState(true);
  const [stopWatching, setStopWatching] = useState(false);
  const effectiveChatAction = effectiveChatCleanup(mine.length, chatAction);
  // 別の作業場所にいる子孫・アーカイブ済みの子の下も、親と一緒に片付くので数える
  const known = [...chats, ...facts.archived];
  const pinned = pinnedInFamilies(mine, (id) => chats.filter((c) => c.id === id).flatMap((c) => familyOrder(c, known).slice(1)));
  const warnings = prNoticeWarnings(facts.info ?? undefined, running, pinned, worktreeAction, effectiveChatAction);
  const nothing = prNoticeDoesNothing(worktreeAction, effectiveChatAction);
  const blocked = prNoticeBlocked(running, worktreeAction, effectiveChatAction) || prNoticeBranchHeld(facts.info ?? undefined, worktreeAction);
  const removing = worktreeAction !== "keep";
  const volumes = downVolumesCheck(facts.env);
  const connections = dropConnectionsCheck(facts.info?.db_connections ?? []);
  const terminals = closeTerminalsCheck(facts.info?.terminals ?? []);
  const merged = notice.pr.state === "MERGED";
  const api = session?.client.api;

  // どのボタンで閉じても「次回から表示しない」を効かせる
  const stopIfChosen = () => {
    if (stopWatching && api) void api("POST /api/projects/:projectId/worktree-prs/stop-watching", { params: { projectId: notice.project_id } }).catch(() => undefined);
  };
  const close = () => {
    stopIfChosen();
    onClose();
  };
  const submit = () => {
    if (!api) return;
    const body = cleanupBodyOf({ worktreeAction, chatAction: effectiveChatAction, downVolumes, dropConnections, closeTerminals }, facts.info, { volumes: volumes !== null, connections: connections !== null, terminals: terminals !== null });
    const params = { projectId: notice.project_id, prNumber: notice.pr.number };
    // 見張りを切るのは、片付けを受けてもらってから（先に切るとコアがそのプロジェクトの知らせを捨て、片付けが 404 になる。
    // 始められなかったときは知らせを残し、印から選び直せるようにする）
    const send = () => {
      onClose();
      void api("POST /api/projects/:projectId/worktree-prs/:prNumber/cleanup", { params, body }).then(stopIfChosen, (e: unknown) =>
        Alert.alert("片付けを始められませんでした", e instanceof Error ? e.message : String(e)),
      );
    };
    const risk = riskConfirmText(facts.info, worktreeAction);
    if (!risk) return send();
    Alert.alert("消すと失うものがあります", risk, [
      { text: "やめる", style: "cancel" },
      { text: "片付ける", style: "destructive", onPress: send },
    ]);
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={close}>
      <Pressable accessibilityLabel="あとで" onPress={close} style={{ flex: 1, backgroundColor: "#0008" }} />
      <View style={{ maxHeight: "88%", backgroundColor: colors.elev, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderTopWidth: 1, borderColor: colors.border }}>
        <ScrollView contentContainerStyle={[ui.pad, { paddingBottom: 8 }]}>
          <Text style={[ui.title, { color: merged ? colors.chart4 : colors.ng }]}>{prNoticeTitle(notice)}</Text>
          <Text style={ui.muted}>
            {projectName} のワークツリー「{notice.branch}」の PR です。
            {merged ? "ワークツリーを片付けて、本体を最新にできます。" : "マージされていないので、作業を失わないよう、初めはブランチを残します。"}
          </Text>
          <Text style={ui.text} numberOfLines={2}>
            #{notice.pr.number} {notice.pr.title}
          </Text>
          <Text style={[ui.muted, { fontWeight: "600", marginTop: 6 }]}>ワークツリー</Text>
          <Choices value={worktreeAction} options={PR_WORKTREE_ACTIONS} labels={PR_WORKTREE_ACTION_LABELS} onChange={setWorktreeAction} />
          <Text style={[ui.muted, { fontSize: 11 }]} numberOfLines={2}>
            {notice.worktree}
          </Text>
          {removing && volumes && <Check check={volumes} value={downVolumes} onChange={setDownVolumes} />}
          {removing && connections && <Check check={connections} value={dropConnections} onChange={setDropConnections} />}
          {removing && terminals && <Check check={terminals} value={closeTerminals} onChange={setCloseTerminals} />}
          {mine.length > 0 && (
            <>
              <Text style={[ui.muted, { fontWeight: "600", marginTop: 6 }]}>このワークツリーのチャット {mine.length} 件（子チャットも）</Text>
              <Choices value={chatAction} options={PR_CHAT_ACTION_ORDER} labels={CHAT_CLEANUP_ACTION_LABELS} onChange={setChatAction} />
              {removing && effectiveChatAction === "keep" && <Text style={ui.muted}>そのままにしたチャットは、続きを本体で進めます。</Text>}
            </>
          )}
          {warnings.map((w) => (
            <Text key={w} style={[ui.muted, { color: colors.warn }]}>
              {w}
            </Text>
          ))}
          <Check
            check={{ label: "次回から表示しない", initial: false, help: (on) => (on ? `${projectName} のワークツリーの PR を見張るのをやめます。マージ済みの印も出なくなります。Mac のプロジェクトの設定の「GitHub」で戻せます。` : "") }}
            value={stopWatching}
            onChange={setStopWatching}
          />
        </ScrollView>
        <View style={[ui.row, { padding: 16, paddingTop: 8, justifyContent: "flex-end" }]}>
          <Button label="あとで" onPress={close} />
          <Button primary label={nothing ? "このままにする" : "この内容で片付ける"} disabled={blocked || facts.loading} busy={facts.loading} onPress={nothing ? close : submit} />
        </View>
      </View>
    </Modal>
  );
}

/** 3 つから 1 つを選ぶ（パソコンの Segmented と同じ並び） */
function Choices<T extends string>({ value, options, labels, onChange }: { value: T; options: readonly T[]; labels: Record<T, string>; onChange: (v: T) => void }) {
  return (
    <View style={{ flexDirection: "row", borderWidth: 1, borderColor: colors.border, borderRadius: 8, overflow: "hidden" }}>
      {options.map((o) => (
        <Pressable key={o} accessibilityRole="radio" accessibilityState={{ selected: o === value }} onPress={() => onChange(o)} style={{ flex: 1, paddingVertical: 9, alignItems: "center", backgroundColor: o === value ? colors.accent : "transparent" }}>
          <Text style={[ui.text, { fontSize: 13 }]}>{labels[o]}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** チェック（パソコンの CheckField と同じ名前と説明。選んでいる間だけ説明が変わる） */
function Check({ check, value, onChange }: { check: RemovalCheck; value: boolean; onChange: (v: boolean) => void }) {
  const help = check.help(value);
  return (
    <View style={{ gap: 2 }}>
      <View style={ui.row}>
        <Text style={[ui.text, { flex: 1 }]}>{check.label}</Text>
        <Switch accessibilityLabel={check.label} value={value} onValueChange={onChange} />
      </View>
      {help !== "" && <Text style={ui.muted}>{help}</Text>}
    </View>
  );
}
