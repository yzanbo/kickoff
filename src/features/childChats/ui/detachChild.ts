// 子チャットを親から外す（親のないチャットにする・自分の先祖の子に上げる）。メニュー（「親から外す ▸」）とサイドバーのドラッグで共通の確かめと後始末
// 付け替え（ほかのチャットの下へ）はしない
import type { Chat } from "@shared/chat/types";
import { childChatsApi } from "./api";
import { open } from "@/foundation/ui/navigation/open";
import { knownChat, chatsApi, chatTitle, ancestorsOf, eachChat, passedBefore, type BeforeChange } from "@/features/chat/ui";
import { alert, confirm } from "@/foundation/ui/kit/ask";
import { closeTabsWhere } from "@/features/panel/ui";

/**
 * 外す先（parentId: null = 親のないチャット（groupId のグループへ）/ 先祖の ID = その子に上げる）。
 * restore は、アーカイブ済みなら一緒に戻す（戻さないと、並べる先の一覧に出ない）
 */
export interface DetachTo {
  parentId: number | null;
  groupId?: number | null;
  restore?: boolean;
}

/**
 * 確かめてから外すときの外す先。groupName は確かめの文に出す並べる先の名前（グループ名・「No Chat Group」）。
 * along は、一緒に選んだ、この下のアーカイブ済みの子チャット（外したら一緒に戻す）
 */
export interface DetachRequest extends DetachTo {
  groupName?: string;
  along?: readonly Chat[];
}

/** 上げられる先（自分の先祖のうち、いまの親を除いたもの。根 → 親の親の順。読み込んだ一覧でたどれたところまで） */
export function raiseTargets(chat: Chat): Chat[] {
  return ancestorsOf(chat, knownChat).slice(0, -1);
}

/** 作業中なら外せない理由（その下の孫などが作業中でも、外すのはこのチャットだけなので断らない） */
export const detachBlockReason = (chat: Pick<Chat, "status">): string | null =>
  chat.status === "running" ? "作業中の子チャットは親から外せません。終わってから（または中断してから）行ってください" : null;

/** 外したあとに置く所（確かめの文の初め。アーカイブ済みのまま外すものは、ふだんの一覧には並ばない） */
function placeNote(chat: Chat, { parentId, groupName, restore }: DetachRequest): string {
  if (parentId !== null) return `「${chatTitle(knownChat(parentId)?.title ?? "")}」の子チャットにします。`;
  if (chat.archived_at && !restore) return `親のないチャットに${groupName ? `して、「${groupName}」へ移し` : "し"}ます（アーカイブ済みのままです）。`;
  return `${chat.archived_at ? "アーカイブから戻し、" : ""}親のないチャットにして、サイドバーの${groupName ? `「${groupName}」` : "一覧"}に並べます。`;
}

/**
 * 確かめてから子チャットを親から外す（作業中なら理由を知らせて外さない）。外したら、親のないチャットにしたときは右の欄のそのタブを閉じ、
 * そのタブを見ていたなら親のないチャットとしてチャットのパネルで開き直す（別ウィンドウはそのまま。先祖の子に上げたときは同じ右の欄なので残す）。
 * 外したら外したあとのチャット、やめた・外せなければ null。失敗は投げる（呼ぶ側が知らせる）。along を戻せなかったときは、外したあとなのでここで知らせる
 */
export async function detachChild(chat: Chat, to: DetachRequest, before?: BeforeChange): Promise<Chat | null> {
  const blocked = detachBlockReason(knownChat(chat.id) ?? chat);
  if (blocked) {
    await alert("親から外せません", blocked);
    return null;
  }
  const parent = chat.parent_chat_id === null ? undefined : knownChat(chat.parent_chat_id);
  const parentName = parent ? `「${chatTitle(parent.title)}」` : "親チャット";
  const along = to.along ?? [];
  const alongNote = along.length > 0 ? `一緒に選んだアーカイブ済みの ${along.length} 件も、アーカイブから戻します。` : "";
  const ok = await confirm({
    title: `「${chatTitle(chat.title)}」を${parentName}から外しますか？`,
    message: `${placeNote(chat, to)}\n親の発言の下のチップは消え、${parentName}の下へは戻せません。会話はそのまま続けられ、この下の子チャット（孫など）も一緒についていきます。${alongNote}`,
    confirmLabel: to.parentId === null ? "親から外す" : "子にする",
  });
  if (!ok || (await passedBefore([chat], before)).length === 0) return null;
  const detached = await detachChildNow(chat, to);
  await eachChat(along, "アーカイブから戻せませんでした", (c) => chatsApi.archiveChat(c.id, false));
  return detached;
}

/**
 * 確かめずに子チャットを親から外す（呼ぶ側がまとめて 1 回確かめたとき。サイドバーのドラッグで選んだものを運んだ・下の欄の「移動」）。後始末は detachChild と同じ。
 * 失敗（作業中など）は投げる
 */
export async function detachChildNow(chat: Pick<Chat, "id">, to: DetachTo): Promise<Chat> {
  const body = { parent_chat_id: to.parentId, ...(to.parentId === null ? { group_id: to.groupId ?? null } : {}), ...(to.restore ? { archived: false as const } : {}) };
  const detached = await childChatsApi("POST /api/chats/:chatId/detach", { params: { chatId: chat.id }, body });
  if (detached.parent_chat_id === null) reopenDetached(detached);
  return detached;
}

/**
 * 確かめてから、選んだ複数の子チャットをまとめて先祖 parentId の子に上げる（サイドバーで選んだものを先祖の行へドラッグしたとき。確かめは 1 回。
 * note は扱わないものの知らせ）。断られたもの（作業中になったなど）は最後にまとめて知らせる
 */
export async function raiseChildren(chats: readonly Chat[], parentId: number, note?: string | null): Promise<void> {
  const to = knownChat(parentId);
  const ok = await confirm({
    title: `${chats.length} 件の子チャットを「${chatTitle(to?.title ?? "")}」の子チャットにしますか？`,
    message: `いまの親の発言の下のチップは消え、いまの親の下へは戻せません。会話はそのまま続けられ、それぞれの下の子チャット（孫など）も一緒についていきます。${note ? `${note}。` : ""}`,
    confirmLabel: "子にする",
  });
  if (ok) await eachChat(chats, "移動できませんでした", (c) => detachChildNow(c, { parentId }));
}

/** 親のないチャットにしたチャットのタブを、右の欄（どのチャットの右の欄でも）から閉じ、見ていたならチャットのパネルで開き直す */
function reopenDetached(chat: Chat) {
  const { wasVisible } = closeTabsWhere("agents", (t) => t.kind === "child" && t.childId === chat.id);
  if (wasVisible) open({ kind: "chat", projectId: chat.project_id, chatId: chat.id });
}
