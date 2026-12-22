import assert from "node:assert/strict";
import { test } from "vitest";
import type { ClosingPick } from "@shared/tasks/closing";
import type { WorktreeLoss } from "@shared/worktrees/loss";
import { closingBackOf, closingMarkOnMove, NO_CLOSING_MARK, reshowReasonOf } from "./closingModel";

const NOW = "2026-12-01T00:00:00.000Z";

test("印: AI が完了・取消へ入ったらその時刻とチャットで出し、ほかの移し（人が完了・取消にしたときも）では消す", () => {
  assert.deepEqual(closingMarkOnMove("done", { actor: "ai", chatId: 7, now: NOW }), { cleanup_notice_at: NOW, cleanup_notice_chat_id: 7 });
  assert.deepEqual(closingMarkOnMove("cancelled", { actor: "ai", chatId: 7, now: NOW }), { cleanup_notice_at: NOW, cleanup_notice_chat_id: 7 });
  // チャットの分からない AI の移しでも出す（戻す先のロックは見ずに、いつでも戻せる）
  assert.deepEqual(closingMarkOnMove("done", { actor: "ai", now: NOW }), { cleanup_notice_at: NOW, cleanup_notice_chat_id: null });
  for (const [to, actor] of [
    ["done", "user"],
    ["cancelled", "user"],
    ["implementing", "ai"],
    ["impl_review_waiting", "user"],
  ] as const) {
    assert.deepEqual(closingMarkOnMove(to, { actor, chatId: 7, now: NOW }), NO_CLOSING_MARK, `${to} ${actor}`);
  }
});

test("戻す先: 印のある完了・取消で、最後の行がいまの状態へ移した行ならその from。印がない・ほかの状態なら履歴を読まずに null、履歴が食い違っても null", () => {
  const shown = { state: "done", cleanup_notice_at: NOW } as const;
  assert.equal(closingBackOf(shown, () => ({ from: "implementing", to: "done" })), "implementing");
  assert.equal(closingBackOf({ state: "cancelled", cleanup_notice_at: NOW }, () => ({ from: "spec_writing", to: "cancelled" })), "spec_writing");
  assert.equal(closingBackOf(shown, () => ({ from: "done", to: "implementing" })), null);
  assert.equal(closingBackOf(shown, () => undefined), null);

  let reads = 0;
  const last = () => {
    reads += 1;
    return { from: "implementing", to: "done" } as const;
  };
  assert.equal(closingBackOf({ state: "done", cleanup_notice_at: null }, last), null);
  assert.equal(closingBackOf({ state: "implementing", cleanup_notice_at: NOW }, last), null);
  assert.equal(reads, 0);
});

const n = (count: number) => ({ ok: true as const, count });
const loss = (patch: Partial<WorktreeLoss> = {}): WorktreeLoss => ({ tip: "a", detached: false, changes: n(0), unpushed: n(0), only_here: n(0), has_remote: true, pushed: true, ...patch });
const pick = (patch: Partial<ClosingPick> = {}): ClosingPick => ({ kind: "worktree", path: "/w/feat", branch: "feat", delete_branch: false, seen: loss(), down_volumes: false, drop_db_connections: false, close_terminals: false, ...patch });

test("出し直す理由: もうない・ブランチが変わった・ロックされた・数えられない・失うものが増えた。変わっていなければ消してよい", () => {
  const now = (patch: Partial<{ branch: string | null; locked: boolean }>, l = loss()) => ({ worktree: { path: "/w/feat", branch: "feat", locked: false, ...patch }, loss: l });
  assert.equal(reshowReasonOf(pick(), now({})), null);
  assert.match(reshowReasonOf(pick(), null) ?? "", /もうありません/);
  assert.match(reshowReasonOf(pick(), now({ branch: "other" })) ?? "", /ブランチが変わりました/);
  assert.match(reshowReasonOf(pick(), now({ locked: true })) ?? "", /ロック/);
  assert.match(reshowReasonOf(pick(), now({}, loss({ changes: { ok: false, reason: "だめ" } }))) ?? "", /調べられませんでした: だめ/);
  assert.match(reshowReasonOf(pick(), now({}, loss({ changes: n(1) }))) ?? "", /増えました/);
});
