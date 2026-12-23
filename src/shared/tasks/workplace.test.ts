import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import type { GitWorktree } from "@shared/foundation/workplace";
import {
  aiImplWorkplaceOf,
  implElsewhereOf,
  IMPL_WORK_STATES,
  implWorkplacePatch,
  inferLegacyImplWorkplace,
  matchesImplWorkplace,
  resolveImplWorkplace,
  resolveRecordedImplWorkplace,
  workplaceOfChat,
} from "./workplace";

const wt = (path: string, patch: Partial<GitWorktree> = {}): GitWorktree => ({
  path,
  root: path,
  branch: "task/0001-a",
  head: "abc",
  main: false,
  locked: false,
  prunable: false,
  folder_missing: false,
  ...patch,
});

test("resolveRecordedImplWorkplace: main はそのまま、worktree は一覧で有効性を検証し prunable/folder_missing/不在 を弾く", () => {
  assert.deepEqual(resolveRecordedImplWorkplace({ kind: "main", worktree_path: null }, []), { kind: "main", recorded: true });
  assert.deepEqual(resolveRecordedImplWorkplace({ kind: "worktree", worktree_path: "/repo-wt" }, [wt("/repo-wt")]), {
    kind: "worktree",
    worktree_path: "/repo-wt",
    branch: "task/0001-a",
    recorded: true,
  });
  assert.deepEqual(resolveRecordedImplWorkplace({ kind: "worktree", worktree_path: "/repo-wt" }, [wt("/repo-wt", { prunable: true })]), {
    kind: "unavailable",
    reason: "missing_worktree",
    worktree_path: "/repo-wt",
    recorded: true,
  });
  assert.deepEqual(resolveRecordedImplWorkplace({ kind: "worktree", worktree_path: "/repo-wt" }, [wt("/repo-wt", { folder_missing: true })]), {
    kind: "unavailable",
    reason: "missing_worktree",
    worktree_path: "/repo-wt",
    recorded: true,
  });
  assert.deepEqual(resolveRecordedImplWorkplace({ kind: "worktree", worktree_path: "/repo-wt" }, []), {
    kind: "unavailable",
    reason: "missing_worktree",
    worktree_path: "/repo-wt",
    recorded: true,
  });
});

test("inferLegacyImplWorkplace: worktree_path あり・本体・片付け印（finished_worktree_branch / workplace_moved）・直結 0 件を順に判定する", () => {
  // アーカイブ済みの直結チャットも判定対象に含まれ、active_at が最新の worktree_path が採用される
  const olderWt = makeChat(1, { worktree_path: "/wt-old", active_at: "2026-12-01T00:00:00Z", archived_at: "2026-12-01T01:00:00Z" });
  const newerWt = makeChat(2, { worktree_path: "/wt-new", active_at: "2026-12-02T00:00:00Z", archived_at: "2026-12-02T01:00:00Z" });
  assert.deepEqual(
    inferLegacyImplWorkplace({
      directChats: [olderWt, newerWt],
      worktrees: [wt("/wt-old"), wt("/wt-new", { branch: "task/new" })],
      latestMoveReasonOf: () => null,
    }),
    { kind: "worktree", worktree_path: "/wt-new", branch: "task/new", recorded: false },
  );

  // 最新 worktree_path が prunable / 消失なら片付け済みや本体へ落ちず利用不可になる
  assert.deepEqual(
    inferLegacyImplWorkplace({
      directChats: [makeChat(3, { worktree_path: null, active_at: "2026-12-03T00:00:00Z" }), newerWt],
      worktrees: [wt("/wt-new", { prunable: true })],
      latestMoveReasonOf: () => null,
    }),
    { kind: "unavailable", reason: "missing_worktree", worktree_path: "/wt-new", recorded: false },
  );

  // worktree_path なしのみ: 最新直結に finished_worktree_branch があれば片付け済み
  assert.deepEqual(
    inferLegacyImplWorkplace({
      directChats: [
        makeChat(4, { worktree_path: null, active_at: "2026-12-01T00:00:00Z" }),
        makeChat(5, { worktree_path: null, active_at: "2026-12-02T00:00:00Z", finished_worktree_branch: "task/done" }),
      ],
      worktrees: [],
      latestMoveReasonOf: () => null,
    }),
    { kind: "unavailable", reason: "finished", worktree_path: null, recorded: false },
  );

  // finished_worktree_branch が消えていても直近の workplace_moved が worktree_finished なら片付け済み
  assert.deepEqual(
    inferLegacyImplWorkplace({
      directChats: [makeChat(6, { worktree_path: null, active_at: "2026-12-02T00:00:00Z", finished_worktree_branch: null })],
      worktrees: [],
      latestMoveReasonOf: (id) => (id === 6 ? "worktree_finished" : null),
    }),
    { kind: "unavailable", reason: "finished", worktree_path: null, recorded: false },
  );

  // 直近の直結チャットに片付け印がなければ本体（古い別チャットに印があっても最新基準）
  assert.deepEqual(
    inferLegacyImplWorkplace({
      directChats: [
        makeChat(7, { worktree_path: null, active_at: "2026-12-01T00:00:00Z", finished_worktree_branch: "task/old" }),
        makeChat(8, { worktree_path: null, active_at: "2026-12-03T00:00:00Z" }),
      ],
      worktrees: [],
      latestMoveReasonOf: (id) => (id === 8 ? "user" : "worktree_finished"),
    }),
    { kind: "main", recorded: false },
  );

  // 直結チャット 0 件は判定不能
  assert.deepEqual(
    inferLegacyImplWorkplace({ directChats: [], worktrees: [], latestMoveReasonOf: () => null }),
    { kind: "unavailable", reason: "unknown", worktree_path: null, recorded: false },
  );
});

test("resolveImplWorkplace・matchesImplWorkplace・ヘルパー: 記録ありは補完せず優先し、場所一致を正しく判定する", () => {
  const res = resolveImplWorkplace({
    recorded: { impl_workplace_kind: "main", impl_worktree_path: null },
    directChats: [makeChat(1, { worktree_path: "/wt-other" })],
    worktrees: [wt("/wt-other")],
    latestMoveReasonOf: () => null,
  });
  assert.deepEqual(res, { kind: "main", recorded: true });
  assert.equal(matchesImplWorkplace(makeChat(1, { worktree_path: null }), res), true);
  assert.equal(matchesImplWorkplace(makeChat(1, { worktree_path: "/wt-other" }), res), false);
  assert.equal(matchesImplWorkplace(makeChat(1, { worktree_path: null }), { kind: "unavailable", reason: "unknown", worktree_path: null, recorded: false }), false);

  assert.deepEqual(workplaceOfChat(makeChat(1, { worktree_path: "/wt-1" })), { kind: "worktree", worktree_path: "/wt-1" });
  assert.deepEqual(implWorkplacePatch({ kind: "main", worktree_path: "/ignored" }), { impl_workplace_kind: "main", impl_worktree_path: null });
});

test("aiImplWorkplaceOf: ステップ作成を通って作業中へ入れば上書きし、直接入ったときは記録があれば残す（ない・確かめられないなら記録する）", () => {
  const mainChat = { kind: "main", worktree_path: null } as const;
  const wtChat = { kind: "worktree", worktree_path: "/wt-new" } as const;
  const kept = { kind: "worktree", worktree_path: "/wt-impl", branch: "task/0001-a", recorded: true } as const;
  const gone = { kind: "unavailable", reason: "missing_worktree", worktree_path: "/wt-gone", recorded: true } as const;

  // ステップ作成を通って入った（実装ステップ作成 → 実装中・実装後レビュー修正ステップ作成 → 実装後レビュー修正中）は、記録があっても上書きする
  assert.deepEqual(aiImplWorkplaceOf({ from: "impl_step_writing", to: "implementing" }, wtChat, kept), wtChat);
  assert.deepEqual(aiImplWorkplaceOf({ from: "impl_review_fix_step_writing", to: "impl_review_fixing" }, mainChat, kept), mainChat);

  // ほかの状態から直接入った（「実装中に戻して」など。実装・直しの 4 つ）は、確かめられる記録があれば書き換えない
  for (const to of IMPL_WORK_STATES) {
    const from = to === "implementing" ? "impl_review_checking" : "impl_review_waiting";
    assert.equal(aiImplWorkplaceOf({ from, to }, mainChat, kept), null, to);
    assert.equal(aiImplWorkplaceOf({ from, to }, mainChat, { kind: "main", recorded: true }), null, to);
    // 記録がない・確かめられない（記録したワークツリーを消した）ときは、ないのと同じに扱い記録する
    assert.deepEqual(aiImplWorkplaceOf({ from, to }, wtChat, null), wtChat, to);
    assert.deepEqual(aiImplWorkplaceOf({ from, to }, mainChat, gone), mainChat, to);
  }
  // 直しのステップ作成から実装中へ・実装ステップ作成から修正中へは、ステップ作成を通ったことにしない
  assert.equal(aiImplWorkplaceOf({ from: "impl_review_fix_step_writing", to: "implementing" }, wtChat, kept), null);
  assert.equal(aiImplWorkplaceOf({ from: "impl_step_writing", to: "impl_review_fixing" }, wtChat, kept), null);

  // 実装・直しの状態でない・同じ状態・ほかのプロジェクトのチャット（null）は記録しない
  assert.equal(aiImplWorkplaceOf({ from: "implementing", to: "impl_review_waiting" }, wtChat, null), null);
  assert.equal(aiImplWorkplaceOf({ from: "impl_review_checking", to: "impl_reviewing" }, wtChat, gone), null);
  assert.equal(aiImplWorkplaceOf({ from: "implementing", to: "implementing" }, wtChat, null), null);
  assert.equal(aiImplWorkplaceOf({ from: "impl_step_writing", to: "implementing" }, null, null), null);
});

test("implElsewhereOf: 実装を始める・続ける状態へ入るとき、記録したワークツリーがチャットの場所と違うときだけ、そのフォルダを返す", () => {
  const mainChat = { kind: "main", worktree_path: null } as const;
  const wtChat = { kind: "worktree", worktree_path: "/wt-impl" } as const;
  const impl = { kind: "worktree", worktree_path: "/wt-impl", branch: null, recorded: true } as const;
  const start = { from: "impl_waiting", to: "impl_step_writing" } as const;
  const direct = { from: "impl_review_waiting", to: "implementing" } as const;

  for (const move of [start, direct]) {
    assert.equal(implElsewhereOf(move, mainChat, impl), "/wt-impl", move.to);
    assert.equal(implElsewhereOf(move, { kind: "worktree", worktree_path: "/wt-other" }, impl), "/wt-impl", move.to);
    // もうそこにいる・記録が本体・見つからない・記録なし・推した場所・ほかのプロジェクトのチャット（null）
    assert.equal(implElsewhereOf(move, wtChat, impl), null, move.to);
    assert.equal(implElsewhereOf(move, wtChat, { kind: "main", recorded: true }), null, move.to);
    assert.equal(implElsewhereOf(move, mainChat, { kind: "unavailable", reason: "missing_worktree", worktree_path: "/wt-impl", recorded: true }), null, move.to);
    assert.equal(implElsewhereOf(move, mainChat, null), null, move.to);
    assert.equal(implElsewhereOf(move, mainChat, { ...impl, recorded: false }), null, move.to);
    assert.equal(implElsewhereOf(move, null, impl), null, move.to);
  }
  // ステップを書いてから進んだ・直しの状態・実装でない状態・同じ状態
  assert.equal(implElsewhereOf({ from: "impl_step_writing", to: "implementing" }, mainChat, impl), null);
  assert.equal(implElsewhereOf({ from: "impl_review_checking", to: "impl_review_fix_step_writing" }, mainChat, impl), null);
  assert.equal(implElsewhereOf({ from: "impl_review_checking", to: "impl_review_fixing" }, mainChat, impl), null);
  assert.equal(implElsewhereOf({ from: "implementing", to: "impl_review_waiting" }, mainChat, impl), null);
  assert.equal(implElsewhereOf({ from: "implementing", to: "implementing" }, mainChat, impl), null);
});
