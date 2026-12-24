// チャットを開く（子チャットは設定の開き方（右の欄 / 別ウィンドウ）、親のないチャットはチャットのパネル）。右の欄は、いちばん上の親のチャットの画面の右の欄（孫・ひ孫も同じ欄に並べる）。
// 新しい子チャットで聞く（openAskChild）もここ。子チャットから親へは childChats の askChild.ts
import { chatLabelText } from "@shared/chat/chatLabel";
import type { Attachment, Chat } from "@shared/chat/types";
import { canPopout, isPopoutWindow, openPopout } from "@/foundation/ui/navigation/popout";
import { open as openTarget } from "@/foundation/ui/navigation/open";
import { postToMainWindow } from "@/foundation/ui/navigation/mainWindow";
import { storage } from "@/features/chat/ui/storage";
import { readSetting } from "@/foundation/ui/storage";
import { chatsApi } from "@/features/chat/ui/api/chats";
import { addChat, knownChat } from "@/features/chat/ui/store/knownChats";
import { isScreenShown, screenOfChat } from "@/features/chat/ui/screen/chatScreens";
import { openKey, setOpen, timelineView } from "@/features/chat/ui/timeline/timelineView";
import { childTab, newChildTab, openTab, peekPanel } from "@/features/panel/ui";
import { chatSidePanel } from "@/features/chat/ui/places";
import { activeSideChildOf, markPendingSideChild, notifySideChildOpened } from "@/features/chat/ui/selection/chatSelection";
import { rootChatOf } from "@/features/chat/ui/state/descendants";

declare module "@/features/panel/ui/panelTypes" {
  interface PanelTabValues {
    attachment: Attachment;
  }
}

/** 子チャットで聞くときに渡すもの（どのチャットの、どの記録から、どの文を。openAskChild） */
export interface AskChildTarget {
  parentId: number;
  eventId: number | null;
  quote: string;
  /** 入力欄に初めに入れる文と添付（「AI に渡す」の「子チャットで聞く」） */
  text?: string;
  attachments?: Attachment[];
}

/** そのチャットのいちばん上の親（親が分からなければ undefined） */
function rootOfChat(chatId: number): Chat | undefined {
  const chat = knownChat(chatId);
  if (!chat) return undefined;
  const root = rootChatOf(chat, knownChat);
  return root.parent_chat_id === null ? root : undefined;
}

/** そのチャットのいちばん上の親を、メインのウィンドウで見せる（見えていなければチャットのパネルで開く）。親が分からなければ undefined */
function showRoot(chatId: number): Chat | undefined {
  const root = rootOfChat(chatId);
  if (!root) return undefined;
  if (!isScreenShown(root.id)) openTarget({ kind: "chat", projectId: root.project_id, chatId: root.id });
  return root;
}

/**
 * いちばん上の親のチャットの画面の右の欄で開く（open に、いちばん上の親の ID と右の欄の住所を渡す）。
 * 親が分からない・右の欄を置けないときは false（呼んだ側が別の開き方にする）
 */
export function openInRootSide(chatId: number, open: (rootId: number, side: string) => void): boolean {
  const root = showRoot(chatId);
  if (!root) return false;
  open(root.id, chatSidePanel(root.id));
  return true;
}

/**
 * 開く場所（auto = 子チャットは設定の開き方・親のないチャットはチャットのパネル / tab = チャットのパネル / side = いちばん上の親の右の欄 /
 * window = 別ウィンドウ / inline = 親の流れの中の子チャットのカードを広げて、その中で読む）
 */
export type ChatOpenPlace = "auto" | "tab" | "inline" | "side" | "window";

/**
 * 開く場所の決め方（設定 → 置ける場所。サブエージェントと子チャットが同じ関数を使う）: 別ウィンドウは開けるときだけ、
 * 右の欄は置けるときだけ、どちらもだめなら流れの中（子チャットは流れの中に置かないので、右の欄を置ける前提で呼ぶ）
 */
export function resolveOpenPlace(setting: "inline" | "side" | "window", caps: { canSide: boolean; canWindow: boolean }): "inline" | "side" | "window" {
  if (setting === "window" && caps.canWindow) return "window";
  if (setting !== "inline" && caps.canSide) return "side";
  return "inline";
}

/**
 * openChat がチャットを開く場所: 親のないチャット（と tab）はチャットのパネル（tab）、子チャット（と side・window を選んだとき）は
 * 設定の開き方（storage.settings.childOpenIn）か選んだ場所。親が分からず流れの中・右の欄に出せないときの代わりの場所までは見ない
 */
export function chatOpenPlace(
  chat: Partial<Pick<Chat, "parent_chat_id">>,
  place: ChatOpenPlace = "auto",
  canWindow = canPopout(),
): "tab" | "inline" | "side" | "window" {
  if (place === "tab" || (place === "auto" && (chat.parent_chat_id ?? null) === null)) return "tab";
  return resolveOpenPlace(place === "auto" ? readSetting(storage.settings.childOpenIn) : place, { canSide: true, canWindow });
}

/** 子チャットを右の欄で開く（いちばん上の親の右の欄のタブ。親が分からなければ、ふつうのチャットと同じくチャットのパネルで） */
function openChildSide(chat: Pick<Chat, "id" | "project_id" | "title">) {
  const root = rootOfChat(chat.id);
  if (!root) {
    openTarget({ kind: "chat", projectId: chat.project_id, chatId: chat.id });
    return;
  }
  const side = chatSidePanel(root.id);
  const rootShown = isScreenShown(root.id);
  const beforeChildId = activeSideChildOf(peekPanel(side))?.chatId ?? null;
  // 親をこれから中央へ開く操作では、親の移動と子の表示を 1 回の子の選択にまとめる
  if (!rootShown) markPendingSideChild({ rootId: root.id, chatId: chat.id, projectId: chat.project_id });
  openInRootSide(chat.id, (rootId, sideKey) => openTab(sideKey, childTab({ chatId: rootId, childId: chat.id, projectId: chat.project_id, title: chat.title })));
  // 親がすでに表示中で右の欄のタブも変わらなかった場合でも、直前の選択が親など別のチャットなら子チャットを選択する
  if (rootShown && beforeChildId === chat.id) {
    notifySideChildOpened(root.id, { chatId: chat.id, projectId: chat.project_id });
  }
}

/** 親の流れの中の、子チャットのカードの印（要素の data-attach。カードへ移るときに探す = ActivityNav.revealInConversation の attached） */
export const childCardAttach = (childId: number) => `child-${childId}`;

/**
 * 子チャットを、親の流れの中で開く: 親の画面を見せ（親も子チャットなら右の欄）、流れの中のカードの中身を開いて、そのカードへ移る。
 * 親・聞いた記録が分からなければ false（呼んだ側が右の欄で開く）
 */
function openChildInline(chatId: number): boolean {
  const chat = knownChat(chatId);
  const parent = chat?.parent_chat_id != null ? knownChat(chat.parent_chat_id) : undefined;
  if (!chat || !parent) return false;
  if (parent.parent_chat_id !== null) openChildSide(parent);
  else if (!isScreenShown(parent.id)) openTarget({ kind: "chat", projectId: parent.project_id, chatId: parent.id });
  setOpen(timelineView(parent.id), openKey.childInline(chat.id), true);
  const eventId = chat.parent_event_id ?? undefined;
  // 開いたばかりの画面が描かれてから移る
  requestAnimationFrame(() => screenOfChat(parent.id)?.activity.revealInConversation(eventId, null, childCardAttach(chat.id)));
  return true;
}

/**
 * チャットを開く。場所は chatOpenPlace が決める: tab = チャットのパネル / 右の欄 = いちばん上の親の右の欄のタブ /
 * 別ウィンドウ（もう開いていれば前に出す。開けない（スマホのブラウザ）なら右の欄）。別ウィンドウの中から右の欄に開くときは、メインのウィンドウに頼む
 */
export function openChat(chat: Pick<Chat, "id" | "project_id" | "title"> & Partial<Pick<Chat, "parent_chat_id">>, place: ChatOpenPlace = "auto") {
  const where = chatOpenPlace(chat, place);
  if (where === "tab") {
    openTarget({ kind: "chat", projectId: chat.project_id, chatId: chat.id });
    return;
  }
  // 流れの中: 親の流れのカードを広げて見せる（別ウィンドウの中・親が分からないときは右の欄）
  if (where === "inline" && !isPopoutWindow() && openChildInline(chat.id)) return;
  // ウィンドウの題の名前はタスクの番号と状態も（渡されたチャットが一部だけなら、知っているチャットのタスクを引く）
  if (where === "window") openPopout({ kind: "chat", chatId: chat.id }, `${chatLabelText({ title: chat.title, task: knownChat(chat.id)?.task ?? null }, "ui")} — 子チャット`);
  else if (isPopoutWindow()) postToMainWindow("openChild", { chatId: chat.id });
  else openChildSide(chat);
}

/** 行き先 chat の place（子チャットを設定の開き方・選んだ場所で開く。親のないチャット・知らないチャットはチャットのパネル） */
export function openChatAt(chatId: number, place: ChatOpenPlace): boolean {
  const chat = knownChat(chatId);
  if (!chat || chatOpenPlace(chat, place) === "tab") return false;
  openChat(chat, place);
  return true;
}

/**
 * ID だけ分かっているチャットを開く（Mac の通知・タスクのロックの知らせ）。知っているチャットはそのまま、知らなければ行を 1 件読んでから
 * （子チャットは設定の開き方で開くので、親が要る）。ノートのチャットはそのノートを開く。読めなければいちばん上のチャットとして開く
 */
export async function openChatById(projectId: number, chatId: number): Promise<void> {
  const chat =
    knownChat(chatId) ??
    (await chatsApi.chatDetail(chatId, { limit: 1 }).then(
      (d) => d.chat,
      () => null,
    ));
  if (!chat) openTarget({ kind: "chat", projectId, chatId });
  else if (chat.note_path !== null) openTarget({ kind: "note", projectId: chat.project_id, path: chat.note_path });
  else openChat(chat);
}

/**
 * 作ったばかりの子チャットを開く場所（設定の「子チャットを作ったとき」chat の保存の childOpenOnCreate。開かないなら null）。
 * always（「引き継いで開く」で聞かずに作ったとき）なら、開かない設定でも「子チャットを開く場所」（開くために作ったので）。
 * 別ウィンドウを開けない（スマホのブラウザ）なら右の欄
 */
export function createdChildPlace({ always = false }: { always?: boolean } = {}): "side" | "window" | null {
  const on = readSetting(storage.settings.childOpenOnCreate);
  const place = on !== "none" ? on : always ? readSetting(storage.settings.childOpenIn) : null;
  // 作ったばかりの子チャットは、続けて書けるよう入力欄のある所で開く（流れの中は読むだけなので、右の欄）
  return place === "inline" || (place === "window" && !canPopout()) ? "side" : place;
}

/**
 * 作ったばかりの子チャットを、設定の「子チャットを作ったとき」で開く（右の欄 / 別ウィンドウ / 開かない。createdChildPlace）。
 * 作った知らせより先に一覧へ入れる（入っていないと親をたどれず、右の欄でなくふつうのチャットのタブで開いてしまう。入力欄の上のチップにもすぐ並ぶ）
 */
export function openCreatedChild(child: Chat, opts: { always?: boolean } = {}) {
  addChat(child);
  const place = createdChildPlace(opts);
  if (place) openChat(child, place);
}

/**
 * 「新しい子チャットで聞く」「子チャットを作成」: いちばん上の親の右の欄に、新しい子チャットのタブを開く（選んだ文は引用として入力欄に入れ、聞いた位置は送るときに渡す）。
 * 送る前は設定によらず右の欄で書き、作ったあとは設定の「子チャットを作ったとき」に従う（タブの follow）。別ウィンドウからはメインのウィンドウに頼む
 */
export function openAskChild({ parentId, eventId, quote, text, attachments }: AskChildTarget) {
  if (isPopoutWindow()) return postToMainWindow("askChild", { parentId, eventId, quote, text, attachments });
  const parent = knownChat(parentId);
  if (!parent) return;
  openInRootSide(parentId, (rootId, side) =>
    openTab(
      side,
      newChildTab({
        chatId: rootId,
        projectId: parent.project_id,
        ...(parentId !== rootId ? { parentId } : {}),
        ...(quote.trim() ? { quote } : {}),
        ...(eventId !== null ? { eventId } : {}),
        ...(text ? { text } : {}),
        ...(attachments?.length ? { attachments } : {}),
        follow: true,
      }),
    ),
  );
}
