// もうすぐ消えるチャットの操作（あと 30 日残す・確認を待っているものをゴミ箱に入れる）。行の出し入れは、コアの知らせで一覧を読み直して行う
import { CHAT_EXPIRY_DAYS } from "@shared/chat/expiry";
import type { ChatExpiryItem } from "@shared/chatExpiry/types";
import { TRASH_KEEP_DAYS } from "@shared/trash/types";
import { showTrashedManyToast, showTrashedToast } from "@/features/trash/ui";
import { alert, confirm, reportFailure } from "@/foundation/ui/kit/ask";
import { showToast } from "@/foundation/ui/kit/toast";
import { chatExpiryApi } from "./api";

export async function keepChat({ chat_id, title }: ChatExpiryItem): Promise<void> {
  try {
    await chatExpiryApi("POST /api/chat-expiry/keep", { body: { chat_ids: [chat_id] } });
    showToast(`「${title}」を、あと ${CHAT_EXPIRY_DAYS} 日残します`);
  } catch (e) {
    await reportFailure("残せませんでした")(e);
  }
}

/** ゴミ箱に入れて、「元に戻す」の知らせを出す（一覧の中で選んで押すので、改めては確かめない） */
export async function trashWaiting(items: readonly ChatExpiryItem[]): Promise<void> {
  try {
    const { trashed, kept } = await chatExpiryApi("POST /api/chat-expiry/trash", { body: { chat_ids: items.map((i) => i.chat_id) } });
    const titles = new Map(items.map((i) => [i.chat_id, i.title]));
    const done = trashed.map((t) => ({ id: t.trash_id, label: titles.get(t.chat_id) ?? "チャット" }));
    if (done.length === 1 && done[0]) showTrashedToast(done[0].id, done[0].label);
    else if (done.length > 1) showTrashedManyToast(done);
    if (kept.length > 0) await alert(`${kept.length} 件は、ゴミ箱に入れずに残しました`, "一覧を開いたあとで動いたか、固定されたなどのため、消す相手ではなくなっていました。");
  } catch (e) {
    await reportFailure("ゴミ箱に入れられませんでした")(e);
  }
}

export async function trashAllWaiting(items: readonly ChatExpiryItem[]): Promise<void> {
  const ok = await confirm({
    title: `${CHAT_EXPIRY_DAYS} 日たった ${items.length} 件を削除しますか？`,
    message: `ゴミ箱に入ります。${TRASH_KEEP_DAYS} 日は元に戻せます。`,
    confirmLabel: "削除",
    danger: true,
  });
  if (ok) await trashWaiting(items);
}
