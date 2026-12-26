import assert from "node:assert/strict";
import { test } from "vitest";
import type { WorktreeRemovalInfo } from "@shared/git/types";
import { makeWorktreePrNotice } from "@shared/git/testing";
import { makeChat } from "@shared/chat/testing";
import { applyHostEvent, emptyHostState, prNoticeOf } from "./hostState";
import { cleanupBodyOf, nextOpenedNotice, openedNoticeOf, parseSeen, prNoticeSeenKey, riskConfirmText, SEEN_MAX, shouldAutoOpen, withSeen, type PrCleanupChoice } from "./prCleanup";

const info = (patch: Partial<WorktreeRemovalInfo> = {}): WorktreeRemovalInfo => ({ branch: "x", changes: 0, unpushed: 0, only_here: 0, detached_commits: 0, changes_unknown: false, commits_unknown: false, pushed: true, has_remote: true, moving_from: null, db_connections: [], terminals: [], ...patch });
const choice: PrCleanupChoice = { worktreeAction: "both", chatAction: "archive", downVolumes: true, dropConnections: false, closeTerminals: false };

test("PR の知らせ: プロジェクトごとに丸ごと入れ替え、ワークツリーのチャットの知らせを引く（本体のチャットにはない）", () => {
  const a = makeWorktreePrNotice(1, { worktree: "/w/a" });
  let s = applyHostEvent(emptyHostState, { type: "worktree_prs", project_id: 1, notices: [a] });
  s = applyHostEvent(s, { type: "worktree_prs", project_id: 2, notices: [makeWorktreePrNotice(5, { project_id: 2 })] });
  assert.equal(prNoticeOf(s.prNotices, makeChat(1, { worktree_path: "/w/a" })), a);
  assert.equal(prNoticeOf(s.prNotices, makeChat(1, { worktree_path: null })), null);
  s = applyHostEvent(s, { type: "worktree_prs", project_id: 1, notices: [] });
  assert.deepEqual(s.prNotices.map((n) => n.project_id), [2]);
});

test("ひとりでに開くのは、この端末でまだ開いていない・片付け中でない知らせだけ（パソコンで閉じていても開く）", () => {
  const n = makeWorktreePrNotice(3, { dismissed: true });
  assert.equal(shouldAutoOpen(n, []), true);
  assert.equal(shouldAutoOpen(n, [prNoticeSeenKey(n)]), false);
  assert.equal(shouldAutoOpen({ ...n, cleaning: true }, []), false);
  assert.equal(shouldAutoOpen(null, []), false);
  assert.equal(shouldAutoOpen(n, [], true), false, "ほかのシートを出している間は待つ");
});

test("開いておく知らせ: 覚えを読み終えてから 1 回だけひとりでに開き、片付いた・片付け中になったら閉じる", () => {
  const n = makeWorktreePrNotice(3);
  const at = { notices: [n], auto: n, seen: [], covered: false };
  assert.equal(nextOpenedNotice(null, { ...at, seen: null }), null, "覚えを読むまで待つ");
  assert.equal(nextOpenedNotice(null, { ...at, covered: true }), null, "ほかのシートを出している間は待つ");
  assert.equal(nextOpenedNotice(null, at), n);
  assert.equal(nextOpenedNotice(null, { ...at, seen: [prNoticeSeenKey(n)] }), null, "「あとで」で閉じたら開き直さない");
  assert.equal(nextOpenedNotice(null, { ...at, notices: [] }), null, "今の一覧にない知らせは開かない");
  // 開いている間は、覚えに入っても・ほかのシートが出ても、そのまま（同じ物を返す）
  const updated = { ...n, dismissed: true };
  assert.equal(nextOpenedNotice(n, { ...at, notices: [updated], auto: updated, seen: [prNoticeSeenKey(n)], covered: true }), n);
  assert.equal(openedNoticeOf([updated], n), updated, "描くのは本体の今のもの");
  assert.equal(nextOpenedNotice(n, { ...at, notices: [] }), null);
  assert.equal(nextOpenedNotice(n, { ...at, notices: [{ ...n, cleaning: true }] }), null);
});

test("この端末の開いた覚え: 重ねて足さず、上限を超えたら古いものから捨てる。読めない値は空", () => {
  const one = withSeen([], "1:2");
  assert.equal(withSeen(one, "1:2"), one);
  const many = Array.from({ length: SEEN_MAX + 3 }, (_, i) => `1:${i}`).reduce<readonly string[]>((s, k) => withSeen(s, k), []);
  assert.equal(many.length, SEEN_MAX);
  assert.equal(many[0], "1:3");
  assert.deepEqual(parseSeen(JSON.stringify(["1:2", 3])), ["1:2"]);
  assert.deepEqual(parseSeen("{"), []);
  assert.deepEqual(parseSeen(null), []);
});

test("頼む本文: 出したチェックだけ効かせ、出さなかったターミナルは閉じる。変更があれば知らせたうえで force", () => {
  assert.deepEqual(cleanupBodyOf(choice, info({ changes: 2 }), { volumes: true, connections: true, terminals: true }), {
    worktree_action: "both",
    chat_action: "archive",
    force: true,
    down_volumes: true,
    drop_db_connections: false,
    close_terminals: false,
  });
  const none = cleanupBodyOf(choice, null, { volumes: false, connections: false, terminals: false });
  assert.deepEqual([none.force, none.down_volumes, none.close_terminals], [false, false, true]);
});

test("片付ける前のもう 1 回の確かめ: 失うものがあるときだけ、中身と「戻せるのは Mac だけ」", () => {
  assert.equal(riskConfirmText(info(), "both"), null);
  assert.equal(riskConfirmText(info({ changes: 1 }), "keep"), null);
  assert.equal(riskConfirmText(info({ changes: 1, unpushed: 2 }), "worktree"), "・コミットしていない変更 1 ファイル\n・GitHub にプッシュしていないコミット 2 件\n\n消したワークツリーをゴミ箱から戻せるのは Mac だけです。");
});
