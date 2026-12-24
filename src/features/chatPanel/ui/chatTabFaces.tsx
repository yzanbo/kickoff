// チャットのパネル・チャットの画面の右の欄のタブの見た目（種類の Face）: サイドバーの行と同じ状態の印（useTabAgentState。未読・失敗のタブは名前も太字）、
// 子孫の子チャットの印（ChildActivityMark。動いていれば色付き）、作業場所のバッジ、ピン（ピン留めしたチャット）。出すかはタブの列の「表示」のメニューの「タブに出す項目」（tabFields.ts）。
// タスクにつながるチャットは、名前の前に番号・後ろに状態のバッジと完了待ちの砂時計（項目によらずいつも。名前の一部として見せる。タスクのまとまりの中だけ出さない: TASK_LABEL_FIELD）
import "./chatTabFaces.css";
import type { HTMLAttributes } from "react";
import { Paperclip } from "lucide-react";
import { chatLabelParts, chatLabelText } from "@shared/chat/chatLabel";
import { openWaitsOf, waitsLabel } from "@shared/chat/chatWaits";
import type { Chat } from "@shared/chat/types";
import { StatusSlot, TaskStateBadge, TaskWaitMark, useKnownChat } from "@/features/chat/ui";
import { ChildActivityMark } from "@/features/childChats/ui";
import type { PanelTab, TabFaceProps } from "@/features/panel/ui";
import { draftTitleOf, useNewChatDraft } from "@/features/composer/ui";
import { useProjectHue } from "@/features/projects/ui";
import { draftGroupOf, hasDraftAttachments } from "./drafts/panelDrafts";
import { TabWorkplaceBadge } from "./tabs/TabWorkplaceBadge";
import { useChatTabHint } from "./tabs/useChatTabHint";
import { useTabAgentState, type TabAgentState } from "./tabs/useTabAgentState";
import { TASK_LABEL_FIELD } from "./tabs/tabFields";

type FaceOf<K extends PanelTab["kind"]> = TabFaceProps<Extract<PanelTab, { kind: K }>>;

/** 先読みの見張りが読む印（チャット・子チャットのタブは、乗せて少し待ったら中身を先読みする。HTMLAttributes に data-* を書けないので、属性の束として渡す） */
const prefetchAttr = (chatId: number) => ({ "data-prefetch-chat": String(chatId) }) as HTMLAttributes<HTMLDivElement>;

/** 状態の印（状態を隠したときは、ほかの種類のタブと同じくアイコンを出す。未読・失敗の太字はそのまま） */
const stateFace = (agent: TabAgentState | undefined, show: (field: string) => boolean) => ({
  lead: agent && show("state") ? <StatusSlot state={agent.state} unread={agent.unread} label={agent.label} /> : undefined,
  unread: agent !== undefined && (agent.state === "unread" || agent.state === "failed" || agent.unread),
});

/**
 * 名前（いまのチャットの名前。タブの列は欄の状態が変わったときだけ描き直る）と、タスクにつながるチャットの番号（名前の前に薄く。名前を省いても残す）と
 * 状態のバッジ・完了待ちの砂時計（名前の後ろ。名前が細りすぎるタブでは一緒に外す）。部品はサイドバーの行などと同じ chatLabelParts から作る（チャットがまだ届いていなければ、タブが覚えた名前のまま）
 */
const labelFace = (chat: Chat | undefined, show: (field: string) => boolean) => {
  if (!chat) return {};
  const { name, task } = chatLabelParts(chat, "ui");
  if (!task || !chat.task || !show(TASK_LABEL_FIELD)) return { label: name };
  return {
    label: name,
    prefix: task.number,
    marks: (
      <>
        <TaskStateBadge state={task.state} />
        <TaskWaitMark task={chat.task} look="icon" className="chat-tab-wait" />
      </>
    ),
    // 砂時計が付いた・外れたときも、名前に残る幅を測り直す
    marksKey: `${task.state}|${waitsLabel(openWaitsOf(chat.task))}`,
  };
};

/**
 * 子孫の子チャットの印を名前の後ろに（チャットのタブは子・孫…、子チャットのタブはその下の孫…）。作業中・回答待ちの色付きの印は「状態」、
 * 動いていなくても子チャットがあることを出すのは「子チャット」（タブに出す項目）
 */
const activityOf = (chatId: number | undefined, show: (field: string) => boolean) =>
  chatId !== undefined && (show("state") || show("children")) ? <ChildActivityMark chatId={chatId} moving={show("state")} always={show("children")} /> : undefined;

/** チャットのタブ: 乗せたときの説明はプロジェクト・グループ・作業場所まで（useChatTabHint）、作業場所のバッジはそのチャットの作業場所 */
export function ChatTabFace({ tab, show, base, groupOf, render }: FaceOf<"chat">) {
  const chat = useKnownChat(tab.id);
  const agent = useTabAgentState(tab);
  // 乗せたときの説明の名前はいまのチャットから（番号と状態も。タブの列は欄の状態が変わったときだけ描き直る）
  const title = useChatTabHint(chat, chat ? chatLabelText(chat, "ui") : base.label, base.group?.name);
  const tag = show("worktree") && chat ? <TabWorkplaceBadge chat={chat} /> : undefined;
  const pinHue = useProjectHue(chat?.project_id ?? 0);
  return render({
    ...stateFace(agent, show),
    // 名前とグループはいまのチャットから（タブの列は欄の状態が変わったときだけ描き直る）
    ...labelFace(chat, show),
    group: chat ? groupOf(tab.projectId, chat.group_id) : undefined,
    title,
    after: activityOf(chat?.id, show),
    tag,
    tagKey: tag && chat ? `${chat.worktree_path ?? ""}|${chat.branch ?? ""}` : undefined,
    pinHue: show("pin") && chat?.pinned ? pinHue : null,
    attrs: chat ? prefetchAttr(chat.id) : undefined,
  });
}

/** 新しいチャットのタブ: 名前・グループは下書きの店から（書くたびに描き直す）、作業場所のバッジは始める作業場所、書きかけの文がなく添付だけあれば添付の印 */
export function NewChatTabFace({ tab: t, show, groupOf, render }: FaceOf<"new">) {
  const draft = useNewChatDraft(t.key);
  if (!draft) return render({});
  const place = { project_id: draft.projectId, worktree_path: draft.worktree ?? null, branch: null };
  const tag = show("worktree") ? <TabWorkplaceBadge chat={place} /> : undefined;
  const attached = !draft.text.trim() && hasDraftAttachments(draft);
  return render({
    label: draftTitleOf(draft),
    group: draftGroupOf(t.key, groupOf),
    after: attached ? <Paperclip size={12} aria-label="添付あり" /> : undefined,
    tag,
    tagKey: tag ? `${place.worktree_path ?? ""}|` : undefined,
  });
}

/** 子チャットのタブ: 名前はいまの子チャットの名前（タブに覚えた名前は開いたときのもので、名前を変えると古いまま残った） */
export function ChildTabFace({ tab, show, render }: FaceOf<"child">) {
  const child = useKnownChat(tab.childId);
  const agent = useTabAgentState(tab);
  return render({
    ...stateFace(agent, show),
    ...labelFace(child, show),
    after: activityOf(tab.childId, show),
    attrs: prefetchAttr(tab.childId),
  });
}

/** サブエージェントのタブ: 状態の印だけ */
export function SubagentTabFace({ tab, show, render }: FaceOf<"subagent">) {
  return render(stateFace(useTabAgentState(tab), show));
}
