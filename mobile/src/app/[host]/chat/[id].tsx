// チャット: 会話（メインエージェントの発言・ツールの 1 行・終わり・子チャットのカード）・回答待ち（承認・質問）・AI が作業場所を移す予約・送信待ち・プロジェクトの信頼の確かめ・入力欄・ワークツリーの PR の印と片付けのボトムシート・完了待ちの印とシート。
// 子チャットのカードは読むだけで、押すとその子チャットを開く。子孫の回答待ちは入力欄の上の回答待ちの知らせで伝え、子チャットの作業の終わりからは「親チャットに渡す」
// 見出し（チャット名）の長押しで「未読にする / 既読にする」、ボタンで既読にする設定では一番下に既読ボタン（既読なら既読の表示）
import { useEffect, useMemo } from "react";
import { Alert, FlatList, KeyboardAvoidingView, Pressable, Text, View } from "react-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { ApprovalCard } from "../../../chat/ApprovalCard";
import { ChatLabel } from "../../../chat/ChatLabel";
import { ChildCallNotice, ChildChatCard } from "../../../chat/ChildChatCard";
import { useChildCards } from "../../../chat/useChildCards";
import { Composer } from "../../../chat/Composer";
import { QueueCard } from "../../../chat/QueueCard";
import { reservationActions } from "../../../chat/ReservationCard";
import { ReadPill } from "../../../chat/ReadPill";
import { WorkplaceMoveCard } from "../../../chat/WorkplaceMoveCard";
import { TrustConfirm } from "../../../chat/TrustConfirm";
import { useChatTrust } from "../../../chat/useChatTrust";
import { ReplyText, VisualView } from "../../../chat/RichView";
import { useChat } from "../../../chat/useChat";
import { useReadState } from "../../../chat/useReadState";
import { PrNoticeMark } from "../../../chat/PrNoticeMark";
import { TaskWaitMark } from "../../../chat/TaskWaitMark";
import { usePrNoticeSheet } from "../../../chat/usePrNoticeSheet";
import { useTaskWaitsSheet } from "../../../chat/useTaskWaitsSheet";
import { prNoticeOf } from "../../../lib/hostState";
import { PROVIDER_LABELS } from "@shared/settings/types";
import { chatLabelText } from "@shared/chat/chatLabel";
import { chatRestrictions, restrictionNotice } from "@shared/chat/restrictionNotice";
import { isCommonProjectIn } from "@shared/projects/kinds";
import { childCallsOf } from "@shared/childChats/calls";
import { latestTurnRuntime } from "@shared/chat/turnRuntime";
import { providerCan } from "@shared/ai/providers";
import { blockReason, type TrustRequest } from "@shared/projectTrust/confirm";
import { mcpKey, trustConfirmOf } from "@shared/projectTrust/found";
import type { HandoffVia } from "@shared/chat/chatEvent";
import { answeredByCard } from "@shared/chat/approvalTypes";
import { isBusyPhase } from "@shared/chat/chatLive";
import { isUnplaced } from "@shared/chat/reservation";
import { childCardView, withChildCards } from "../../../lib/childCards";
import { timelineOf, type TimelineItem } from "../../../lib/timeline";
import { useHostState } from "../../../state/useHostState";
import { useHostDrafts } from "../../../state/drafts";
import { pruneQuestions } from "../../../lib/drafts";
import { ConnectionNotice } from "../../../ui/ConnectionNotice";
import { colors, ui } from "../../../ui/theme";

export default function ChatScreen() {
  const { host, id } = useLocalSearchParams<{ host: string; id: string }>();
  const chatId = Number(id);
  const { session, connection, state } = useHostState(host);
  const { chat, events, live, approvals, hasEarlier, streaming, error, loadEarlier } = useChat(session, chatId);
  const read = useReadState(session, chat, events, approvals.length > 0);
  const router = useRouter();
  // 直接の子チャット（流れの中にカードを出す）と、コアが作るカード用の要約
  const children = useMemo(() => state.chats.filter((c) => c.parent_chat_id === chatId), [state.chats, chatId]);
  const cards = useChildCards(session, chatId);
  const parentRuntime = useMemo(
    () => (chat ? latestTurnRuntime(events, { actualEffort: providerCan(chat.provider, "actual_effort") }) : null),
    [events, chat?.provider],
  );
  const items = useMemo(() => withChildCards(timelineOf(events, chat?.provider), children, hasEarlier).reverse(), [events, chat?.provider, children, hasEarlier]);
  // 子孫のチャットからの呼びかけ（回答待ち）。自動では開かず、入力欄の上の回答待ちの知らせで伝える
  const calls = childCallsOf(chatId, (id) => state.chats.filter((c) => c.parent_chat_id === id), state.approvals);
  const openChat = (id: number) => router.push(`/${encodeURIComponent(host)}/chat/${id}`);
  // ワークツリーの PR の印（見出しの名前の下）と片付けのボトムシート（この端末でまだ開いていなければ 1 回だけひとりでに開く）
  const prNotice = chat ? prNoticeOf(state.prNotices, chat) : null;
  // タスクの完了待ちの印（見出しの名前の下）と、押して開くシート。出している間は、片付けのシートをひとりでに開かない
  const waitsSheet = useTaskWaitsSheet(chat?.task ?? null);
  const prSheet = usePrNoticeSheet(host, session, state, prNotice, waitsSheet.covers);
  const running = chat?.status === "running";
  const client = session?.client;
  // 回答待ちを読んだ・変わったら、一覧にない質問の書きかけを消す（チャットを読む前は消さない）
  const [, updateDrafts] = useHostDrafts(host);
  const loaded = chat !== null;
  useEffect(() => {
    if (loaded) updateDrafts((d) => pruneQuestions(d, chatId, new Set(approvals.map((a) => a.id))));
  }, [loaded, approvals, chatId, updateDrafts]);
  // 共通のチャットは、チャットでオフにしても制限が効くので知らせない（パソコンの入力欄と同じ判定）
  const common = chat ? isCommonProjectIn(state.projects, chat.project_id) : false;
  const restrictions = chat ? chatRestrictions(chat, common) : null;
  const notice = restrictions ? restrictionNotice(restrictions.sandboxEnabled, restrictions.editScopeEnabled) : "";
  // プロジェクトの信頼の確かめ（パソコンと同じ決まり。信頼するか・増えた MCP を使うか決めるまで送れない。届くまでは出さない）
  const trust = useChatTrust(session, chatId, running, chat?.worktree_path);
  // 新しいチャットの初めの作業場所を用意している間は、チャットの場所がまだ本体のまま（パソコンの入力欄と同じく、本体の信頼の確かめを出さない）
  const placing = live !== null && isUnplaced(live.queue.messages);
  const trustConfirm =
    chat && trust.value && !placing
      ? trustConfirmOf({ trust: trust.value.trust.trust, found: trust.value.found, decisions: trust.value.trust.mcps, provider: chat.provider, stopsEach: providerCan(chat.provider, "mcp_stop_each") }, new Set(trust.value.stopped.map(mcpKey)))
      : null;
  const providerLabel = chat ? PROVIDER_LABELS[chat.provider] : "";
  const sendTrust = async (request: TrustRequest) => {
    if (!client || !chat) return;
    const params = { projectId: chat.project_id };
    trust.setTrust(
      request.kind === "decide"
        ? await client.api("PUT /api/projects/:projectId/trust", { params, body: request.body })
        : await client.api("POST /api/projects/:projectId/trust/mcps", { params, body: { answers: request.answers } }),
    );
  };
  return (
    <KeyboardAvoidingView style={ui.screen} behavior="padding">
      <Stack.Screen
        options={{
          title: chat ? chatLabelText(chat, "ui") : "チャット",
          // タスクのチャットは、一覧と同じく番号と状態のバッジを添える
          headerTitle: ({ children }) => (
            <Pressable onLongPress={read.openMenu} accessibilityHint="長押しで未読にする・既読にする" style={{ flexShrink: 1 }}>
              {chat ? (
                <View style={{ gap: 2 }}>
                  <ChatLabel chat={chat} nameStyle={ui.title} />
                  {/* 印がなければ空の行の高さも間も取らない */}
                  {(prNotice || waitsSheet.waiting) && (
                    <View style={[ui.row, { gap: 6, minWidth: 0 }]}>
                      {prNotice && <PrNoticeMark notice={prNotice} onPress={() => prSheet.open(prNotice)} />}
                      <TaskWaitMark task={chat.task} onPress={waitsSheet.open} />
                    </View>
                  )}
                </View>
              ) : (
                <Text style={ui.title} numberOfLines={1}>
                  {children}
                </Text>
              )}
            </Pressable>
          ),
        }}
      />
      <ConnectionNotice state={connection} />
      {error && <Text style={[ui.error, { padding: 12 }]}>{error}</Text>}
      <FlatList
        inverted
        data={items}
        keyExtractor={(item) => `${item.kind}:${item.id}`}
        contentContainerStyle={{ padding: 12, gap: 10 }}
        onScroll={read.onScroll}
        scrollEventThrottle={100}
        onScrollBeginDrag={read.onDragStart}
        onScrollEndDrag={read.onDragEnd}
        onMomentumScrollEnd={read.onMomentumEnd}
        onTouchEnd={read.onTouch}
        renderItem={({ item }) => {
          if (item.kind === "child") {
            const child = children.find((c) => c.id === item.id);
            if (!child) return null;
            const view = childCardView(child, chat, cards.find((c) => c.chat_id === child.id) ?? null, state.approvals.find((a) => a.chat_id === child.id) ?? null, parentRuntime);
            return <ChildChatCard view={view} onOpen={() => openChat(child.id)} />;
          }
          return (
            <Item
              item={item}
              onPrompt={client ? (t) => confirmPrompt(t, () => void client.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: t, when: "later" } })) : undefined}
              // 子チャットの、最後まで終わった作業の最後の返答を親チャットに渡す
              onHandBack={client && chat?.parent_chat_id != null && !chat.archived_at ? (turnEventId) => confirmHandBack((via) => client.api("POST /api/chats/:chatId/handoff", { params: { chatId }, body: { via, turn_event_id: turnEventId } })) : undefined}
            />
          );
        }}
        ListHeaderComponent={
          <View style={{ gap: 10 }}>
            {streaming ? <Text style={[ui.text, { opacity: 0.8 }]}>{streaming}</Text> : running ? <Text style={ui.muted}>作業中…</Text> : null}
            {approvals.filter(answeredByCard).map((a) => (
              <ApprovalCard key={a.id} hostId={host} approval={a} onResolve={(d) => (client ? client.api("POST /api/approvals/:approvalId", { params: { approvalId: a.id }, body: d }) : Promise.resolve())} />
            ))}
            {live?.workplace_move && <WorkplaceMoveCard move={live.workplace_move} onCancel={client ? () => client.api("DELETE /api/chats/:chatId/workplace-move", { params: { chatId } }) : null} />}
            {live && live.queue.messages.length > 0 && (
              <QueueCard
                queue={live.queue}
                working={isBusyPhase(live.phase)}
                onRemove={client ? (queueId) => void client.api("POST /api/chats/:chatId/queue", { params: { chatId }, body: { commands: [{ op: "remove", ids: [queueId] }] } }) : null}
                reservation={client ? reservationActions(client, chatId) : null}
              />
            )}
          </View>
        }
        ListFooterComponent={
          hasEarlier ? (
            <Pressable onPress={() => void loadEarlier()} style={{ padding: 12, alignItems: "center" }}>
              <Text style={{ color: colors.accent }}>さらに前を読む</Text>
            </Pressable>
          ) : undefined
        }
      />
      <ChildCallNotice calls={calls} onOpen={openChat} />
      {read.readPill && <ReadPill kind={read.readPill} onPress={read.markSeen} />}
      {notice !== "" && <Text style={[ui.error, { paddingHorizontal: 12 }]}>{notice}</Text>}
      {trustConfirm && trust.value && <TrustConfirm trustConfirm={trustConfirm} found={trust.value.found} providerLabel={providerLabel} onSend={client ? sendTrust : null} />}
      {prSheet.sheet}
      {waitsSheet.sheet}
      {client && (
        <Composer
          hostId={host}
          chatId={chatId}
          running={running}
          stopping={live?.stopping ?? false}
          onSend={async (t) => void (await client.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: t } }))}
          onTell={async (t) => void (await client.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: t, when: "now" } }))}
          onQueue={async (t) => void (await client.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: t, when: "later" } }))}
          onCancel={() => client.api("POST /api/chats/:chatId/cancel", { params: { chatId } })}
          blocked={blockReason(trustConfirm, providerLabel)}
          provider={chat?.provider ?? null}
        />
      )}
    </KeyboardAvoidingView>
  );
}

/**
 * 図の中のボタンから届いた発言を、確かめてから送る（作業していなければすぐ送り、作業中なら送信待ちに入れる = queue）。
 * 押したかは中のページも見るが、WebView では外から確かめられないので、送る前に文を見せて聞く
 */
function confirmPrompt(text: string, send: () => void) {
  Alert.alert("図から送る", text.length > 300 ? `${text.slice(0, 300)}…` : text, [
    { text: "やめる", style: "cancel" },
    { text: "送る", onPress: send },
  ]);
}

/**
 * 子チャットの作業の最後の返答を、親チャットに渡す（渡し方を選んでから。入力欄に入れるはパソコンの画面で）。
 * 渡すと、本体が親の発言に出どころを付け、子チャットを既読にする
 */
function confirmHandBack(hand: (via: HandoffVia) => Promise<unknown>) {
  const run = (via: HandoffVia) => void hand(via).catch((e: unknown) => Alert.alert("親チャットに渡せませんでした", e instanceof Error ? e.message : String(e)));
  Alert.alert("親チャットに渡す", "この作業の最後の答えを、そのまま親チャットに渡します。", [
    { text: "やめる", style: "cancel" },
    { text: "送信待ちに入れる", onPress: () => run("queue") },
    { text: "今すぐ送る", onPress: () => run("send") },
  ]);
}

/** 1 行。onPrompt: 図の中のボタンから届いた発言を送る。onHandBack: 子チャットの作業の終わりから、親チャットに渡す */
function Item({ item, onPrompt, onHandBack }: { item: Exclude<TimelineItem, { kind: "child" }>; onPrompt?: (text: string) => void; onHandBack?: (turnEventId: number) => void }) {
  switch (item.kind) {
    case "user":
      return (
        <View style={{ alignSelf: "flex-end", maxWidth: "88%", backgroundColor: colors.strong, borderRadius: 12, padding: 10 }}>
          {item.note && <Text style={[ui.muted, { fontSize: 11 }]}>{item.note}</Text>}
          <Text style={ui.text}>{item.text}</Text>
        </View>
      );
    case "assistant":
      // 数式を含む返答は WebView で（数式だけを KaTeX で描く）
      return (
        <View>
          {item.provider && <Text style={[ui.muted, { fontSize: 11 }]}>{PROVIDER_LABELS[item.provider]}</Text>}
          <ReplyText text={item.text} math={item.math} />
        </View>
      );
    case "visual":
      return item.visual ? (
        <VisualView visual={item.visual} unknownOwner={item.unknownOwner} onPrompt={onPrompt} />
      ) : (
        <View style={{ alignItems: "center", gap: 2 }}>
          <Text style={[item.failed ? ui.error : ui.muted, { textAlign: "center" }]}>{item.text}</Text>
          {item.unknownOwner && <Text style={[ui.muted, { fontSize: 11 }]}>描いた AI は不明</Text>}
        </View>
      );
    case "tool":
      return (
        <View>
          <Text style={[ui.muted, { fontFamily: "monospace" }]} numberOfLines={2}>
            {item.state === "running" ? "…" : item.state === "ok" ? "✓" : "✕"} {item.summary ? `${item.name}: ${item.summary}` : item.name}
          </Text>
          {/* AI が出したタスクの確かめは、押すカードを出さずに押す場所を添える */}
          {item.note && <Text style={[ui.muted, { fontSize: 12, paddingLeft: 16 }]}>{item.note}</Text>}
        </View>
      );
    case "answer":
      return (
        <View style={{ alignSelf: "flex-end", maxWidth: "88%", backgroundColor: colors.strong, borderRadius: 12, padding: 10 }}>
          <Text style={[ui.muted, { fontSize: 11 }]}>{item.label}</Text>
          <Text style={ui.text}>{item.text}</Text>
        </View>
      );
    case "end":
      return (
        <View style={{ alignItems: "center", gap: 6 }}>
          <Text style={[ui.muted, { textAlign: "center" }]}>
            — {item.status}
            {item.text ? `: ${item.text}` : ""} —
          </Text>
          {item.completed && onHandBack && (
            <Pressable accessibilityRole="button" onPress={() => onHandBack(item.id)} hitSlop={8}>
              <Text style={{ color: colors.accent, fontSize: 13 }}>親チャットに渡す</Text>
            </Pressable>
          )}
        </View>
      );
    case "notice":
      return (
        <View style={{ alignItems: "center", gap: 2 }}>
          <Text style={[item.failed ? ui.error : ui.muted, { textAlign: "center" }]}>{item.text}</Text>
          {item.unknownOwner && <Text style={[ui.muted, { fontSize: 11 }]}>描いた AI は不明</Text>}
        </View>
      );
  }
}
