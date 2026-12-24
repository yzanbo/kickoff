// 取り込み待ちの行と、取り込む前の確かめの計算（行のボタンの文・控えを読めないわけ・取り込めるもの・確かめが要るか・確かめの題と説明・結果のお知らせの文）
import { formatTaskNumber, taskTitle } from "@shared/chat/chatTask";
import type { BackupProblem, PendingFolder, TaskImportResult } from "@shared/tasks/types";

/** 行のボタンの文（控えがあれば控えのとおりに戻し、なければ印の状態か仕様作成で取り込む） */
export const importLabelOf = (p: Pick<PendingFolder, "backup">): string => (p.backup ? "控えから戻す" : "取り込む");

/** 控えを読めないわけに添える、取り込んだらどうなるか（読めない控えは別の名前で残し、新しい形の控えは書き直さない。どちらも中身は使わない） */
export const BACKUP_PROBLEM_TIPS: Record<BackupProblem, string> = {
  unreadable: "取り込むと、控えは別の名前で残し、名前の頭の印の状態で取り込みます",
  too_new: "取り込むと、控えはそのまま残し（書き直さない）、名前の頭の印の状態で取り込みます",
};

/** 取り込めるもの（同じ番号のタスクがあるものを除く） */
export const importableOf = (list: readonly PendingFolder[]): PendingFolder[] => list.filter((p) => !p.duplicate);

/**
 * 行のボタンで 1 つ取り込むときに確かめるか（名前が変わる = 印を外す・チャットをつなぐ、控えがあるのに使えない = ステップなどを戻せないときだけ。
 * 控えのとおりに戻すだけなら聞かない）
 */
export const needsImportConfirm = (p: Pick<PendingFolder, "mark" | "chats" | "backup_problem">): boolean => p.mark !== null || p.chats.length > 0 || p.backup_problem !== null;

/** 確かめの題（1 件なら番号と名前） */
export function importTitleOf(list: readonly PendingFolder[]): string {
  const only = list.length === 1 ? list[0] : undefined;
  return only ? `「${taskTitle(only)}」を取り込みますか？` : `取り込み待ちの ${list.length} 件を取り込みますか？`;
}

/** 確かめに添える説明（取り込むものに当てはまるものだけ。skipped は同じ番号のタスクがあって取り込まない数） */
export function importNotesOf(list: readonly PendingFolder[], skipped: number): string[] {
  const notes: string[] = [];
  if (list.some((p) => p.backup)) notes.push("控えのあるものは、控えのとおり（状態・ステップ・参考資料・記録）に戻します。");
  if (list.some((p) => p.backup_problem === "unreadable")) notes.push("読めない控えは中身を使わず、別の名前で残します（ステップ・参考資料・記録は戻りません）。");
  if (list.some((p) => p.backup_problem === "too_new")) notes.push("新しい Kickoff の形の控えは中身を使わず、書き直さずに残します（ステップ・参考資料・記録は戻りません）。");
  if (list.some((p) => p.mark !== null)) notes.push("名前の頭の印（【仕様済】【済】【取消】）は状態として読み、フォルダと、フォルダと同じ名前のファイルの名前から外します。");
  if (list.some((p) => p.chats.length > 0)) notes.push("名前が番号で始まるチャットをつなぎ、名前から番号と印を外します。");
  if (skipped > 0) notes.push(`同じ番号のタスクがある ${skipped} 件は取り込みません。`);
  return notes;
}

/** つなぐチャットの 1 行（アーカイブしたものはそう添える） */
export const importChatsText = (p: Pick<PendingFolder, "chats">): string => p.chats.map((c) => (c.archived ? `${c.title}（アーカイブ済み）` : c.title)).join("、");

/** 取り込んだあとのお知らせ（取り込めなかったものの理由・読めない控えを残した名前・入れなかった完了待ち。どれもなければ null） */
export function importNoticeOf(result: TaskImportResult): { title: string; message: string } | null {
  const { imported, failed, kept_backups: kept, dropped_waits: dropped } = result;
  if (failed.length === 0 && kept.length === 0 && dropped.length === 0) return null;
  const title =
    failed.length === 0 ? (kept.length > 0 ? "読めない控えを別の名前で残しました" : "入れなかった完了待ちがあります") : imported.length > 0 ? `${imported.length} 件を取り込み、${failed.length} 件は取り込めませんでした` : "取り込めませんでした";
  const lines = failed.map((f) => `・${f.folder}: ${f.error}`);
  if (kept.length > 0) {
    if (failed.length > 0) lines.push("", "読めない控えは別の名前で残しました:");
    lines.push(...kept.map((k) => `・${k.folder}/${k.file}`));
  }
  if (dropped.length > 0) {
    if (lines.length > 0) lines.push("", "入れなかった完了待ち:");
    lines.push(...dropped.map((w) => `・${formatTaskNumber(w.number)} が ${formatTaskNumber(w.target)} を待つ${w.reason === null ? "" : `（${w.reason}）`}: ${w.why}`));
  }
  return { title, message: lines.join("\n") };
}
