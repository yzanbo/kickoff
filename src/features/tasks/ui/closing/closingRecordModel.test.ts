import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import type { ClosingFailure, ClosingResult } from "@shared/tasks/closing";
import type { TaskEvent, TaskEventDetail } from "@shared/tasks/history";
import { outcomeOf } from "./closingRecordModel";

const NOW = "2026-12-24T00:00:00Z";
/** 時刻が 1 時間ずつ進む記録（古い順） */
const eventsOf = (...details: TaskEventDetail[]): TaskEvent[] => details.map((detail, i) => ({ id: i + 1, actor: "user", created_at: `2026-12-01T0${i}:00:00Z`, detail }));
const moved = (from: TaskState, to: TaskState): TaskEventDetail => ({ kind: "state", from, to, reason: null });
const resultOf = (patch: Partial<ClosingResult>): ClosingResult => ({ removed: [], remotes_started: [], dropped: 0, archived: 0, kept_chats: [], failures: [], ...patch });
const closed = (to: "done" | "cancelled", patch: Partial<ClosingResult>): TaskEventDetail => ({ kind: "closing", to, result: resultOf(patch) });
const branch = (name: string): ClosingResult["removed"][number] => ({ kind: "branch", name, branch_deleted: true });
const failed = (kind: ClosingFailure["kind"], name: string): ClosingFailure => ({ kind, name, reason: "使用中" });

test("完了の欄: 完了にした日時と、状態を移したあとに書かれる片付けの記録を出す", () => {
  const events = eventsOf(moved("implementing", "done_checking"), moved("done_checking", "done"), closed("done", { removed: [branch("feat")], archived: 2, dropped: 1, remotes_started: ["origin/feat"] }));
  assert.deepEqual(outcomeOf(events, "done", NOW), {
    at: "2026-12-01T01:00:00Z",
    done: ["消しました: ブランチ feat", "GitHub 側のブランチを消し始めました: origin/feat", "チャットを 2 件アーカイブしました", "1 件の再開を取り消しました"],
    left: [],
  });
});

test("やり直した片付け: 済んだことは全部の分を合わせ、できなかったことは最後の分だけ。完了の欄に「移せませんでした」は出さない", () => {
  const events = eventsOf(
    moved("implementing", "done_checking"),
    closed("done", { removed: [branch("a")], archived: 1, failures: [failed("branch", "b"), failed("state", "完了")] }),
    moved("done_checking", "done"),
    closed("done", { removed: [branch("a"), branch("b")], archived: 1, failures: [failed("branch", "c"), failed("state", "完了")] }),
  );
  assert.deepEqual(outcomeOf(events, "done", NOW), {
    at: "2026-12-01T02:00:00Z",
    done: ["消しました: ブランチ a・ブランチ b", "チャットを 2 件アーカイブしました"],
    left: ["ブランチ「c」を消せませんでした: 使用中"],
  });
});

test("削除したチャットの数: 何回かの片付けの分を合わせ、数のない前の記録は 0 と読む", () => {
  const events = eventsOf(moved("implementing", "done_checking"), closed("done", { archived: 1 }), closed("done", { trashed: 2 }), moved("done_checking", "done"), closed("done", { trashed: 1 }));
  assert.deepEqual(outcomeOf(events, "done", NOW).done, ["チャットを 1 件アーカイブしました", "チャットを 3 件削除しました"]);
});

test("できなかったことが手で片付いたあとの空の片付けが最後なら、完了でも取消でも「できなかった」を出さない", () => {
  const done = eventsOf(moved("implementing", "done_checking"), closed("done", { archived: 1, failures: [failed("branch", "b")] }), moved("done_checking", "done"), closed("done", {}));
  assert.deepEqual(outcomeOf(done, "done", NOW), { at: "2026-12-01T02:00:00Z", done: ["チャットを 1 件アーカイブしました"], left: [] });
  const cancelled = eventsOf(moved("implementing", "cancelled"), closed("cancelled", { kept_chats: ["調べる"], failures: [failed("branch", "b")] }), closed("cancelled", {}));
  assert.deepEqual(outcomeOf(cancelled, "cancelled", NOW), { at: NOW, done: [], left: [] });
});

test("やり直しても変わらない注意（控えを作れなかった・会話を引き継げなかった）は、押し直したあとも残し、同じものは重ねない", () => {
  const lasting = [failed("trash_copy", "a"), failed("move_chat", "調べる")];
  for (const last of [{ archived: 1 }, {}, { failures: [failed("trash_copy", "a")] }]) {
    const events = eventsOf(moved("implementing", "done_checking"), closed("done", { removed: [branch("a")], failures: [failed("branch", "b"), ...lasting] }), moved("done_checking", "done"), closed("done", last));
    assert.deepEqual(outcomeOf(events, "done", NOW).left, ["使用中", "チャット「調べる」は本体へ移しましたが、会話を引き継げませんでした: 使用中"]);
  }
});

test("前の回の片付けは出さない: 完了から戻してもう一度完了確認に入ると、それより後ろだけを見る", () => {
  const events = eventsOf(moved("implementing", "done_checking"), moved("done_checking", "done"), closed("done", { archived: 3 }), moved("done", "implementing"), moved("implementing", "done_checking"), moved("done_checking", "done"));
  assert.deepEqual(outcomeOf(events, "done", NOW), { at: "2026-12-01T05:00:00Z", done: [], left: [] });
});

test("取消の欄: 最後に取消へ入ってからの取消の片付けだけ。日時は状態が変わった時刻", () => {
  const events = eventsOf(moved("implementing", "done_checking"), closed("done", { archived: 5 }), moved("done_checking", "cancelled"), closed("cancelled", { dropped: 2, kept_chats: ["調べる"] }));
  assert.deepEqual(outcomeOf(events, "cancelled", NOW), { at: NOW, done: ["2 件の再開を取り消しました"], left: ["作業中なので、そのまま残しました: 調べる"] });
});

test("取消から完了へ戻したときは、完了にした記録の日時。始まりの記録がなければ（控えから取り込んだタスク）、日時だけ", () => {
  const back = eventsOf(moved("implementing", "done_checking"), moved("done_checking", "done"), moved("done", "cancelled"), moved("cancelled", "done"));
  assert.equal(outcomeOf(back, "done", NOW).at, "2026-12-01T01:00:00Z");
  assert.deepEqual(outcomeOf(eventsOf({ kind: "imported", from_backup: true }, closed("done", { archived: 1 })), "done", NOW), { at: NOW, done: [], left: [] });
});
