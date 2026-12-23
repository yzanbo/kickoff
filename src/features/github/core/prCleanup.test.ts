import assert from "node:assert/strict";
import { test } from "vitest";
import { makeWorktreePrNotice } from "@shared/git/testing";
import { prCleanupNotice } from "./prCleanup";

const notice = makeWorktreePrNotice(12, { project_id: 3, branch: "feat/x" });

test("片付けの結果の知らせ: 済んだら「片付けました」。残ったチャットがあればそれを、なければプロジェクトのチャットの一覧を開く", () => {
  const done = prCleanupNotice({ notice, projectName: "kickoff", chatTitle: "調査", openChatId: null, failures: [], warning: null });
  assert.deepEqual(done.push, { title: "PR #12「調査」の片付け", body: "片付けました" });
  assert.equal(done.title, "✓ PR #12「調査」の片付け");
  assert.equal(done.body, "kickoff ・ 片付けました");
  assert.deepEqual(done.target, { kind: "project", project_id: 3 });
  assert.deepEqual(prCleanupNotice({ notice, projectName: "k", chatTitle: "調査", openChatId: 5, failures: [], warning: null }).target, { kind: "chat", project_id: 3, chat_id: 5 });
});

test("片付けの結果の知らせ: 失敗は理由を 1 行に短くまとめる。チャットがなければブランチの名前を出す", () => {
  const failed = prCleanupNotice({ notice, projectName: "k", chatTitle: null, openChatId: null, failures: ["本体を最新にする: no\ntracking", "x".repeat(200)], warning: null });
  assert.equal(failed.push.title, "PR #12「feat/x」の片付け");
  assert.match(failed.push.body, /^できませんでした: 本体を最新にする: no tracking \/ x+$/);
  assert.ok(failed.push.body.length <= "できませんでした: ".length + 120);
  assert.equal(failed.title, "✕ PR #12「feat/x」の片付け");
});

test("片付けの結果の知らせ: 片付いたが控えを合わせられなかったときは、「片付けました」に戻し方の番号まで添える", () => {
  const sha = "a".repeat(40);
  const done = prCleanupNotice({ notice, projectName: "k", chatTitle: "調査", openChatId: null, failures: [], warning: `ブランチ「feat/x」は消えましたが、\n消えた先は ${sha} です` });
  assert.equal(done.title, "✓ PR #12「調査」の片付け");
  assert.equal(done.push.body, `片付けました。ブランチ「feat/x」は消えましたが、 消えた先は ${sha} です`);
});
