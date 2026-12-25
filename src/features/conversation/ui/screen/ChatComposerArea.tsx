import { MessageSquarePlus, MessagesSquare } from "lucide-react";
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { isBusyPhase, type ChatLive } from "@shared/chat/chatLive";
import { isUnplaced } from "@shared/chat/reservation";
import type { Chat } from "@shared/chat/types";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { cx } from "@/foundation/ui/lib/cx";
import { appendToDraft, chatComposerDraft, Composer, composerPills, type ComposerSend, type OutgoingMessage, composerSettings, type useChatSend } from "@/features/composer/ui";
import type { ChatOptionsState } from "@/features/ai/ui";
import type { PromptList } from "@/features/conversation/ui/promptList/promptHistory";
import { PromptsChip } from "@/features/conversation/ui/promptList/PromptsChip";
import { QueuedMessages, RestartResumeConfirm } from "@/features/queue/ui";
import { TodoChip } from "@/features/conversation/ui/todo/TodoChip";
import { childChatsApi, INHERIT_LABELS, inheritHelp, ChildCallNotice, ChildChatsChip, ChildCreatedNotice } from "@/features/childChats/ui";
import { openCreatedChild, BusyNeighborsNotice, ChatRestrictionsControl, RestrictionNotice, useBusyNeighbors, useChatRestrictionsControl, useChipsPortal } from "@/features/chat/ui";
import { ComposerHandBackChip } from "@/features/childChats/ui";
import { chatSubagents, SubagentChip } from "@/features/subagents/ui";
import { voiceReplies } from "@/features/composer/ui";
import { ProviderSwitchChip } from "@/features/providerSwitch/ui";
import { useHeldEdit, HeldEditComposer } from "@/features/compact/ui";
import { useIsCommonProject } from "@/features/projects/ui";
import { useTrustGate } from "@/features/projectTrust/ui";

/** 「子チャット（会話を引き継ぐ / 新しく始める）」の説明（始め方の説明は子チャットを作る画面の切り替えと同じ） */
const childSendTitle = (inherit: boolean) =>
  `新しい子チャットを作って、この文を送ります。${inheritHelp(inherit, "このチャット")}（このチャットの作業は止めません。作った子チャットは設定の「子チャットを作ったとき」で開き、上のピルの子チャットにも並びます）`;

/**
 * チャット欄の場所（流れの下）: 同じ作業場所で作業中のほかのチャットの知らせ → チャットの情報のピル（指示の履歴・ToDo・サブエージェント・一番下へ戻るボタンの置き場所）→
 * 定型文の列 → 送信待ち（次に送るもの）→ 入力欄（いま書いているもの）
 */
export function ChatComposerArea({
  chat,
  prompts,
  live,
  options,
  send,
  onDock,
}: {
  chat: Chat;
  prompts: PromptList;
  live: ChatLive;
  options: ChatOptionsState;
  send: ReturnType<typeof useChatSend>;
  /** 一番下へ戻るボタンの置き場所（ピルの列の右端。描いたら要素が届き、流れの側で置けるか測る） */
  onDock: (dock: HTMLSpanElement | null) => void;
}) {
  const busy = chat.status === "running";
  const todoBusy = busy || isBusyPhase(live.phase);
  // チャットのサブエージェント（チャット欄の上のピル）
  const { entries: subagents } = chatSubagents.useFor(chat.id);
  // 新しいチャットの初めの作業場所を用意している間は、チャットの場所がまだ本体のまま（本体で作業中のチャットの知らせも、本体の信頼の確かめも出さない）
  const placing = isUnplaced(live.queue.messages);
  const busyNeighbors = useBusyNeighbors(chat.project_id, placing ? undefined : chat.worktree_path, chat.id);
  // 預かった指示を書き直している間は、チャット欄を書き直しの欄に入れ替える（ふつうの欄は隠して残す）
  const heldEdit = useHeldEdit(chat.id);
  const queued = live.queue.messages.length > 0;
  // 送信ボタンの右のボタン（送信ボタンの右クリックも同じ）:
  // 「子チャット（会話を引き継ぐ / 新しく始める）」: この文と添付で新しい子チャットを作って送る（このチャットの作業は止めない。
  // 作った子チャットは設定の「子チャットを作ったとき」で開く。上のピルの子チャットにも並ぶ。選択（モデルなど）は渡さず、設定どおりの既定）。
  // ノートのチャット・アーカイブ済みでは出さない
  const noteOrArchived = Boolean(chat.note_path) || chat.archived_at !== null;
  // 共通のチャットは編集先の制限がいつも入（コアの守り guard/turnParts.ts）なので、オフの知らせを出さない
  const common = useIsCommonProject(chat.project_id);
  const restrictions = useChatRestrictionsControl({ chat, common, busy: busy || live.phase !== "idle", permissionMode: options.permission })!;
  const sendToChild = (inherit: boolean) => async ({ text, attachments }: OutgoingMessage) => {
    openCreatedChild(await childChatsApi("POST /api/chats/:chatId/children", { params: { chatId: chat.id }, body: { text, attachments, quote: null, inherit, event_id: null } }));
  };
  // プロジェクトの信頼の確かめ（信頼するか・増えた MCP を使うか決めるまで、入力欄からは送れない。読むことはできる）
  const gate = useTrustGate({ projectId: chat.project_id, worktree: chat.worktree_path, provider: chat.provider, chatId: chat.id });
  const trust = placing ? { confirm: null, blocked: undefined } : gate;
  // 定型文の列の「すぐ送る」: 入力欄の文はそのままにして、定型文だけを送る（作業中・送信待ちがあれば、入力欄から送るのと同じく送信待ちの送り方に従う）
  // 信頼の確かめで送れない間は、音声モードで起こした文を送らずに入力欄へ入れる（定型文の「すぐ送る」も入れるだけになる）
  const sendSnippet = (text: string) => (trust.blocked ? Promise.resolve(appendToDraft(chat.id, text)) : send.sendOther(text, []));
  // 音声モードで読み上げる候補（メインエージェントの文章の返答）。起こした文は定型文の「すぐ送る」と同じ送り方で送る（入力欄の文は残す）
  const replies = voiceReplies.useFor(chat.id);
  // 入力欄の送る関数: 作業中・止めている送信待ちがあるときは送り方（いま / あとで）で送る。圧縮前指示から圧縮が終わるまでも切り替えを出す
  // （いま = チャット欄に預かり、圧縮が終わったら伝える / あとで = 送信待ち）。会話の圧縮中は、右下をふだんの見た目にする（中断のボタンを出さない）
  const composerSend: ComposerSend = {
    busy,
    stopping: live.stopping,
    compacting: live.compacting !== null,
    holdsQueue: !busy && queued,
    submit: send.submit,
    // 定型文の列の「すぐ送る」
    sendOther: trust.blocked ? undefined : sendSnippet,
    blocked: trust.blocked,
    stop: send.stop,
    label: send.sendLabel,
    sendMenu: noteOrArchived
      ? undefined
      : {
          label: "子チャットに送る",
          icon: MessagesSquare,
          title: "新しい子チャットを作って、この文を送る",
          targets: [true, false].map((inherit) => ({
            // 2 つは「子チャット」の見出しの下に 1 組で並べる
            group: "子チャット",
            label: inherit ? INHERIT_LABELS.inherit : INHERIT_LABELS.fresh,
            icon: inherit ? MessagesSquare : MessageSquarePlus,
            title: childSendTitle(inherit),
            submit: sendToChild(inherit),
          })),
        },
  };
  // ノートのチャットの欄を閉じている間は、ピルの列と送信待ちをノートの下の入力欄の上に描く（chipsPortal）
  const portal = useChipsPortal();
  // チャット欄のコンパクト表示は、上のピルの列にも効かせる（ピルを低く・小さな文字に。QueuedMessages.css）
  const [compact] = useSetting(composerSettings.compact);
  const chips = (
    <div className={cx("composer-chips", compact && "compact")}>
      <PromptsChip prompts={prompts.history} />
      <TodoChip chatId={chat.id} prompts={prompts.byId} busy={todoBusy} />
      <SubagentChip entries={subagents} chat={chat} busy={busy} models={options.models} />
      {/* 子孫のチャットからの呼びかけ（回答待ち）は、ここで知らせる（送ったら縮める） */}
      <ChildCallNotice chatId={chat.id} sentKey={prompts.entries.at(-1)?.id ?? null} />
      <ChildCreatedNotice chatId={chat.id} sentKey={prompts.entries.at(-1)?.id ?? null} />
      <ChildChatsChip chatId={chat.id} />
      {composerPills().map((Pill, i) => (
        <Pill key={i} projectId={chat.project_id} worktree={chat.worktree_path} provider={chat.provider} chatId={chat.id} />
      ))}
      {/* 上を読んでいる間の一番下へ戻るボタンの置き場所（右端。入る幅があるときだけ流れの側から置く） */}
      {!portal?.target && <span ref={onDock} className="composer-chips-dock" />}
    </div>
  );
  // 制限の警告（NoteQuickChat の 1 行バーへはポータルせず、チャット画面の入力欄上にだけ出す）
  const notice = <RestrictionNotice {...restrictions.effective} onOpen={restrictions.openPopover} noticeId={restrictions.noticeId} />;
  // 起動したときの再開の確かめ: 送信待ちを聞いていれば送信待ちの上に、作業の途中で止まったことだけなら入力欄の上に出す
  const resume = live.restart_resume;
  const queuedList = <QueuedMessages queue={live.queue} busy={busy} childChats={!noteOrArchived} resume={resume?.queued ? resume : null} />;
  // 外の入力欄（ノートの下）にも、送信待ちがあるかを知らせる（あれば、チャット欄と同じく送るものを送信待ちに足す）
  useEffect(() => portal?.onQueued(queued), [portal, queued]);
  return (
    <div className="chat-composer">
      {/*
        同じ作業場所で、ほかのチャットも作業中なら知らせる（同じファイルを触るとぶつかる）。押して開くピルの列とは役割が違うので、
        ピルに混ぜず、その上の 1 行に分ける（ピルの横に並べると、ピルの一つに見え、狭いと折り返してピルの間に入る）
      */}
      <BusyNeighborsNotice count={busyNeighbors} />
      {/* チャット欄のすぐ上に、このチャットのサブエージェントなどをピルで並べる（外に描く先があればピルだけそこへ。警告はチャット画面側に残す） */}
      {!portal?.target && notice}
      {portal?.target ? createPortal(chips, portal.target) : chips}
      {/* 送信待ちの指示は入力欄のすぐ上（流れ → チャットの情報 → 次に送るもの → いま書いているもの の順。外に描く先があれば、そこの入力欄の上へ） */}
      {/* 作業の途中で止まったことだけを聞いているときの再開の確かめは、送信待ち・入力欄の上（送信待ちと入力欄の 1 枚の枠を切らない）。予約だけが待っているなら、予約の行のボタンで答える */}
      {resume?.interrupted && !resume.queued && <RestartResumeConfirm chatId={chat.id} resume={resume} standalone />}
      {/* プロジェクトの信頼の確かめは、送れないことが分かるよう送信待ち・入力欄のすぐ上 */}
      {trust.confirm}
      {portal?.queueTarget ? createPortal(queuedList, portal.queueTarget) : queuedList}
      {heldEdit && <HeldEditComposer chat={chat} edit={heldEdit} gone={![...live.now, ...live.queue.messages].some((m) => m.id === heldEdit.id)} />}
      {/* 預かった指示を書き直している間は、ふつうのチャット欄を隠して残す（書きかけの文・添付はそのまま。ChatColumn.css の .chat-composer:has(> .held-edit)） */}
      <Composer
        place={{
          projectId: chat.project_id,
          worktree: chat.worktree_path,
          chatId: chat.id,
        }}
        options={options}
        // チャットの AI（どのチャットでもいつも出す。押すと Claude Code・Codex を切り替える）
        providerChip={<ProviderSwitchChip chat={chat} busy={busy} />}
        restrictionControl={<ChatRestrictionsControl {...restrictions.controlProps} />}
        barFitKey={restrictions.barFitKey}
        placeholder={send.placeholder}
        send={composerSend}
        // 入力欄に入れた子チャットからの依頼の出どころのチップ（送ると発言のチップになる）。その下に定型文の列（差し込み）
        header={<ComposerHandBackChip chatId={chat.id} />}
        voiceMode={{ replies, send: sendSnippet, chatId: chat.id }}
        history={prompts.recalls}
        draft={chatComposerDraft(chat.id)}
      />
    </div>
  );
}
