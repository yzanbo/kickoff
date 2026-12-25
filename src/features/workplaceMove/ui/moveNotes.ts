// 作業場所を移す前に知らせる文（移すダイアログと、タスクの頼むボタンの［作業場所］の枠で同じもの）
import type { Chat } from "@shared/chat/types";
import type { WorkplaceMoveCheck } from "@shared/workplaceMove/types";
import { submodulesNote } from "@shared/workplaceMove/carryNotes";

/** 片付けを予約したワークツリーへ移せない理由 */
export const RESERVED_WORKTREE = "片付けを予約しているワークツリーです。片付けが済むと、そこのチャットは本体に戻ります。";

/** 作業が終わってから移るチャットか（変更は、予約してから移るまでに増える） */
export const movesLater = (chat: Pick<Chat, "status">): boolean => chat.status === "running";

/** 変更を持っていくチェックの名前（later = 作業が終わってから移る） */
export const carryLabel = (later: boolean): string => (later ? "移るときにある、コミットしていない変更も持っていく" : "コミットしていない変更も持っていく");

/** 作業が終わってから移るときに、持っていく変更の範囲 */
export const CARRY_LATER_NOTE = "持っていくなら、移るときにある変更をすべて持っていきます（いまの作業やほかのチャットが、これから増やす分も）。元の場所からは消えます。";

/** 変更を持っていくと巻き込みうる、同じ作業場所で作業中のほかのチャットの文（names がなければ空） */
export const neighborNotes = (names: readonly string[]): string[] => (names.length > 0 ? [`同じ作業場所で、${names.join("・")}も作業中です。持っていくと、そのチャットの変更も一緒に移ります。`] : []);

/** 元の作業場所にそのまま残るもの（フォルダがない・動いているターミナル） */
export function leftNotes(check: WorkplaceMoveCheck): string[] {
  const notes: string[] = [];
  if (check.missing) notes.push("元の作業場所のフォルダが見つからないので、変更の確かめは飛ばします。");
  if (check.terminals.length > 0) {
    const sample = check.terminals.find((t) => t.command)?.command;
    notes.push(`元の作業場所で動いているもの: ターミナル ${check.terminals.length}${sample ? `（${sample} など）` : ""}。止めずに残します（止めるならターミナルのタブから）。`);
  }
  return notes;
}

/** 持っていけない、サブモジュールなどの中の変更 */
export const submoduleNotes = (check: WorkplaceMoveCheck): string[] => (check.submodules.length > 0 ? [`${submodulesNote(check.submodules)}。`] : []);

/** 変更を持っていけない移す先（いまあるワークツリー・本体）で、元に残る変更 */
export const changesLeftNotes = (check: WorkplaceMoveCheck): string[] =>
  check.changes.length > 0 ? [`元の作業場所に、コミットしていない変更が ${check.changes.length} ファイル残ります（持っていけるのは新しいワークツリーへ移すときだけ）。`] : [];
