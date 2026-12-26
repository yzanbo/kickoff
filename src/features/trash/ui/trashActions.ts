// Kickoff のゴミ箱の操作（元に戻す・3 日を待たずに完全に消す・ゴミ箱に入れた直後の「元に戻す」の知らせ）。プロジェクトの「ゴミ箱」の画面・
// 会話の中の kickoff-trash の行・ゴミ箱のプロジェクト・ファイル / ノート / チャット / プロジェクトを消したあとの知らせで共通に使う
import { TRASH_KEEP_DAYS, TRASH_RESTORE_EXISTS, type TrashItem } from "@shared/trash/types";
import { ApiError } from "@/foundation/ui/api/http";
import { trashApi } from "./api";
import { confirm, reportFailure } from "@/foundation/ui/kit/ask";
import { showToast } from "@/foundation/ui/kit/toast";
import { purgedText, purgeMessage } from "./trashText";
import { trashKinds } from "./points";

/**
 * 元に戻す。元の場所に同じ名前があれば、上書きせずに「別の名前で戻すか」を聞く。戻せたら知らせて true（やめた・失敗したら false。失敗はお知らせ）。
 * quiet なら戻せた知らせを出さない（まとめて戻すときは、最後に数だけ知らせる）
 */
export async function restoreFromTrash(item: { id: string; label: string }, { quiet = false } = {}): Promise<boolean> {
  const stops = trashKinds.items().flatMap((v) => (v.whileRestoring ? [v.whileRestoring(item)] : []));
  try {
    return await restoreWithRename(item, quiet);
  } finally {
    for (const stop of stops) stop();
  }
}

async function restoreWithRename(item: { id: string; label: string }, quiet: boolean): Promise<boolean> {
  try {
    const restore = (rename: boolean) => trashApi("POST /api/trash/:itemId/restore", { params: { itemId: item.id }, body: { rename } });
    const result = await restore(false).catch(async (e: unknown) => {
      if (!(e instanceof ApiError) || e.code !== TRASH_RESTORE_EXISTS) throw e;
      const ok = await confirm({
        title: `元の場所に「${item.label}」があります`,
        message: "上書きせずに、「名前 2」のような別の名前で戻しますか？",
        confirmLabel: "別の名前で戻す",
      });
      return ok ? restore(true) : null;
    });
    if (!result) return false;
    if (quiet) return true;
    showToast(result.renamed ? `「${item.label}」を別の名前で戻しました: ${result.path}` : `「${item.label}」を元に戻しました${result.note ? `（${result.note}）` : ""}`);
    return true;
  } catch (e) {
    await reportFailure("元に戻せませんでした")(e);
    return false;
  }
}

/** ゴミ箱に入れた直後の知らせ（「元に戻す」で、その場で戻せる） */
export function showTrashedToast(trashId: string, label: string) {
  showToast(`「${label}」をゴミ箱に入れました（${TRASH_KEEP_DAYS} 日は元に戻せます）`, { label: "元に戻す", run: () => void restoreFromTrash({ id: trashId, label }) });
}

/** まとめてゴミ箱に入れた直後の知らせ（「元に戻す」で、入れたものを順に戻し、戻せた数を知らせる） */
export function showTrashedManyToast(items: readonly { id: string; label: string }[]) {
  showToast(`${items.length} 件をゴミ箱に入れました（${TRASH_KEEP_DAYS} 日は元に戻せます）`, {
    label: "元に戻す",
    run: async () => {
      let restored = 0;
      for (const item of items) if (await restoreFromTrash(item, { quiet: true })) restored += 1;
      if (restored > 0) showToast(`${restored} 件を元に戻しました`);
    },
  });
}

/** 3 日を待たずに 1 件を完全に消す（確かめてから。済んだら、消した・残した理由を知らせて true。やめた・失敗したら false。失敗はお知らせ） */
export async function purgeFromTrash(item: Pick<TrashItem, "id" | "label" | "kind" | "nested_chats" | "project_items">): Promise<boolean> {
  const ok = await confirm({ title: `「${item.label}」を完全に消しますか？`, message: purgeMessage([item.kind], { nestedChats: item.nested_chats, projectItems: item.project_items }), confirmLabel: "完全に消す", danger: true });
  if (!ok) return false;
  try {
    showToast(purgedText(await trashApi("DELETE /api/trash/:itemId", { params: { itemId: item.id } }), item.label));
    return true;
  } catch (e) {
    await reportFailure("完全に消せませんでした")(e);
    return false;
  }
}

/**
 * 3 日を待たずに、並んでいるものをまとめて完全に消す（「ゴミ箱を空にする」。確かめてから。消すのは確かめたときに並んでいたものだけ
 * = あとから入ったものは消さない）。済んだら、消した数と残した理由を知らせて true（やめた・失敗したら false。失敗はお知らせ）
 */
export async function emptyTrash(items: readonly Pick<TrashItem, "id" | "kind" | "project_items">[], title: string): Promise<boolean> {
  if (items.length === 0) return false;
  const ok = await confirm({ title, message: purgeMessage(items.map((i) => i.kind), { projectItems: items.flatMap((i) => i.project_items) }), confirmLabel: "完全に消す", danger: true });
  if (!ok) return false;
  try {
    showToast(purgedText(await trashApi("POST /api/trash/purge", { body: { ids: items.map((i) => i.id) } })));
    return true;
  } catch (e) {
    await reportFailure("完全に消せませんでした")(e);
    return false;
  }
}
