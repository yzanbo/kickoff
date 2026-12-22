import assert from "node:assert/strict";
import { test } from "vitest";
import type { WorktreeRemovalInfo } from "@shared/git/types";
import type { Counted, WorktreeLoss } from "./loss";
import { closeTerminalsCheck, lossNotes, removalNotes } from "./removal";

const info = (patch: Partial<WorktreeRemovalInfo> = {}): WorktreeRemovalInfo => ({ branch: "x", changes: 0, unpushed: 0, only_here: 0, pushed: true, has_remote: true, db_connections: [], terminals: [], ...patch });

test("消すときの注意: 変更・プッシュしていないコミット・このブランチにしかないコミットの 3 つ（失うものがなければ空）", () => {
  assert.deepEqual(removalNotes(info({ changes: 2, unpushed: 1, only_here: 3 }), { deleteBranch: true }), [
    "コミットしていない変更が 2 ファイルあります。ワークツリーと一緒にゴミ箱へ移ります（3 日は戻せます）。",
    "GitHub にプッシュしていないコミットが 1 件あります。",
    "このブランチにしかないコミットが 3 件あります。ブランチも消すと、これらのコミットもゴミ箱へ移ります（3 日は戻せます）。",
  ]);
  assert.deepEqual(removalNotes(info(), { deleteBranch: "ask" }), []);
});

test("消すときの注意: ブランチを残すならこのブランチにしかないコミットは出さず、リモートがなければプッシュの注意は出さない", () => {
  assert.deepEqual(removalNotes(info({ only_here: 3 }), { deleteBranch: false }), []);
  assert.deepEqual(removalNotes(info({ unpushed: 1, pushed: false, has_remote: false }), { deleteBranch: "ask" }), []);
});

test("消すときの注意: ブランチも消すかをこれから選ぶ確認だけ、まだプッシュしていないブランチを知らせる", () => {
  const unpublished = info({ pushed: false });
  assert.deepEqual(removalNotes(unpublished, { deleteBranch: "ask" }), ["このブランチは、まだ GitHub にプッシュしていません。"]);
  assert.deepEqual(removalNotes(unpublished, { deleteBranch: true }), []);
  assert.deepEqual(removalNotes(info({ pushed: false, branch: null }), { deleteBranch: "ask" }), []);
});

test("調べたものから作る注意: 数えられなければそう知らせ、ブランチから外れていれば、どのブランチにもないコミットと戻せる期限を知らせる", () => {
  const n = (count: number): Counted => ({ ok: true, count });
  const failed: Counted = { ok: false, reason: "git が失敗しました" };
  const loss = (patch: Partial<WorktreeLoss>): WorktreeLoss => ({ tip: "a", detached: false, changes: n(0), unpushed: n(0), only_here: n(0), has_remote: true, pushed: true, ...patch });
  assert.deepEqual(lossNotes(loss({}), { deleteBranch: true }), []);
  assert.deepEqual(lossNotes(loss({ only_here: n(2) }), { deleteBranch: false }), []);
  assert.deepEqual(lossNotes(loss({ only_here: n(2) }), { deleteBranch: true }), removalNotes(info({ only_here: 2 }), { deleteBranch: true }));
  assert.deepEqual(lossNotes(loss({ only_here: failed }), { deleteBranch: true }), ["失うものがあるか調べられませんでした: git が失敗しました"]);
  assert.deepEqual(lossNotes(loss({ only_here: failed }), { deleteBranch: false }), []);
  assert.deepEqual(lossNotes(loss({ detached: true, only_here: n(2) }), { deleteBranch: false }), ["どのブランチにもないコミットが 2 件あります。ゴミ箱に控えを入れますが、3 日を過ぎると戻せません。"]);
});

test("消す確認のターミナルのチェック: 数とコマンドの例（コマンドのないシェルは名前。2 つより多ければ「など」）。なければ出さない", () => {
  assert.equal(closeTerminalsCheck([]), null);
  assert.equal(closeTerminalsCheck([{ title: "dev", command: "npm run dev" }])?.label, "開いているターミナル 1 個も閉じる（npm run dev）");
  const many = closeTerminalsCheck([
    { title: "dev", command: "npm run dev" },
    { title: "ターミナル", command: null },
    { title: "ターミナル", command: null },
    { title: "db", command: "docker compose up" },
  ]);
  assert.equal(many?.label, "開いているターミナル 4 個も閉じる（npm run dev・ターミナル など）");
  assert.equal(many?.initial, true);
});
