import { TRASH_KEEP_DAYS } from "@shared/trash/types";
import type { Chat } from "@shared/chat/types";
import { failureRemains } from "@shared/chat/state";
import { COMMON_WORKDIR_LABEL, isCommonProject, type ProjectKind } from "@shared/projects/kinds";
import { chatsApi } from "@/features/chat/ui/api/chats";
import { chatTitle } from "./chatTitle";
import { alert, confirm, type ConfirmOptions } from "@/foundation/ui/kit/ask";
import { errorMessage } from "@shared/foundation/errors";
import { knownDescendantCount } from "@/features/chat/ui/store/knownChats";
import { open } from "@/foundation/ui/navigation/open";
import { parse } from "@/foundation/ui/navigation/router";
import { showToast } from "@/foundation/ui/kit/toast";
import { showTrashedToast } from "@/features/trash/ui";
import { readHolds } from "./state/readHolds";
import { readSetting, writeSetting, type Setting } from "@/foundation/ui/storage";
import { storage } from "./storage";

/** 子チャットがあれば、アーカイブ・戻す・削除の確かめに添える文（子孫も一緒に扱う） */
function childNote(chat: Pick<Chat, "id">, action: "archive" | "restore" | "delete"): string {
  if (action === "archive") {
    const count = knownDescendantCount(chat.id);
    return count > 0 ? `子チャット ${count} 件（孫も）も一緒にアーカイブします。` : "";
  }
  const count = knownDescendantCount(chat.id, { archived: true });
  if (count === 0) return "";
  return action === "restore"
    ? "一緒にアーカイブした子チャットも戻ります（子チャットだけを先にアーカイブしていたものは、アーカイブしたままです）。"
    : `子チャット ${count} 件（孫も）も一緒に削除します。`;
}

/** アーカイブ・削除の確かめに渡すチャット（1 件を直に渡すか、配列でまとめて渡す） */
type ChatTarget = Pick<Chat, "id" | "title" | "archived_at">;

/**
 * 1 件ずつ送り、断られたもの（作業中など）は最後にまとめて知らせる。1 件を直に渡したときは失敗をそのまま投げる（呼ぶ側が知らせる）
 */
export async function eachChat<T extends Pick<Chat, "title">>(target: T | readonly T[], action: string, fn: (chat: T) => Promise<unknown>) {
  if (!Array.isArray(target)) {
    await fn(target as T);
    return;
  }
  const failures: string[] = [];
  for (const chat of target as readonly T[]) {
    try {
      await fn(chat);
    } catch (e) {
      failures.push(`「${chatTitle(chat.title)}」: ${errorMessage(e)}`);
    }
  }
  if (failures.length > 0) await alert(`${failures.length} 件は${action}できませんでした`, failures.slice(0, 5).join("\n"));
}

/**
 * 確かめのダイアログに「次からは確かめない」を添えて聞く（やめたら false）。設定で切ってあれば聞かずに true。
 * チェックして実行したら設定を切る（設定の「チャット」で戻せる）
 */
async function confirmUnlessSkipped(setting: Setting<boolean>, options: ConfirmOptions, skipLabel: string): Promise<boolean> {
  if (!readSetting(setting)) return true;
  const answer = await confirm({ ...options, checks: [{ label: `${skipLabel}（設定の「チャット」で戻せます）` }] });
  if (!answer) return false;
  if (answer.checked[0]) writeSetting(setting, false);
  return true;
}

/** 1 件を直に渡したものも配列にする */
const listOf = <T>(target: T | readonly T[]): readonly T[] => (Array.isArray(target) ? (target as readonly T[]) : [target as T]);

/**
 * 確かめてから、チャットをアーカイブする（どれもアーカイブ済みなら戻す。どちらも確かめる。やめたら false）。1 件なら確かめの文に名前と子チャットの数を出す。
 * アーカイブ・戻すはどこから押してもここを通して確かめる。どちらもダイアログの「次からは確かめない」で切れる（アーカイブは chat:confirm-archive・戻すは chat:confirm-restore）
 */
export async function confirmArchiveChats(target: ChatTarget | readonly ChatTarget[]): Promise<boolean> {
  const chats = listOf(target);
  const restore = chats.every((r) => r.archived_at);
  const targets = restore ? chats : chats.filter((r) => !r.archived_at);
  const one = targets.length === 1 && chats.length === 1 ? targets[0] : null;
  const options: ConfirmOptions = one
    ? one.archived_at
      ? { title: `チャット「${chatTitle(one.title)}」をアーカイブから戻しますか？`, message: `一覧に、また出るようになります。${childNote(one, "restore")}`, confirmLabel: "戻す" }
      : {
          title: `チャット「${chatTitle(one.title)}」をアーカイブしますか？`,
          message: `一覧から隠れます。会話の記録は残ります。${childNote(one, "archive")}サイドバーの「チャット」の行の「アーカイブ」を「表示」にすると出せ、右クリックのメニューから戻せます。`,
          confirmLabel: "アーカイブ",
        }
    : restore
      ? {
          title: `${targets.length} 件のチャットをアーカイブから戻しますか？`,
          message: "一覧に、また出るようになります。一緒にアーカイブした子チャットも戻ります（子チャットだけを先にアーカイブしていたものは、アーカイブしたままです）。",
          confirmLabel: "戻す",
        }
      : {
          title: `${targets.length} 件のチャットをアーカイブしますか？`,
          message: "一覧から隠れます。会話の記録は残ります。子チャット（孫も）も一緒にアーカイブします。作業中のチャットはアーカイブできません。",
          confirmLabel: "アーカイブ",
        };
  const ok = await confirmUnlessSkipped(restore ? storage.settings.confirmRestore : storage.settings.confirmArchive, options, `次からは確かめずに${restore ? "戻す" : "アーカイブする"}`);
  if (ok) await eachChat(Array.isArray(target) ? targets : targets[0], restore ? "戻す" : "アーカイブ", (r) => chatsApi.archiveChat(r.id, !restore));
  return ok;
}

/** チャットをサイドバーのプロジェクトの上に固定する（固定していればやめる） */
export const togglePinChat = (chat: Pick<Chat, "id" | "pinned">) => chatsApi.pinChat(chat.id, !chat.pinned);

/**
 * チャットを削除する = Kickoff のゴミ箱へ（消したチャットの入力欄の書きかけの文・添付は、入力欄が知らせ chat_deleted で消す）。label を渡すと、
 * 入れた直後に「元に戻す」の知らせを出す（まとめて消すときは出さない）
 */
export async function deleteChat(chatId: number, label?: string) {
  const { trash_id } = await chatsApi.deleteChat(chatId);
  if (label !== undefined) showTrashedToast(trash_id, label);
}

/**
 * 確かめてから、チャットを削除する（やめたら false）。1 件なら確かめの文に名前と子チャットの数を出す。
 * ダイアログの「次からは確かめない」で確かめを切れる（chat:confirm-delete。ゴミ箱から戻せ、「元に戻す」の知らせも出るため）。
 * 1 件を直に渡したら「元に戻す」の知らせ、配列で渡したら入れた件数を知らせる
 */
export async function confirmDeleteChats(target: Pick<Chat, "id" | "title"> | readonly Pick<Chat, "id" | "title">[]): Promise<boolean> {
  const chats = listOf(target);
  const one = chats.length === 1 ? chats[0] : null;
  const ok = await confirmUnlessSkipped(
    storage.settings.confirmDelete,
    {
      title: one ? `チャット「${chatTitle(one.title)}」を削除しますか？` : `${chats.length} 件のチャットを削除しますか？`,
      message: one
        ? `Kickoff のゴミ箱に ${TRASH_KEEP_DAYS} 日入り、その間はプロジェクトの「ゴミ箱」から戻せます（${TRASH_KEEP_DAYS} 日たつと会話の記録・添付ごと消えます）。${childNote(one, "delete")}残しておきたいときはアーカイブを使ってください。`
        : `Kickoff のゴミ箱に ${TRASH_KEEP_DAYS} 日入り、その間はプロジェクトの「ゴミ箱」から戻せます（${TRASH_KEEP_DAYS} 日たつと会話の記録・添付ごと消えます）。子チャット（孫も）も一緒に削除します。残しておきたいときはアーカイブを使ってください。作業中のチャットは削除できません。`,
      confirmLabel: "削除",
      danger: true,
    },
    "次からは確かめずに削除する",
  );
  if (!ok) return false;
  if (!Array.isArray(target)) {
    const chat = target as Pick<Chat, "id" | "title">;
    await deleteChat(chat.id, chatTitle(chat.title));
    return true;
  }
  await eachChat(chats, "削除", (r) => deleteChat(r.id));
  showToast(`${chats.length} 件のチャットをゴミ箱に入れました（${TRASH_KEEP_DAYS} 日はプロジェクトの「ゴミ箱」から戻せます）`);
  return true;
}

/** まとめて既読にできるチャットか（未読の印がある・失敗が残っている） */
export const canMarkSeen = (chat: Chat): boolean => chat.unread || failureRemains(chat);

/** まとめて既読にする（未読の印と、残っている失敗を消す。どちらもないものはそのまま。手で未読にした覚えも外す） */
export const markChatsSeen = (chats: Chat[]) =>
  eachChat(chats.filter(canMarkSeen), "既読に", (r) => {
    readHolds.release(r.id);
    return chatsApi.markSeen(r.id);
  });

/**
 * 確かめてから、チャットを別のプロジェクトへ移す（右クリックの「プロジェクトを変更」・サイドバーのプロジェクトへのドラッグで共通。やめたら false）。
 * 作業フォルダが変わり（共通へなら共通の作業フォルダ）、グループ・作業場所（ワークツリー）は外れる（子チャットも一緒に移る）。作業のファイルは元の場所に残る。group を渡すと、移したあとそのグループへ入れる
 * （ほかのプロジェクトのグループへ落としたとき）。いま開いているチャットなら、移した先のプロジェクトで開き直す（元のボードからは消えるため）。
 * 配列で渡すとまとめて移し（ドラッグで選んだものを運んだとき。確かめは 1 回）、断られたものは最後にまとめて知らせる
 */
export async function confirmMoveChatToProject(
  target: Chat | readonly Chat[],
  project: { id: number; name: string; kind?: ProjectKind | null },
  { group }: { group?: { id: number; name: string } } = {},
): Promise<boolean> {
  const chats = listOf(target);
  const one = chats.length === 1 ? chats[0] : null;
  const common = isCommonProject({ kind: project.kind ?? null });
  const lost = [chats.some((c) => c.group_id !== null) && "グループ", chats.some((c) => c.worktree_path) && "作業場所（ワークツリー）"].filter(Boolean).join("・");
  const children = chats.reduce((n, c) => n + knownDescendantCount(c.id), 0);
  const ok = await confirm({
    title: one ? `チャット「${chatTitle(one.title)}」を「${project.name}」へ移しますか？` : `${chats.length} 件のチャットを「${project.name}」へ移しますか？`,
    message: [
      common ? `これからの作業は、${COMMON_WORKDIR_LABEL}で行います。` : "これからの作業は、移した先のプロジェクトフォルダ（本体）で行います。",
      "作業したファイルは元のフォルダに残ります。会話はそのまま続けられます。",
      lost && !group ? `いまの${lost}は外れます。` : "",
      lost && group ? `いまの${lost}は外れ、グループ「${group.name}」に入れます。` : "",
      !lost && group ? `グループ「${group.name}」に入れます。` : "",
      children > 0 ? `子チャット ${children} 件（孫も）も一緒に移します。` : "",
    ].join(""),
    confirmLabel: "移動する",
  });
  if (!ok) return false;
  // 開いているかは移す前に見る（移した知らせが応答より先に届くと、元のパネルがタブを閉じて隣のチャットに移り、開いていたことが分からなくなる）
  const route = parse(window.location.hash);
  const shown = route.name === "chat" ? chats.find((c) => c.id === route.chatId) : undefined;
  await eachChat(one ?? chats, "移動", async (chat) => {
    await chatsApi.moveChat(chat.id, project.id);
    if (group) await chatsApi.setChatGroup(chat.id, group.id);
  });
  if (shown) open({ kind: "chat", projectId: project.id, chatId: shown.id });
  return true;
}

/**
 * 選んだ複数のチャットをグループへ移す前の確かめ（ドラッグでグループへ落としたとき・下の欄の「移動」。確かめは 1 回。やめたら false）。
 * アーカイブから戻すもの・親から外すものがあるときだけ聞く（グループを移すだけなら聞かない。1 件ずつと同じ）。戻すだけのときは
 * アーカイブから戻すときの確かめ（chat:confirm-restore）を切っていれば聞かない。skipped は扱わないものの知らせ（「作業中の子チャットの 1 件は移しません」）
 */
export async function confirmChatsToGroup({ count, restore, detach, groupName, skipped }: { count: number; restore: number; detach: number; groupName: string; skipped?: string | null }): Promise<boolean> {
  if (restore === 0 && detach === 0) return true;
  const options: ConfirmOptions = {
    title: `${count} 件のチャットを「${groupName}」へ移しますか？`,
    message: [
      restore > 0 ? `アーカイブ済みの ${restore} 件はアーカイブから戻します。` : "",
      detach > 0 ? `子チャットの ${detach} 件は親から外して親のないチャットにします（親の下へは戻せません）。` : "",
      skipped ? `${skipped}。` : "",
    ].join(""),
    confirmLabel: "移動する",
  };
  if (detach === 0) return confirmUnlessSkipped(storage.settings.confirmRestore, options, "次からは確かめずに戻す");
  return Boolean(await confirm(options));
}

/** confirmMoveChatToProject の、失敗をお知らせで出す形（ドラッグで落としたときなど、待つ人がいないとき） */
export const moveDroppedChatToProject = (chat: Chat | readonly Chat[], project: Parameters<typeof confirmMoveChatToProject>[1], group?: { id: number; name: string }) =>
  void confirmMoveChatToProject(chat, project, { group }).catch((e: unknown) => alert("チャットを移せませんでした", errorMessage(e)));
