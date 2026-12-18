// 直す指摘（☑）と修正の記録を DB に当てる（修正の状態へ入ったとき・☑ が変わったとき）。状態を移す・指摘を変えるトランザクションの中で呼ぶ。
// どの指摘に ☑ を付けるか・断るかは @shared/tasks/findings の fixEntryCheckOf、どの記録がいまの記録かは currentFixRecordOf
import type { TaskState } from "@shared/chat/chatTask";
import { fixEntryCheckOf, fixingSideOf, scopeOfSide } from "@shared/tasks/findings";
import type { TaskMoveVia } from "@shared/tasks/types";
import { Invalid } from "@/foundation/core/errors";
import type { TaskRow } from "./db/tasks";
import type { TaskService } from "./service";

/** いまの修正の状態の記録の対象を ☑ に合わせる（修正の状態でなければ何もしない。記録がなければ作らない: 作るのは入ったときだけ） */
export function syncFixRecord(s: TaskService, t: Pick<TaskRow, "id" | "state">): void {
  const side = fixingSideOf(t.state);
  if (side === null) return;
  const record = s.reviews.fixRecords.current(t.id, side);
  if (record) s.reviews.fixRecords.sync(record.id, t.id, scopeOfSide(side));
}

/** 修正の状態へ入るときの様子（stateEntry の StateEntry と同じ項目） */
interface FixEntry {
  from: TaskState;
  now: string;
  via?: TaskMoveVia;
  fixIds: readonly number[] | null;
}

/**
 * 修正の状態 to へ入るときの ☑ と記録（状態を書き換える前に呼ぶ。修正の状態でなければ何もしない）。
 * - ☑: 元に戻した（via: undo）・直す指摘を選んで入った（fixIds。先に ☑ を付けておく）・修正ステップ作成から修正中へ進んだときは変えない。
 *   ほかは、直す範囲の ☑ が 0 件なら範囲の未対応に付け、付けるものがなければ断る（☑ が 0 件のまま修正に入らないため）
 * - 記録: その側のいまの記録を続け、なければ作る（元に戻したときは作らない: 新しく直し始めたのではないため）。対象は ☑ に合わせる
 */
export function enterFixing(s: TaskService, t: TaskRow, to: TaskState, e: FixEntry): void {
  const side = fixingSideOf(to);
  if (side === null) return;
  const keep = e.via === "undo" || e.fixIds !== null || (to === "impl_review_fixing" && e.from === "impl_review_fix_step_writing");
  if (!keep) {
    const check = fixEntryCheckOf(to, s.reviews.listFindings(t.id));
    if (check.kind === "refuse") throw new Invalid(check.reason);
    if (check.kind === "check") s.reviews.setSelection(t.id, check.ids, true);
  }
  const record = s.reviews.fixRecords.current(t.id, side) ?? (e.via === "undo" ? undefined : s.reviews.fixRecords.create(t.id, side, e.now));
  if (record) s.reviews.fixRecords.sync(record.id, t.id, scopeOfSide(side));
}
