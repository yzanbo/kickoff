import assert from "node:assert/strict";
import { test } from "vitest";
import type { WorktreeRemovalInfo } from "@shared/git/types";
import { makeWorktreePrNotice } from "@shared/git/testing";
import { defaultWorktreeAction, effectivePrChatAction, isPrNoticeChat, prNoticeBlocked, prNoticeBranchHeld, prNoticeKey, prNoticeDoesNothing, prNoticeMarkLabel, prNoticeRisks, prNoticeTitle, prNoticeWarnings, rootChatIds } from "./prNotice";

const notice = (state: "MERGED" | "CLOSED") => makeWorktreePrNotice(12, { pr: { number: 12, title: "t", url: "u", state } });
const info = (patch: Partial<WorktreeRemovalInfo> = {}): WorktreeRemovalInfo => ({ branch: "x", changes: 0, unpushed: 0, only_here: 0, detached_commits: 0, changes_unknown: false, commits_unknown: false, pushed: true, has_remote: true, moving_from: null, db_connections: [], terminals: [], ...patch });

test("PR の知らせ: 見出し・印・ワークツリーの扱いの初めの値（マージ = ブランチも消す / 閉じた = ワークツリーだけ）", () => {
  assert.equal(prNoticeTitle(notice("MERGED")), "PR #12 がマージされました");
  assert.equal(prNoticeTitle(notice("CLOSED")), "PR #12 がマージされずに閉じられました");
  assert.equal(prNoticeMarkLabel(notice("CLOSED")), "閉じた");
  assert.equal(prNoticeMarkLabel({ ...notice("CLOSED"), cleaning: true }), "片付け中");
  assert.equal(defaultWorktreeAction(notice("MERGED")), "both");
  assert.equal(defaultWorktreeAction(notice("CLOSED")), "worktree");
});

test("PR の知らせ: キーはプロジェクト・ワークツリー・PR の番号で分ける", () => {
  const n = makeWorktreePrNotice(12);
  assert.equal(prNoticeKey(n), prNoticeKey(makeWorktreePrNotice(12, { cleaning: true, dismissed: true })));
  assert.notEqual(prNoticeKey(n), prNoticeKey({ ...n, worktree: `${n.worktree}-2` }));
  assert.notEqual(prNoticeKey(n), prNoticeKey(makeWorktreePrNotice(13)));
});

test("PR の知らせ: 片付けの対象は、そのプロジェクトのそのワークツリーの、アーカイブしていないチャット", () => {
  const n = makeWorktreePrNotice(12);
  const chat = { project_id: n.project_id, worktree_path: n.worktree, archived_at: null };
  assert.equal(isPrNoticeChat(chat, n), true);
  assert.equal(isPrNoticeChat({ ...chat, archived_at: "2026-01-01T00:00:00Z" }, n), false);
  assert.equal(isPrNoticeChat({ ...chat, worktree_path: null }, n), false);
  assert.equal(isPrNoticeChat({ ...chat, project_id: n.project_id + 1 }, n), false);
});

test("PR の知らせ: アーカイブ・削除するのは、親が一緒に入っていないチャットだけ", () => {
  assert.deepEqual(
    rootChatIds([
      { id: 1, parent_chat_id: null },
      { id: 2, parent_chat_id: 1 },
      { id: 3, parent_chat_id: 99 },
    ]),
    [1, 3],
  );
});

test("PR の知らせ: 注意は消すものに合わせて出す（残すならワークツリーの中身の注意は出さない）", () => {
  const all = info({ changes: 2, unpushed: 1, only_here: 3 });
  assert.deepEqual(prNoticeWarnings(all, 0, 0, "both", "archive"), [
    "コミットしていない変更が 2 ファイルあります。ワークツリーと一緒にゴミ箱へ移ります（3 日は戻せます）。",
    "GitHub にプッシュしていないコミットが 1 件あります。",
    "このブランチにしかないコミットが 3 件あります。ブランチも消すと、これらのコミットもゴミ箱へ移ります（3 日は戻せます）。",
  ]);
  assert.equal(prNoticeWarnings(all, 0, 0, "worktree", "archive").length, 2);
  assert.deepEqual(prNoticeWarnings(all, 0, 2, "keep", "keep"), []);
  assert.deepEqual(prNoticeWarnings(info(), 1, 0, "keep", "archive"), ["作業中のチャットが 1 件あります。終わってから片付けてください。"]);
  assert.deepEqual(prNoticeWarnings(undefined, 0, 0, "keep", "delete"), ["削除したチャットは Kickoff のゴミ箱に 3 日入り、その間は Mac から戻せます。"]);
  // 固定したチャットは、片付けると固定も外れるので先に伝える（チャットを残すなら出さない）
  assert.deepEqual(prNoticeWarnings(info(), 0, 2, "worktree", "archive"), ["固定したチャット 2 件も含みます（固定は外れます）。"]);
});

test("PR の知らせ: チャットがなければチャットの扱いはそのまま。作業中のチャットがあれば、何かを片付ける選び方はできない", () => {
  assert.equal(effectivePrChatAction(0, "delete"), "keep");
  assert.equal(effectivePrChatAction(2, "delete"), "delete");
  assert.equal(prNoticeDoesNothing("keep", "keep"), true);
  assert.equal(prNoticeBlocked(1, "keep", "keep"), false);
  assert.equal(prNoticeBlocked(1, "worktree", "keep"), true);
  assert.equal(prNoticeBlocked(1, "keep", "archive"), true);
  assert.equal(prNoticeBlocked(0, "both", "delete"), false);
  const held = info({ moving_from: "続き" });
  assert.deepEqual([prNoticeBranchHeld(held, "both"), prNoticeBranchHeld(held, "worktree"), prNoticeBranchHeld(info(), "both"), prNoticeBranchHeld(undefined, "both")], [true, false, false, false]);
});

test("PR の知らせ: 失うもの（スマホでもう 1 回確かめるもの）は、消すときのコミットしていない変更とプッシュしていないコミットだけ", () => {
  const all = info({ changes: 2, unpushed: 1, only_here: 3 });
  assert.deepEqual(prNoticeRisks(all, "worktree"), ["コミットしていない変更 2 ファイル", "GitHub にプッシュしていないコミット 1 件"]);
  assert.deepEqual(prNoticeRisks(all, "keep"), []);
  assert.deepEqual(prNoticeRisks(info({ only_here: 3 }), "both"), []);
  assert.deepEqual(prNoticeRisks(info({ changes_unknown: true }), "worktree"), ["失うものがあるか調べられませんでした"]);
  assert.deepEqual(prNoticeRisks(info({ unpushed: 1, has_remote: false }), "both"), []);
  assert.deepEqual(prNoticeRisks(undefined, "both"), []);
});
