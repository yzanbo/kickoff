import assert from "node:assert/strict";
import { test } from "vitest";
import { makeWorktreePrNotice } from "@shared/git/testing";
import { prCleanupNotice } from "./prCleanup";

const notice = makeWorktreePrNotice(12, { project_id: 3, branch: "feat/x" });

test("片付けの結果の知らせ: 済んだら「片付けました」。残ったチャットがあればそれを、なければプロジェクトのチャットの一覧を開く", () => {
  const done = prCleanupNotice({ notice, projectName: "kickoff", chatTitle: "調査", openChatId: null, failures: [] });
  assert.deepEqual(done.push, { title: "PR #12「調査」の片付け", body: "片付けました" });
  assert.equal(done.title, "✓ PR #12「調査」の片付け");
  assert.equal(done.body, "kickoff ・ 片付けました");
  assert.deepEqual(done.target, { kind: "project", project_id: 3 });
  assert.deepEqual(prCleanupNotice({ notice, projectName: "k", chatTitle: "調査", openChatId: 5, failures: [] }).target, { kind: "chat", project_id: 3, chat_id: 5 });
});

test("片付けの結果の知らせ: 失敗は理由を 1 行に短くまとめる。チャットがなければブランチの名前を出す", () => {
  const failed = prCleanupNotice({ notice, projectName: "k", chatTitle: null, openChatId: null, failures: ["本体を最新にする: no\ntracking", "x".repeat(200)] });
  assert.equal(failed.push.title, "PR #12「feat/x」の片付け");
  assert.match(failed.push.body, /^できませんでした: 本体を最新にする: no tracking \/ x+$/);
  assert.ok(failed.push.body.length <= "できませんでした: ".length + 120);
  assert.equal(failed.title, "✕ PR #12「feat/x」の片付け");
});
