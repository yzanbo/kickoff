import assert from "node:assert/strict";
import { test } from "vitest";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { createNewChatDraft, discardNewChatDraft, draftBodyOf, draftTitleOf, isBlankDraft, newChatComposerDraft, newChatDraft, patchNewChatDraft, readNewChatDrafts, type NewChatDraft } from "./newChatDrafts";
import { storage } from "./storage";

const { local } = installMemoryStorage();

test("下書きの表示名は手動の名前、本文の最初の空でない行、New Chat の順", () => {
  assert.equal(draftTitleOf(undefined), "New Chat");
  assert.equal(draftTitleOf({ text: " \n\t" }), "New Chat");
  assert.equal(draftTitleOf({ text: " \r\n  はじめの行  \r\n次の行" }), "はじめの行");
  assert.equal(draftTitleOf({ text: "一行目\r二行目" }), "一行目");
  assert.equal(draftTitleOf({ title: "付けた名前", text: "本文" }), "付けた名前");
});

test("表示名の下に添える文は、表示名に出した最初の行を除いた続き。名前を付けていれば、書いている文のすべて", () => {
  assert.equal(draftBodyOf({ text: " \r\n  はじめの行  \r\n\r\n次の行\r\nその次 " }), "次の行\nその次");
  assert.equal(draftBodyOf({ text: "1 行だけ" }), "");
  assert.equal(draftBodyOf({ text: " \n" }), "");
  assert.equal(draftBodyOf({ title: "付けた名前", text: " はじめの行\n次の行 " }), "はじめの行\n次の行");
  // 付けた名前が最初の行と同じでも、2 回は出さない
  assert.equal(draftBodyOf({ title: "はじめの行", text: "はじめの行\n次の行" }), "次の行");
});

test("何も入れていない下書き: 作成先（グループ・作業場所）だけなら空。文・添付・名前・固定・つなぐもの・新しいワークツリーのどれかがあれば空ではない", () => {
  const blank = { key: "new:e", projectId: 1, text: " \n" };
  assert.equal(isBlankDraft({ ...blank, group: 2, groupName: "調べもの", worktree: "/wt", attachments: [], seed: { text: "消した文", attachments: [] } }), true);
  const filled: Partial<NewChatDraft>[] = [
    { text: "書きかけ" },
    { attachments: [{ kind: "file", id: "a", name: "a.txt", mime: "text/plain", size: 1 }] },
    { title: "名前" },
    { pinned: true },
    { task: { number: 1, name: "タスク" } },
    { seed: { text: "", attachments: [], github: { kind: "issue", repo: "o/r", number: 1 } } },
    { newWorktree: { branch: "feature/x", base: null } },
  ];
  assert.deepEqual(filled.map((fields) => isBlankDraft({ ...blank, ...fields })), filled.map(() => false));
});

test("下書きの店: 作る・変える・消す。seed の文と添付は初めの中身になり、変わらなければ書かない", () => {
  const seed = { text: "聞くこと", attachments: [{ kind: "file" as const, id: "a", name: "a.txt", mime: "text/plain", size: 1 }] };
  createNewChatDraft("new:s1", { projectId: 1, group: 2 }, seed);
  assert.deepEqual(newChatDraft("new:s1"), { key: "new:s1", projectId: 1, group: 2, text: "聞くこと", seed, attachments: seed.attachments });
  // 同じキーは作り直さない
  createNewChatDraft("new:s1", { projectId: 9 });
  assert.equal(newChatDraft("new:s1")?.projectId, 1);
  const before = readNewChatDrafts();
  patchNewChatDraft("new:s1", { group: 2 });
  assert.equal(readNewChatDrafts(), before);
  patchNewChatDraft("new:s1", { group: undefined, title: "名前" });
  assert.deepEqual(Object.keys(newChatDraft("new:s1") ?? {}).sort(), ["attachments", "key", "projectId", "seed", "text", "title"]);
  discardNewChatDraft("new:s1");
  assert.equal(newChatDraft("new:s1"), undefined);
  // 下書きがなくなったらキーごと消す
  assert.equal(local.getItem(storage.settings.newChatDrafts.key), null);
});

test("新しいチャットの入力欄の下書き: 文と添付を下書きの店に読み書きし、同じキーには同じものを返す", () => {
  createNewChatDraft("new:c1", { projectId: 1 });
  const draft = newChatComposerDraft("new:c1");
  assert.equal(newChatComposerDraft("new:c1"), draft);
  draft.write({ text: "書きかけ" });
  assert.equal(newChatDraft("new:c1")?.text, "書きかけ");
  assert.deepEqual(draft.read(), { text: "書きかけ", attachments: [], waiting: [] });
  discardNewChatDraft("new:c1");
});

test("残した下書きを読む: 形の違う値・キーやプロジェクトのない要素・形の違うつなぐタスクは捨てる", () => {
  local.setItem(storage.settings.newChatDrafts.key, "{");
  assert.deepEqual(readNewChatDrafts(), []);
  local.setItem(storage.settings.newChatDrafts.key, JSON.stringify([{ key: "new:a", projectId: 1 }, { key: "new:b" }, { kind: "chat" }]));
  assert.deepEqual(readNewChatDrafts(), [{ key: "new:a", projectId: 1, text: "", attachments: undefined }]);
  // つなぐタスクは番号と名前がそろうものだけ残す
  local.setItem(
    storage.settings.newChatDrafts.key,
    JSON.stringify([
      { key: "new:t", projectId: 1, task: { number: 95, name: "設計" } },
      { key: "new:u", projectId: 1, task: { number: "95", name: "設計" } },
    ]),
  );
  assert.deepEqual(readNewChatDrafts(), [
    { key: "new:t", projectId: 1, text: "", attachments: undefined, task: { number: 95, name: "設計" } },
    { key: "new:u", projectId: 1, text: "", attachments: undefined },
  ]);
  local.removeItem(storage.settings.newChatDrafts.key);
});

test("残した下書きの新しいワークツリー: 決めた元ごと戻し、形の合わないものは捨てる。前の形（seed のブランチの名前だけ）は、元を決めていないものとして読む", () => {
  const base = { kind: "branch", ref: "refs/heads/task/0136" };
  const read = (rest: object) => {
    local.setItem(storage.settings.newChatDrafts.key, JSON.stringify([{ key: "new:w", projectId: 1, ...rest }]));
    const [draft] = readNewChatDrafts();
    return { worktree: draft?.worktree, newWorktree: draft?.newWorktree, seed: draft?.seed };
  };
  const none = { worktree: undefined, newWorktree: undefined, seed: undefined };
  assert.deepEqual(read({ newWorktree: { branch: "feat/a", base } }), { ...none, newWorktree: { branch: "feat/a", base } });
  assert.deepEqual(read({ newWorktree: { branch: "feat/a", base: null } }), { ...none, newWorktree: { branch: "feat/a", base: null } });
  // 本体がブランチから外れているときは、元がコミットになる
  const commit = { kind: "commit", sha: "a".repeat(40) };
  assert.deepEqual(read({ newWorktree: { branch: "feat/a", base: commit } }), { ...none, newWorktree: { branch: "feat/a", base: commit } });
  // 元の形が壊れていれば、違う元で始めないように、選んだことごと捨てる
  for (const broken of [{ branch: "feat/a", base: { kind: "branch", ref: "task/0136" } }, { branch: "feat/a" }, { branch: "", base }, "feat/a"]) assert.deepEqual(read({ newWorktree: broken }), none);
  const seed = { text: "続き", attachments: [] };
  assert.deepEqual(read({ seed: { ...seed, newWorktreeBranch: "feat/old" } }), { ...none, seed, newWorktree: { branch: "feat/old", base: null } });
  // いまあるワークツリーと両方あれば、いまあるほうを使う
  assert.deepEqual(read({ worktree: "/wt", newWorktree: { branch: "feat/a", base } }), { ...none, worktree: "/wt" });
  local.removeItem(storage.settings.newChatDrafts.key);
});

test("保存: アップロードの途中・失敗した添付も残し、形の合わないものは捨てる（なければ項目ごと持たない）", () => {
  const ok = { key: "f1", name: "図.png", mime: "image/png", size: 3, window: "main" };
  const read = (waiting: unknown) => {
    local.setItem(storage.settings.newChatDrafts.key, JSON.stringify([{ key: "new:w", projectId: 1, waiting }]));
    return newChatDraft("new:w");
  };
  assert.deepEqual(read([ok, { ...ok, error: "送れません" }, { ...ok, window: 1 }, { ...ok, size: "3" }, null])?.waiting, [ok, { ...ok, error: "送れません" }]);
  for (const bad of ["x", [], [{}]]) assert.equal("waiting" in read(bad)!, false);
  local.removeItem(storage.settings.newChatDrafts.key);
});
