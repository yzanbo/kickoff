import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import type { WorkplaceMoveCheck } from "@shared/workplaceMove/types";
import type { BusyPlaces } from "@/features/chat/ui";
import { placeNoticeOf, type MoveCheckRead, type PlaceNoticeInput } from "./placeNoticeModel";

const quiet: BusyPlaces = { action: "ask", namesAt: () => [] };
/** どこでも「となり」が作業中 */
const crowded = (action: BusyPlaces["action"]): BusyPlaces => ({ action, namesAt: () => ["「となり」"] });
const read = (patch: Partial<WorkplaceMoveCheck> = {}): MoveCheckRead => ({
  data: { changes: [], submodules: [], terminals: [], reserved: [], blocked: null, missing: false, ...patch },
  loading: false,
  error: undefined,
});
const notice = (patch: Partial<PlaceNoticeInput>) => placeNoticeOf({ place: "new_worktree", path: undefined, chat: makeChat(1), busy: quiet, check: read(), ...patch });

test("始める場所で作業中のほかのチャット: 名前を出し、設定が「このまま送る」・これから作るワークツリーなら出さない", () => {
  const at = (patch: Partial<PlaceNoticeInput>) => notice({ place: "current", path: null, chat: null, ...patch }).notes;
  assert.match(at({ busy: crowded("ask") })[0] ?? "", /「となり」も作業中です/);
  assert.equal(at({ busy: crowded("worktree") }).length, 1);
  assert.deepEqual(at({ busy: crowded("here") }), []);
  assert.deepEqual(at({ place: "new_worktree", path: undefined, busy: crowded("ask") }), []);
});

test("移す前の確かめ: 読み終わるまで始めさせず、読めなければ文を出して始めさせる。移せない・片付けを予約した場所なら理由を出す", () => {
  const empty = { data: undefined, error: undefined };
  assert.equal(notice({ check: { ...empty, loading: true } }).waiting, true);
  const failed = notice({ check: { ...empty, loading: false, error: new Error("読めません") } });
  assert.equal(failed.waiting, false);
  assert.match(failed.notes[0] ?? "", /読めません/);
  assert.equal(notice({ check: read({ blocked: "共通のチャットです" }) }).blocked, "共通のチャットです");
  const existing = { place: "task_worktree", path: "/wt/run" } as const;
  assert.match(notice({ ...existing, check: read({ reserved: ["/wt/run"] }) }).blocked ?? "", /片付けを予約/);
  assert.equal(notice({ ...existing, check: read({ reserved: ["/wt/other"] }) }).blocked, null);
  // いまのままなら、確かめは要らない
  assert.equal(notice({ place: "current", path: null, check: { ...empty, loading: true } }).waiting, false);
});

test("変更を持っていくか: 新しいワークツリーで、変更があるか作業中のときだけ聞く。元のフォルダがなければ押せない。いまあるワークツリーなら残る数を出す", () => {
  assert.equal(notice({}).carry, null);
  const now = notice({ check: read({ changes: ["a.ts", "b.ts"] }) }).carry;
  assert.deepEqual([now?.label, now?.disabled], ["コミットしていない変更も持っていく", false]);
  assert.match(now?.notes.join() ?? "", /いま 2 ファイル: a\.ts、b\.ts/);

  const later = notice({ chat: makeChat(1, { status: "running" }), busy: crowded("here") }).carry;
  assert.equal(later?.label, "移るときにある、コミットしていない変更も持っていく");
  assert.match(later?.notes.join() ?? "", /移るときにある変更をすべて.*「となり」も作業中/);

  const missing = notice({ check: read({ missing: true }) });
  assert.equal(missing.carry?.disabled, true);
  assert.match(missing.notes.join(), /フォルダが見つからない/);

  const existing = notice({ place: "task_worktree", path: "/wt/run", check: read({ changes: ["a.ts"] }) });
  assert.equal(existing.carry, null);
  assert.match(existing.notes.join(), /1 ファイル残ります/);
});

test("元の場所に残るものと会話の引き継ぎは、あるものだけ出す", () => {
  assert.deepEqual(notice({}).notes, []);
  const all = notice({ chat: makeChat(1, { provider: "gemini" }), check: read({ terminals: [{ title: "dev", command: "npm run dev" }], submodules: ["vendor/x"] }) });
  assert.match(all.notes.join("\n"), /ターミナル 1（npm run dev など）[\s\S]*vendor\/x[\s\S]*記録を引き継ぎます/);
});
