import { TRASH_KEEP_DAYS } from "@shared/trash/types";
import { archiveExpiryNote, deleteKeepNote } from "@shared/chat/expiry";
import { pinnedIncludedNote } from "@shared/chat/family";
import type { Chat } from "@shared/chat/types";
import { ancestors } from "@shared/foundation/tree";
import { failureRemains } from "@shared/chat/state";
import type { ProjectKind } from "@shared/projects/kinds";
import { chatsApi } from "@/features/chat/ui/api/chats";
import { chatTitle } from "./chatTitle";
import { projectMoveMessage } from "./moveProjectModel";
import { confirm, okOrReport, reportFailure, sendEach, type ConfirmOptions } from "@/foundation/ui/kit/ask";
import { confirmUnlessSkipped, type SkipCheck } from "@/foundation/ui/kit/confirmUnlessSkipped";
import { allDescendantsOf, descendantCountOf, pinnedCountOf } from "@/features/chat/ui/store/chatFamilies";
import { knownChat, knownParentOf } from "@/features/chat/ui/store/knownChats";
import { open } from "@/foundation/ui/navigation/open";
import { parse } from "@/foundation/ui/navigation/router";
import { showToast } from "@/foundation/ui/kit/toast";
import { showTrashedToast } from "@/features/trash/ui";
import { settledOf, topmostChats } from "./state/descendants";
import { readHolds } from "./state/readHolds";
import { cancellableCountOf, reservedNote } from "./state/reservedChats";
import { storage } from "./storage";
import { readSetting, type Setting } from "@/foundation/ui/storage";

/** 子チャットがあれば、アーカイブ・戻す・削除の確かめに添える文（子孫も一緒に扱う） */
async function childNote(chat: Pick<Chat, "id">, action: "archive" | "restore" | "delete"): Promise<string> {
  if (action === "archive") {
    const count = await descendantCountOf(chat.id);
    return count > 0 ? `子チャット ${count} 件（孫も）も一緒にアーカイブします。` : "";
  }
  const count = await descendantCountOf(chat.id, { archived: true });
  if (count === 0) return "";
  return action === "restore"
    ? "一緒にアーカイブした子チャットも戻ります（子チャットだけを先にアーカイブしていたものは、アーカイブしたままです）。"
    : `子チャット ${count} 件（孫も）も一緒に削除します。`;
}

/** 固定も外れることの文（固定したものがなければ空。1 件で、固定しているのがそのチャットだけなら短く） */
function pinnedNote(chats: readonly Pick<Chat, "id">[], count: number): string {
  return count === 1 && chats.length === 1 && knownChat(chats[0].id)?.pinned ? "固定も外れます。" : pinnedIncludedNote(count);
}

/** 確かめる。always なら、「次からは確かめない」にしていても聞く（チェックも添えない）: 固定したものを含むとき（ずっと残すつもりの印を、気づかないうちに外さないため）など */
const confirmRemoval = (setting: Setting<boolean>, options: ConfirmOptions, skip: SkipCheck, always: boolean): Promise<boolean> =>
  always ? confirm(options).then((answer) => answer !== null) : confirmUnlessSkipped(setting, options, skip);

/**
 * 確かめの答えのあと・変える前に呼ぶもの（ほかの変更と 1 つにするとき。ボードのタスクのレーンの中のグループの列なら、レーンのタスクにつなぐ・外す）。
 * 答えは、そこで断られたチャットの ID（こちらも変えない。片方だけが変わった形を残さないため。なければ空）。null なら、何も変えずにやめる
 */
export type BeforeChange = () => Promise<ReadonlySet<number> | null>;

/** before を呼び、続けてよいものを返す（やめる・全部を断られたなら空。before がなければ全部） */
export async function passedBefore<T extends Pick<Chat, "id">>(chats: readonly T[], before: BeforeChange | undefined): Promise<readonly T[]> {
  if (!before) return chats;
  const refused = await before();
  return refused === null ? [] : chats.filter((c) => !refused.has(c.id));
}

/** 削除・アーカイブの確かめに渡すチャット */
type DeleteTarget = Pick<Chat, "id" | "title">;
type ChatTarget = Pick<Chat, "id" | "title" | "archived_at">;

/**
 * 1 件ずつ送り、断られたもの（作業中など）は最後にまとめて知らせて（failed は「N 件は」の後ろの文）、送れたものを返す。
 * 1 件を直に渡したときは失敗をそのまま投げる（呼ぶ側が知らせる）
 */
export async function eachChat<T extends Pick<Chat, "title">>(target: T | readonly T[], failed: string, fn: (chat: T) => Promise<unknown>): Promise<readonly T[]> {
  if (!Array.isArray(target)) {
    await fn(target as T);
    return [target as T];
  }
  return sendEach(target as readonly T[], { title: failed, nameOf: (chat) => `「${chatTitle(chat.title)}」` }, fn);
}

/** 「次からは確かめない」のチェック（どれも設定の「チャット」で戻す） */
const skipCheck = (label: string): SkipCheck => ({ label, backIn: "チャット" });

/** 1 件を直に渡したものも配列にする */
const listOf = <T>(target: T | readonly T[]): readonly T[] => (Array.isArray(target) ? (target as readonly T[]) : [target as T]);

/** 済んだもの（settledOf）を受ける（選んだものから外す。やめた・1 件もできなかったら呼ばない） */
interface Settle<T> {
  onSettled?: (done: readonly T[]) => void;
}

/**
 * アーカイブと一緒にすること・確かめ方。groupOf は、そのチャットを一緒に移すグループ（null = 外す・undefined = 変えない）。
 * always は、確かめを切っていても聞くか（1 件ずつ選んでいないものが、1 回押すだけでまとめて動く所）
 */
interface ArchiveExtras<T> extends Settle<T> {
  before?: BeforeChange;
  groupOf?: (chat: T) => number | null | undefined;
  always?: boolean;
}

/**
 * 確かめてから、チャットをアーカイブする（どれもアーカイブ済みなら戻す。どちらも確かめる）。1 件なら確かめの文に名前と子チャットの数を出す。
 * やめた・1 件もできなかったら false（できなかった理由はここで知らせ、投げない）。
 * アーカイブするのは、まだアーカイブしていないもののうち、先祖を渡していないもの（子孫は一緒にしまうので、別に送ると、先祖を戻しても戻らなくなる）。
 * 戻すのは渡したものすべて（子チャットだけを先にアーカイブしていたものは、親を戻しても戻らないため）。
 * 作業場所を移す予約があれば、確かめを切っていても聞き、予約を取りやめてからしまう。
 * アーカイブ・戻すはどこから押してもここを通して確かめる。どちらもダイアログの「次からは確かめない」で切れる（アーカイブは chat:confirm-archive・戻すは chat:confirm-restore）
 */
export function confirmArchiveChats<T extends ChatTarget>(target: T | readonly T[], { before, groupOf, always = false, onSettled }: ArchiveExtras<T> = {}): Promise<boolean> {
  const chats = listOf(target);
  const restore = chats.every((c) => c.archived_at);
  const failed = restore ? "アーカイブから戻せませんでした" : "アーカイブできませんでした";
  return okOrReport(failed, async () => {
    const targets = restore ? chats : topmostChats(chats.filter((c) => !c.archived_at), knownParentOf);
    const one = targets.length === 1 ? targets[0] : null;
    const pinned = restore ? 0 : await pinnedCountOf(targets);
    const pinNote = pinnedNote(targets, pinned);
    const reserved = restore ? 0 : await cancellableCountOf(targets);
    const options: ConfirmOptions = one
      ? restore
        ? { title: `チャット「${chatTitle(one.title)}」をアーカイブから戻しますか？`, message: `一覧に、また出るようになります。${await childNote(one, "restore")}`, confirmLabel: "戻す" }
        : {
            title: reserved > 0 ? `予約を取り消して、チャット「${chatTitle(one.title)}」をアーカイブしますか？` : `チャット「${chatTitle(one.title)}」をアーカイブしますか？`,
            message: `${reservedNote(reserved)}一覧から隠れます。${archiveExpiryNote(pinNote)}${await childNote(one, "archive")}サイドバーの「チャット」の行の「アーカイブ」を「表示」にすると出せ、右クリックのメニューから戻せます。`,
            confirmLabel: "アーカイブ",
          }
      : restore
        ? {
            title: `${targets.length} 件のチャットをアーカイブから戻しますか？`,
            message: "一覧に、また出るようになります。一緒にアーカイブした子チャットも戻ります（子チャットだけを先にアーカイブしていたものは、アーカイブしたままです）。",
            confirmLabel: "戻す",
          }
        : {
            title: reserved > 0 ? `予約を取り消して、${targets.length} 件のチャットをアーカイブしますか？` : `${targets.length} 件のチャットをアーカイブしますか？`,
            message: `${reservedNote(reserved)}一覧から隠れます。${archiveExpiryNote(pinNote)}子チャット（孫も）も一緒にアーカイブします。作業中のチャットはアーカイブできません。`,
            confirmLabel: "アーカイブ",
          };
    const ok = await confirmRemoval(restore ? storage.settings.confirmRestore : storage.settings.confirmArchive, options, skipCheck(`次からは確かめずに${restore ? "戻す" : "アーカイブする"}`), always || pinned > 0 || reserved > 0);
    if (!ok) return false;
    const rest = await passedBefore(targets, before);
    const sent = await eachChat(one && rest.length > 0 ? one : rest, failed, (c) => chatsApi.archiveChat(c.id, !restore, groupOf?.(c), { cancelReservations: reserved > 0 }));
    if (sent.length === 0) return false;
    onSettled?.(settledOf(chats, targets, sent, knownParentOf));
    return true;
  });
}

/** チャットをサイドバーのプロジェクトの上に固定する（固定していればやめる） */
export const togglePinChat = (chat: Pick<Chat, "id" | "pinned">) => chatsApi.pinChat(chat.id, !chat.pinned);

/**
 * チャットを削除する = Kickoff のゴミ箱へ（消したチャットの入力欄の書きかけの文・添付は、入力欄が知らせ chat_deleted で消す）。label を渡すと、
 * 入れた直後に「元に戻す」の知らせを出す（まとめて消すときは出さない）。作業場所を移す予約は、先に取りやめる
 */
export async function deleteChat(chatId: number, label?: string) {
  const { trash_id } = await chatsApi.deleteChat(chatId, { cancelReservations: true });
  if (label !== undefined) showTrashedToast(trash_id, label);
}

/**
 * 確かめてから、チャットを削除する（やめた・1 件もできなかったら false。できなかった理由はここで知らせ、投げない）。先祖も渡したチャットは、先祖と一緒に消えるので送らない。
 * 1 件なら確かめの文に名前と子チャットの数を出し、消したあとに「元に戻す」の知らせを出す（2 件以上は、入れた件数を知らせる）。
 * ダイアログの「次からは確かめない」で確かめを切れる（chat:confirm-delete。ゴミ箱から戻せるため）
 */
export function confirmDeleteChats<T extends DeleteTarget>(target: T | readonly T[], { onSettled }: Settle<T> = {}): Promise<boolean> {
  const failed = "削除できませんでした";
  return okOrReport(failed, async () => {
    const all = listOf(target);
    const chats = topmostChats(all, knownParentOf);
    const one = chats.length === 1 ? chats[0] : null;
    const pinned = await pinnedCountOf(chats);
    const pinNote = pinnedNote(chats, pinned);
    const note = reservedNote(await cancellableCountOf(chats, { archived: true }));
    const ok = await confirmRemoval(
      storage.settings.confirmDelete,
      {
        title: one ? `チャット「${chatTitle(one.title)}」を削除しますか？` : `${chats.length} 件のチャットを削除しますか？`,
        message: one
          ? `Kickoff のゴミ箱に ${TRASH_KEEP_DAYS} 日入り、その間はプロジェクトの「ゴミ箱」から戻せます（${TRASH_KEEP_DAYS} 日たつと会話の記録・添付ごと消えます）。${await childNote(one, "delete")}${note}${deleteKeepNote(pinNote)}`
          : `Kickoff のゴミ箱に ${TRASH_KEEP_DAYS} 日入り、その間はプロジェクトの「ゴミ箱」から戻せます（${TRASH_KEEP_DAYS} 日たつと会話の記録・添付ごと消えます）。子チャット（孫も）も一緒に削除します。${note}${deleteKeepNote(pinNote)}作業中のチャットは削除できません。`,
        confirmLabel: "削除",
        danger: true,
      },
      skipCheck("次からは確かめずに削除する"),
      pinned > 0,
    );
    if (!ok) return false;
    const sent = await eachChat(one ?? chats, failed, (c) => deleteChat(c.id, one ? chatTitle(one.title) : undefined));
    if (sent.length === 0) return false;
    if (!one) showToast(`${sent.length} 件のチャットをゴミ箱に入れました（${TRASH_KEEP_DAYS} 日はプロジェクトの「ゴミ箱」から戻せます）`);
    onSettled?.(settledOf(all, chats, sent, knownParentOf));
    return true;
  });
}

/** まとめて既読にできるチャットか（未読の印がある・失敗が残っている） */
export const canMarkSeen = (chat: Chat): boolean => chat.unread || failureRemains(chat);

/** まとめて既読にする（未読の印と、残っている失敗を消す。どちらもないものはそのまま。手で未読にした覚えも外す）。全部断られたら false */
export async function markChatsSeen(chats: readonly Chat[], { onSettled }: Settle<Chat> = {}): Promise<boolean> {
  const unseen = chats.filter(canMarkSeen);
  const sent = await eachChat(unseen, "既読にできませんでした", (r) => {
    readHolds.release(r.id);
    return chatsApi.markSeen(r.id);
  });
  if (unseen.length > 0 && sent.length === 0) return false;
  // 親と子は別々に既読にするので、断られた親についていくものはない
  onSettled?.(settledOf(chats, unseen, sent, () => null));
  return true;
}

/** ほかのプロジェクトへ移すのと一緒にすること（そのプロジェクトのグループへ落としたとき） */
interface MoveExtras {
  /** 移す先で入れるグループ（省けばグループなし） */
  group?: { id: number; name: string };
  /** アーカイブから戻すもの（移すものと、それについていくアーカイブ済みの子チャット） */
  restore?: readonly Chat[];
}

/**
 * 確かめてから、チャットを別のプロジェクトへ移す（右クリックの「プロジェクトを変更」・サイドバーのプロジェクトへのドラッグで共通）。移したチャットを、移したあとの形で返す（やめた・1 件も移せなかったら空）。
 * 作業フォルダが変わり（共通へなら共通の作業フォルダ）、グループ・タスクとのつながり・作業場所（ワークツリー）は外れる（子チャットも、アーカイブ済みも一緒に移る）。作業のファイルは元の場所に残る。
 * ほかのプロジェクトのグループへ落としたときは、そのグループに入れる・アーカイブから戻すのも、移すのと 1 回で頼む（別に頼むと、断られたときに移っただけのチャットが残る）。
 * いま開いているチャットを移せたら、移した先のプロジェクトで開き直す（元のボードからは消えるため）。
 * 配列で渡すとまとめて移し（ドラッグで選んだものを運んだとき。確かめは 1 回）、断られたものは最後にまとめて知らせる
 */
export async function confirmMoveChatToProject(
  target: Chat | readonly Chat[],
  project: { id: number; name: string; kind: ProjectKind | null },
  { group, restore = [] }: MoveExtras = {},
): Promise<readonly Chat[]> {
  const chats = listOf(target);
  const one = chats.length === 1 ? chats[0] : null;
  const restoreNote =
    restore.length === 0 ? "" : restore.length === 1 && restore[0].id === one?.id ? `アーカイブから戻します。${await childNote(one, "restore")}` : `アーカイブ済みの ${restore.length} 件はアーカイブから戻します。`;
  const ok = await confirm({
    title: one ? `チャット「${chatTitle(one.title)}」を「${project.name}」へ移しますか？` : `${chats.length} 件のチャットを「${project.name}」へ移しますか？`,
    message: projectMoveMessage({ chats, descendants: await allDescendantsOf(chats), project, groupName: group?.name ?? null, restoreNote, reservedNote: reservedNote(await cancellableCountOf(chats, { archived: true })) }),
    confirmLabel: "移動する",
  });
  if (!ok) return [];
  // 開いているかは移す前に見る（移した知らせが応答より先に届くと、元のパネルがタブを閉じて隣のチャットに移り、開いていたことが分からなくなる）
  const route = parse(window.location.hash);
  const shown = route.name === "chat" ? chats.find((c) => c.id === route.chatId) : undefined;
  const restoring = new Set(restore.map((c) => c.id));
  const moved: Chat[] = [];
  const sent = await eachChat(one ?? chats, "移動できませんでした", async (chat) => {
    moved.push(await chatsApi.moveChat(chat.id, project.id, { groupId: group?.id, restore: restoring.has(chat.id) }));
  });
  if (shown && sent.includes(shown)) open({ kind: "chat", projectId: project.id, chatId: shown.id });
  // 移したものについていくアーカイブ済みの子チャット（子チャットだけを先にしまっていたら、親を戻しても戻らない）は、親を移せたら戻す
  const gone = new Set(sent.map((c) => c.id));
  const along = restore.filter((c) => ancestors(c.id, (id) => knownParentOf(id) ?? undefined).some((id) => gone.has(id)));
  await eachChat(along, "アーカイブから戻せませんでした", (c) => chatsApi.archiveChat(c.id, false));
  return moved;
}

/**
 * 選んだ複数のチャットをグループへ移す前の確かめ（ドラッグでグループへ落としたとき・下の欄の「移動」。確かめは 1 回。やめたら null。asked は確かめを出したか）。
 * アーカイブから戻すもの・親から外すものがあるときだけ聞く（グループを移すだけなら聞かない。1 件ずつと同じ）。戻すだけのときは
 * アーカイブから戻すときの確かめ（chat:confirm-restore）を切っていれば聞かない。skipped は扱わないものの知らせ（「作業中の子チャットの 1 件は移しません」）
 */
export async function confirmChatsToGroup({ count, restore, detach, groupName, skipped }: { count: number; restore: number; detach: number; groupName: string; skipped?: string | null }): Promise<{ asked: boolean } | null> {
  if (restore === 0 && detach === 0) return { asked: false };
  const options: ConfirmOptions = {
    title: `${count} 件のチャットを「${groupName}」へ移しますか？`,
    message: [
      restore > 0 ? `アーカイブ済みの ${restore} 件はアーカイブから戻します。` : "",
      detach > 0 ? `子チャットの ${detach} 件は親から外して親のないチャットにします（親の下へは戻せません）。` : "",
      skipped ? `${skipped}。` : "",
    ].join(""),
    confirmLabel: "移動する",
  };
  if (detach > 0) return (await confirm(options)) && { asked: true };
  // 「次からは確かめない」にして実行すると設定が変わるので、出すかは聞く前に見る
  const asked = readSetting(storage.settings.confirmRestore);
  return (await confirmUnlessSkipped(storage.settings.confirmRestore, options, skipCheck("次からは確かめずに戻す"))) ? { asked } : null;
}

/** confirmMoveChatToProject の、失敗をお知らせで出す形（ドラッグで落としたときなど、待つ人がいないとき。失敗も空） */
export async function moveDroppedChatToProject(...args: Parameters<typeof confirmMoveChatToProject>): Promise<readonly Chat[]> {
  try {
    return await confirmMoveChatToProject(...args);
  } catch (e) {
    void reportFailure("チャットを移せませんでした")(e);
    return [];
  }
}
