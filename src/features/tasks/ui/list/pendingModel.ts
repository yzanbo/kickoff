// 取り込み待ちの行と、取り込む前の確かめの計算（行のボタンの文・取り込めるもの・確かめが要るか・確かめの題と説明・結果のお知らせの文）
import { formatTaskNumber } from "@shared/chat/chatTask";
import type { PendingFolder, TaskImportResult } from "@shared/tasks/types";

/** 行のボタンの文（控えがあれば控えのとおりに戻し、なければ印の状態か検討中でタスクにする） */
export const importLabelOf = (p: Pick<PendingFolder, "backup">): string => (p.backup ? "控えから戻す" : "タスクにする");

/** 取り込めるもの（同じ番号のタスクがあるものを除く） */
export const importableOf = (list: readonly PendingFolder[]): PendingFolder[] => list.filter((p) => !p.duplicate);

/** 行のボタンで 1 つ取り込むときに確かめるか（名前が変わる = 印を外す・チャットをつなぐときだけ。控えのとおりに戻すだけなら聞かない） */
export const needsImportConfirm = (p: Pick<PendingFolder, "mark" | "chats">): boolean => p.mark !== null || p.chats.length > 0;

/** 確かめの題（1 件なら番号と名前） */
export function importTitleOf(list: readonly PendingFolder[]): string {
  const only = list.length === 1 ? list[0] : undefined;
  return only ? `「${formatTaskNumber(only.number)} ${only.name}」を取り込みますか？` : `取り込み待ちの ${list.length} 件を取り込みますか？`;
}

/** 確かめに添える説明（取り込むものに当てはまるものだけ。skipped は同じ番号のタスクがあって取り込まない数） */
export function importNotesOf(list: readonly PendingFolder[], skipped: number): string[] {
  const notes: string[] = [];
  if (list.some((p) => p.backup)) notes.push("控えのあるものは、控えのとおり（状態・ステップ・参考資料・記録）に戻します。");
  if (list.some((p) => p.mark !== null)) notes.push("名前の頭の印（【仕様済】【済】【取消】）は状態として読み、フォルダと、フォルダと同じ名前のファイルの名前から外します。");
  if (list.some((p) => p.chats.length > 0)) notes.push("名前が番号で始まるチャットをつなぎ、名前から番号と印を外します。");
  if (skipped > 0) notes.push(`同じ番号のタスクがある ${skipped} 件は取り込みません。`);
  return notes;
}

/** つなぐチャットの 1 行（アーカイブしたものはそう添える） */
export const importChatsText = (p: Pick<PendingFolder, "chats">): string => p.chats.map((c) => (c.archived ? `${c.title}（アーカイブ済み）` : c.title)).join("、");

/** 取り込めなかったもののお知らせ（題とフォルダごとの理由。なければ null） */
export function importFailureOf(result: TaskImportResult): { title: string; message: string } | null {
  if (result.failed.length === 0) return null;
  const title = result.imported.length > 0 ? `${result.imported.length} 件を取り込み、${result.failed.length} 件は取り込めませんでした` : "取り込めませんでした";
  return { title, message: result.failed.map((f) => `・${f.folder}: ${f.error}`).join("\n") };
}
