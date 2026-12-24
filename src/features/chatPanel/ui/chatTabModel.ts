// チャットのタブの種類（chatTabKinds.ts）の決め方のうち、部品を読まない純粋なもの（名前・作業場所・開き直し・サブエージェントのタブの名前と持ち主）
import { chatLabelText } from "@shared/chat/chatLabel";
import type { ChatTask } from "@shared/chat/chatTask";
import { openWaitsOf, waitsLabel } from "@shared/chat/chatWaits";
import type { Chat } from "@shared/chat/types";
import { chatTitle } from "@/features/chat/ui";
import type { defineTabKind, PanelTab } from "@/features/panel/ui";

type TabOf<K extends PanelTab["kind"]> = Extract<PanelTab, { kind: K }>;
type KindSpec<K extends PanelTab["kind"]> = Parameters<typeof defineTabKind<TabOf<K>>>[0];

/**
 * チャットのタブの名前（文の所: 乗せたときの説明・閉じるボタンの名前・別ウィンドウの題）: 知っているチャットの最新の名前（タスクの番号と状態を添える）
 * → タブが覚えた名前（まだ届いていないチャット）→ 「チャット」
 */
export function chatTabLabel(t: TabOf<"chat">, chat: Pick<Chat, "title" | "task"> | undefined): string {
  if (chat) return chatLabelText(chat, "ui");
  return t.title === undefined ? "チャット" : chatTitle(t.title);
}

/** 子チャットのタブの名前（文の所）: 知っている子チャットの最新の名前（タスクの番号と状態を添える）→ タブが覚えた名前（開いたときの名前） */
export const childTabLabel = (t: TabOf<"child">, child: Pick<Chat, "title" | "task"> | undefined): string => chatLabelText(child ?? { title: t.title, task: null }, "ui");

/** チャット・子チャットのタブの名前そのもの（タスクの番号と状態を添えない。名前の欄の初めの値・閉じるときに聞く文）: 知っているチャットのいまの名前 → タブが覚えた名前（開いたときの名前）。どちらもなければ空 */
export const chatTabName = (t: TabOf<"chat"> | TabOf<"child">, chat: Pick<Chat, "title"> | undefined): string => chat?.title ?? t.title ?? "";

/**
 * タブの名前に添えるタスクの印: 完了待ちの文（済んでいない相手がいなければ空 = 砂時計を出さない）と、印の幅が変わったら測り直すためのキー
 * （状態のほか、砂時計が付いた・外れたときも、名前に残る幅が変わる）
 */
export function tabTaskMarks(task: ChatTask): { waiting: string; key: string } {
  const waiting = waitsLabel(openWaitsOf(task));
  return { waiting, key: `${task.state}|${waiting}` };
}

/** タブの列からターミナルを開く場所: チャットの作業場所（チャットがまだ届いていなければ、タブのプロジェクトの本体） */
export const chatTabWorkplace = (t: TabOf<"chat">, chat: Pick<Chat, "project_id" | "worktree_path"> | undefined) => ({
  projectId: chat?.project_id ?? t.projectId,
  worktree: chat?.worktree_path ?? null,
});

/** 検索結果から開き直したら、強調する発言だけ変える */
export const reopenChatTab: NonNullable<KindSpec<"chat">["reopen"]> = (t) => (t.focus ? { kind: "chat", fields: { focus: t.focus } } : undefined);

/** サブエージェントのタブの名前・説明・持ち主 */
export const subagentTabRules: Pick<KindSpec<"subagent">, "label" | "hint" | "projectOf" | "ownerChatId"> = {
  // サブエージェントの中で起動したもの（入れ子）は「↳」を付け、乗せると外側からの道筋（「調査 › 洗い出し」）
  label: (t) => (t.path ? `↳ ${t.title}` : t.title),
  hint: (t) => t.path ?? t.title,
  projectOf: () => undefined,
  // そのチャットを消したら閉じる（チャットごとの欄なので、欄ごと使われなくなる）
  ownerChatId: (t) => t.chatId,
};
