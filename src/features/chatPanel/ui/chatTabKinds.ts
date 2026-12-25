// チャットのパネル・チャットの画面の右の欄のタブの種類（チャット・新しいチャット・サブエージェント・子チャット・新しい子チャット）。
// 中身は chatTabPages.tsx、見た目の足し替えは chatTabFaces.tsx、右クリックは chatTabMenus.tsx。ui/contributes.ts が panelTabs に入れる
import { Bot, MessageSquare, MessageSquarePlus, MessagesSquare, SquarePen } from "lucide-react";
import { CHAT_TITLE_MAX } from "@shared/chat/types";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { NEW_CHAT_TITLE, closeChatWithChoice, knownChat, prefetchChats, chatsApi } from "@/features/chat/ui";
import { ChildTabBadge } from "@/features/childChats/ui";
import { discardNewChatDraft, draftTitleOf, newChatDraft } from "@/features/composer/ui";
import { defineTabKind, type PanelTab } from "@/features/panel/ui";
import { ChatTabPage, ChildPage, NewChatPage, NewChildPage, SubagentPage } from "./chatTabPages";
import { ChatTabFace, ChildTabFace, NewChatTabFace, SubagentTabFace } from "./chatTabFaces";
import { ChatTabMenu, ChildTabMenu, NewChatTabMenu } from "./chatTabMenus";
import { draftGroupOf, setDraftTitle } from "./drafts/panelDrafts";
import { discardDraftSidePanel } from "./agents/draftSide";
import { chatTabLabel, chatTabName, chatTabWorkplace, childTabLabel, reopenChatTab, subagentTabRules } from "./chatTabModel";
import { withWaitsHint } from "./tabs/waitsHint";

type TabOf<K extends PanelTab["kind"]> = Extract<PanelTab, { kind: K }>;

/** チャット・子チャットの名前を変える（名前を変える API） */
const renameChat = (chatId: number, title: string) => void chatsApi.renameChat(chatId, title).catch(reportFailure("名前を変更できませんでした"));

/** 閉じたタブを開き直せるチャットか（消した・アーカイブしたチャットは開き直さない） */
function reopenable(chatId: number): boolean {
  const chat = knownChat(chatId);
  return chat !== undefined && !chat.archived_at;
}

export const chatTabKind = defineTabKind<TabOf<"chat">>({
  id: "chat",
  icon: MessageSquare,
  iconClass: "muted",
  // チャットはタブに持たず、ID で知っているチャット（一覧 ∪ 詳細で見たもの）から引く。変わったら Face が描き直す
  label: (t) => chatTabLabel(t, knownChat(t.id)),
  group: (t, groupOf) => groupOf(t.projectId, knownChat(t.id)?.group_id),
  projectOf: (t) => t.projectId,
  ownerChatId: (t) => t.id,
  createWhen: "shown",
  // 見た数だけ画面を溜めない（古くなったら会話の欄を外す。外さない理由・戻し方は ChatScreen）
  rests: true,
  workplaceOf: (t) => chatTabWorkplace(t, knownChat(t.id)),
  reopen: reopenChatTab,
  prefetch: (tabs) => prefetchChats(tabs.map((t) => t.id)),
  // × は表示だけ消す・アーカイブ・削除を選んでから閉じる
  close: (t, { close }) => void closeChatWithChoice({ id: t.id, title: chatTabName(t, knownChat(t.id)), archived_at: knownChat(t.id)?.archived_at }, (action) => close({ dismiss: action === "close" })),
  restore: (t) => (reopenable(t.id) ? t : null),
  rename: { initial: (t) => chatTabName(t, knownChat(t.id)), max: CHAT_TITLE_MAX, submit: (t, name) => renameChat(t.id, name) },
  Menu: ChatTabMenu,
  Face: ChatTabFace,
  // ほかのウィンドウへ移す（チャットのパネルとの連動で足し直されないよう、元の欄からは表示だけ消す）
  transfer: {
    save: (t) => ({ kind: "chat", key: t.key, id: t.id, projectId: t.projectId }),
    load: (v) => (typeof v.id === "number" && typeof v.projectId === "number" ? { kind: "chat", key: v.key, id: v.id, projectId: v.projectId } : null),
    shownAs: "chat",
    dismiss: true,
  },
  // チャット（いちばん上の親）をタブの列のある別ウィンドウへ移す（panel の popout/tabWindow.ts）。サイドバーとの連動で足し直されないよう、表示だけ消したことにする
  popout: (t, panel) => ({
    route: { kind: "chats", panel, key: t.key, chatId: t.id, projectId: t.projectId },
    title: `${chatTabLabel(t, knownChat(t.id))} — チャット`,
    dismiss: true,
  }),
  Page: ChatTabPage,
});

export const newChatTabKind = defineTabKind<TabOf<"new">>({
  id: "new",
  icon: SquarePen,
  // 表示だけ本文の冒頭にする（手動の名前があれば優先）。中身は下書きの店（変わったら Face が描き直す）
  label: (t) => draftTitleOf(newChatDraft(t.key)),
  // 作成先のグループ名（下書きが持つのは番号だけなので、名前はグループの店から引く。送ったあとのチャットのタブも同じ）
  group: (t, groupOf) => draftGroupOf(t.key, groupOf),
  projectOf: (t) => newChatDraft(t.key)?.projectId,
  // 送らずに閉じたら下書きとその右の欄も捨てる（送ったときは、先にできたチャットの右の欄へ移してある。別ウィンドウへ移すときは呼ばれない）
  dispose: (t) => {
    discardNewChatDraft(t.key);
    discardDraftSidePanel(t.key);
  },
  // 閉じたときに書きかけを捨てるので、開き直しても空になる（新しいチャットは ⌘N で作る）
  restore: () => null,
  // 送ったらその名前のチャットになる。空にして決めると、付けた名前を外す
  rename: { initial: (t) => newChatDraft(t.key)?.title ?? "", max: CHAT_TITLE_MAX, allowEmpty: true, submit: (t, name, panel) => setDraftTitle({ panel, key: t.key }, name) },
  Menu: NewChatTabMenu,
  Face: NewChatTabFace,
  // ほかのウィンドウへ移す（書きかけの文・添付は下書きの店にあるので、キーだけ渡す。チャットを出す欄が受ける）
  transfer: { save: (t) => ({ kind: "new", key: t.key }), load: (v) => ({ kind: "new", key: v.key }), shownAs: "chat" },
  // チャットの別ウィンドウへ移す（書きかけの文・添付は下書きの店にあるので、キーだけ渡す）
  popout: (t, panel) => {
    const draft = newChatDraft(t.key);
    return { route: { kind: "chats", panel, key: t.key, projectId: draft?.projectId ?? 0 }, title: `${draft?.title ?? NEW_CHAT_TITLE} — チャット` };
  },
  Page: NewChatPage,
});

export const subagentTabKind = defineTabKind<TabOf<"subagent">>({
  id: "subagent",
  icon: Bot,
  badge: "サブ",
  ...subagentTabRules,
  restore: (t) => (knownChat(t.chatId) ? t : null),
  Face: SubagentTabFace,
  popout: (t) => ({ route: { kind: "subagent", chatId: t.chatId, agentKey: t.agentKey }, title: `${t.title} — サブエージェント` }),
  Page: SubagentPage,
});

export const childTabKind = defineTabKind<TabOf<"child">>({
  id: "child",
  icon: MessagesSquare,
  // 子チャットであることはバッジで見せる（名前の頭の「↳」だけだと、サブエージェントの入れ子と見分けにくい）
  badge: "子",
  // 孫より深いものは「孫」「ひ孫」にし、バッジと下線を深さの色にする（孫・ひ孫も同じ欄に子と並ぶので見分ける）
  BadgeText: ChildTabBadge,
  // 名前・乗せたときの説明はいまの子チャットから（タスクの番号と状態も。タブに覚えた名前は開いたときのもの）
  label: (t) => childTabLabel(t, knownChat(t.childId)),
  hint: (t) => withWaitsHint(`子チャット: ${childTabLabel(t, knownChat(t.childId))}`, knownChat(t.childId)),
  projectOf: (t) => t.projectId,
  // 子チャットを消したら閉じる（親を消すと子孫も消える）
  ownerChatId: (t) => t.childId,
  // チャットの ✕ と同じく閉じ方を聞く（表示だけ消す = タブを閉じる。子チャットは残る）
  close: (t, { close }) => void closeChatWithChoice({ id: t.childId, title: chatTabName(t, knownChat(t.childId)), archived_at: knownChat(t.childId)?.archived_at }, () => close()),
  restore: (t) => (reopenable(t.childId) ? t : null),
  rename: { initial: (t) => chatTabName(t, knownChat(t.childId)), max: CHAT_TITLE_MAX, submit: (t, name) => renameChat(t.childId, name) },
  Menu: ChildTabMenu,
  Face: ChildTabFace,
  popout: (t) => ({ route: { kind: "chat", chatId: t.childId }, title: `${childTabLabel(t, knownChat(t.childId))} — 子チャット` }),
  Page: ChildPage,
});

export const newChildTabKind = defineTabKind<TabOf<"newChild">>({
  id: "newChild",
  icon: MessageSquarePlus,
  badge: "子",
  label: () => "新しい子チャット",
  hint: () => "新しい子チャット（このチャットの会話を引き継ぎ、最初の文を送ると始まります）",
  projectOf: (t) => t.projectId,
  // 親のチャットを消したら閉じる（孫を作るタブは、その親）
  ownerChatId: (t) => t.parentId ?? t.chatId,
  restore: () => null,
  Page: NewChildPage,
});

export const CHAT_TAB_KINDS = [chatTabKind, newChatTabKind, subagentTabKind, childTabKind, newChildTabKind];
