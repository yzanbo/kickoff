// 片付けのダイアログをどの知らせで開くかの決め方（純粋な関数。PrNoticeHost が使う）
import type { WorktreePrNotice } from "@shared/git/types";

/** 知らせを見分けるキー（プロジェクト・ワークツリー・PR の番号。@/features/worktrees/ui の noticeKey と同じ形を受け取る） */
type KeyOf = (notice: WorktreePrNotice) => string;

/**
 * ひとりでに開く知らせ（メインウィンドウだけが使う）。まだ確認を閉じておらず、このウィンドウでまだ開いていないもの（shown）の先頭。
 * ほかのダイアログを開いている間・片付け中の知らせは開かない（1 つずつ。片付けに失敗して戻ったら、まだ開いていなければ開く）
 */
export function nextAutoNotice(notices: readonly WorktreePrNotice[], shown: ReadonlySet<string>, opening: boolean, keyOf: KeyOf): WorktreePrNotice | null {
  if (opening) return null;
  return notices.find((n) => !n.dismissed && !n.cleaning && !shown.has(keyOf(n))) ?? null;
}

/**
 * 印から開き直す頼み（知らせのキー）に当たる知らせ。どのウィンドウでも、頼んだウィンドウの中に開く
 * （ほかのウィンドウで同じ知らせのダイアログが開いていても、そちらは閉じない）。知らせがもうない・片付け中なら null
 */
export function requestedNotice(notices: readonly WorktreePrNotice[], requested: string | null, keyOf: KeyOf): WorktreePrNotice | null {
  if (requested === null) return null;
  return notices.find((n) => keyOf(n) === requested && !n.cleaning) ?? null;
}
