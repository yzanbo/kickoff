// 使用容量の画面からワークツリーを消す: 確かめに出すもの・ゴミ箱に入れる・完全に消す・残す理由（実物の Git）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import type { StorageRemoveHow } from "@shared/storage/types";
import type { WorktreeTrashDetails } from "@shared/trash/types";
import { errorOf, setup, until } from "@/app/core/testing/testServer";
import { checkStorage, removeFromStorage } from "@/features/storage/core/testing";
import { gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { resumeTrashCopies } from "./cleanupSteps";

type Setup = ReturnType<typeof open>;

function open() {
  const t = setup({ features: ["worktrees"] });
  const { dir: repo, git } = gitRepo({ dir: t.project.repo_path, files: { "a.txt": "a\n", "b.txt": "b\n", ".gitignore": ".env\nnode_modules\n" } });
  const add = (branch: string, folder = path.join(`${repo}-worktrees`, branch)) => {
    git("worktree", "add", "-q", "-b", branch, folder);
    return fs.realpathSync(folder);
  };
  const chatIn = (root: string, title = "使っているチャット") => t.store.chats.create({ project_id: t.project.id, title, provider: "claude", status: "completed", worktree_path: root });
  return { ...t, repo, git, add, chatIn };
}
const SOURCE = "worktrees.folders";
const remove = (t: Setup, how: StorageRemoveHow, ids: string[], between?: () => unknown) => removeFromStorage(t, SOURCE, how, ids, { between });
const notesOf = async (t: Setup, ...ids: string[]) => (await checkStorage(t, SOURCE, ids)).notes;
const row = async (t: Setup, root: string) => (await t.api("GET /api/storage/kinds/:kind", { params: { kind: "worktrees" } })).body.items.find((i) => i.id === root);
const reasonOf = async (t: Setup, root: string) => (await row(t, root))?.blocked ?? null;
const trashed = (t: Setup) => t.store.trash.ofKind("worktree");
/** 消しかけで、.git がもうない形にする */
const halfRemoved = (t: Setup, root: string) => {
  t.git("worktree", "lock", "--reason", "kickoff-removing", root);
  for (const file of [".git", "a.txt"]) fs.rmSync(path.join(root, file));
};
/** チャットを作業中にし、終わらせる関数を返す */
async function work(t: Setup, chatId: number) {
  const release = t.provider.hold();
  await t.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "続けて" } });
  await until(() => t.runner.isBusy(chatId));
  return async () => {
    release();
    await until(() => !t.runner.isBusy(chatId));
  };
}

test("ゴミ箱に入れる: 失う変更を確かめに出し、フォルダごと入れて、使っていたチャットを本体に戻す。ブランチは残す", async () => {
  const t = open();
  const root = t.add("feat");
  fs.writeFileSync(path.join(root, "new.txt"), "x");
  const chat = t.chatIn(root);
  const notes = await notesOf(t, root);
  assert.deepEqual(notes[0], { tone: "warning", text: "コミットしていない変更が残っています。完全に消すと、変更も戻せません。", items: ["feat: 1 件"] });
  assert.ok(notes.some((n) => n.text.startsWith("ここを使っているチャット 1 件は、本体に戻します。")));
  assert.equal(await remove(t, "trash", [root]), null);
  assert.equal(fs.existsSync(root), false);
  assert.deepEqual(trashed(t).map((i) => i.origin), [root]);
  assert.equal(t.store.chats.get(chat.id)?.worktree_path, null);
  assert.match(t.git("branch", "--list", "feat"), /feat/);
});

test("完全に消す: ゴミ箱にも残さない。確かめのあとで変更が増えた・コミットしたものは残す", async () => {
  const t = open();
  const [gone, edited, committed] = ["gone", "edited", "committed"].map((b) => t.add(b));
  const notice = await remove(t, "purge", [gone, edited, committed], () => {
    fs.writeFileSync(path.join(edited, "new.txt"), "x");
    gitIn(committed)("commit", "-q", "--allow-empty", "-m", "あとから");
  });
  assert.equal(notice?.text, "3 件中 1 件を消しました");
  assert.deepEqual(notice?.details.map((d) => [d.label, d.reason.split("。")[0]]).toSorted(), [
    ["committed", "確かめたあとで、ワークツリーのブランチかコミットが変わりました"],
    ["edited", "確かめたあとで、コミットしていない変更の数が変わりました"],
  ]);
  assert.deepEqual([gone, edited, committed].map((r) => fs.existsSync(r)), [false, true, true]);
  assert.deepEqual(trashed(t), []);
});

test("入れ子: 外側の変更に中のものを数えず、外側だけなら残し、一緒に選べば内側から消す。画面の「消す」でも外側は断る", async () => {
  const t = open();
  const outer = t.add("outer");
  const inner = t.add("inner", path.join(outer, "agents/inner"));
  assert.deepEqual((await row(t, outer))?.facts.slice(1), ["中に別のワークツリーが 1 個あります（一緒に選ぶと消せます）"]);
  assert.deepEqual((await notesOf(t, outer))[0]?.items, ["outer"]);
  const alone = await remove(t, "purge", [outer]);
  assert.match(alone?.details[0]?.reason ?? "", /中に、別の作業場所があるので消せません（inner）/);
  const direct = await t.api("POST /api/projects/:projectId/git/worktrees/remove", { params: { projectId: t.project.id }, body: { path: outer, force: true } });
  assert.match(errorOf(direct), /先に中のものを片付けてください/);
  assert.equal(await remove(t, "purge", [outer, inner]), null);
  assert.equal(fs.existsSync(outer), false);
  assert.deepEqual(trashed(t), []);
});

test("中のものを消せなければ、外側も消せない理由を出す", async () => {
  const t = open();
  const outer = t.add("outer");
  t.git("worktree", "lock", t.add("inner", path.join(outer, "inner")));
  assert.match((await reasonOf(t, outer)) ?? "", /中にある別の作業場所（inner）を消せないので/);
});

test("どこにもないコミットのあるものは、完全に消すと頼んでもゴミ箱で止め、ほかは消す", async () => {
  const t = open();
  const [lost, plain] = [t.add("lost"), t.add("plain")];
  gitIn(lost)("checkout", "-q", "--detach");
  gitIn(lost)("commit", "-q", "--allow-empty", "-m", "ここだけ");
  assert.deepEqual((await notesOf(t, lost, plain))[0]?.items, ["lost（ブランチなし）: コミット 1 個"]);
  const notice = await remove(t, "purge", [lost, plain]);
  assert.equal(notice?.text, "2 件中 1 件を消し、1 件をゴミ箱に入れました");
  assert.match(notice?.details[0]?.reason ?? "", /どこにもないコミット 1 個があるので、ゴミ箱に入れました/);
  assert.deepEqual(trashed(t).map((i) => i.origin), [lost]);
});

test("消しかけで .git のないもの: 残りのフォルダごと消し、使っていたチャットも本体に戻す。あとから足したファイルがあれば残す", async () => {
  const t = open();
  const [half, touched] = [t.add("half"), t.add("touched")];
  const chat = t.chatIn(half);
  for (const root of [half, touched]) halfRemoved(t, root);
  fs.writeFileSync(path.join(touched, "mine.txt"), "あとから書いた");
  assert.deepEqual([(await row(t, half))?.facts[1], await reasonOf(t, half)], ["消しかけで残っています", null]);
  const notice = await remove(t, "trash", [half, touched]);
  assert.match(notice?.details[0]?.reason ?? "", /消しかけのあとで変わったファイルがある/);
  assert.deepEqual([fs.existsSync(half), fs.existsSync(path.join(touched, "mine.txt"))], [false, true]);
  assert.equal(t.store.chats.get(chat.id)?.worktree_path, null);
  assert.doesNotMatch(t.git("worktree", "list"), /half/);
});

test("消せない理由: 利用者のロックと、止まった作りかけは、外すコマンドも出す", async () => {
  const t = open();
  const [locked, adding] = [t.add("locked"), t.add("adding")];
  t.git("worktree", "lock", locked);
  t.git("worktree", "lock", "--reason", "initializing", adding);
  const main = fs.realpathSync(t.repo);
  assert.deepEqual([await reasonOf(t, locked), (await row(t, locked))?.command], ["ロックされています。外すと消せます", `git -C '${main}' worktree unlock '${locked}'`]);
  assert.deepEqual([await reasonOf(t, adding), (await row(t, adding))?.command], ["作りかけで残っています。ロックを外すと消せます", `git -C '${main}' worktree unlock '${adding}'`]);
});

test("Kickoff が作っている途中のものは消せない。作り終えたら消せる", async () => {
  const t = open();
  // 取り出し終えたあとのフックで止め、作っている途中を保つ
  const go = path.join(t.repo, "go");
  onTestFinished(() => fs.writeFileSync(go, ""));
  fs.writeFileSync(path.join(t.repo, ".git", "hooks", "post-checkout"), `#!/bin/sh\nwhile [ ! -f '${go}' ]; do sleep 0.02; done\n`, { mode: 0o755 });
  const made = t.api("POST /api/projects/:projectId/git/worktrees", { params: { projectId: t.project.id }, body: { branch: "making" } });
  const root = path.join(`${fs.realpathSync(t.repo)}-worktrees`, "making");
  await until(async () => (await reasonOf(t, root)) === "作っている途中です");
  fs.writeFileSync(go, "");
  assert.equal((await made).status, 201);
  assert.equal(await reasonOf(t, root), null);
});

test("作業中: そこで作業中のチャットがあるもの・同じリポジトリで作業中のチャットがある間のサブエージェントのものは消せない", async () => {
  const t = open();
  const [used, free] = [t.add("used"), t.add("free")];
  const agent = t.add("agent", path.join(t.repo, ".claude", "worktrees", "agent"));
  const done = await work(t, t.chatIn(used, "作業中").id);
  assert.match((await reasonOf(t, used)) ?? "", /作業中のチャットがあります/);
  assert.match((await reasonOf(t, agent)) ?? "", /チャット「作業中」が作業中です/);
  assert.equal(await reasonOf(t, free), null);
  const direct = await t.api("POST /api/projects/:projectId/git/worktrees/remove", { params: { projectId: t.project.id }, body: { path: agent } });
  assert.deepEqual([direct.status, fs.existsSync(agent)], [409, true]);
  await done();
  assert.deepEqual([await reasonOf(t, used), await reasonOf(t, agent)], [null, null]);
});

test("外付けのディスクが見えない間は、完全に消したことにせず、理由を付けてゴミ箱に残す。消し始めたものは Mac の中へ写さない", async () => {
  const t = open();
  assert.equal(await remove(t, "trash", [t.add("ext")]), null);
  const [item] = trashed(t);
  t.store.trash.setDetails(item.id, { ...(item.details as WorktreeTrashDetails), place: path.join("/Volumes", "つないでいないディスク") });
  const { body } = await t.api("POST /api/trash/purge", { body: { ids: [item.id] } });
  assert.deepEqual([body.purged, body.kept.map((k) => k.reason)], [0, ["disk_missing"]]);
  const left = t.store.trash.get(item.id);
  assert.deepEqual([left?.kept_reason, left?.purge_started_at], ["disk_missing", null]);
  t.store.trash.startPurge(item.id, new Date().toISOString());
  resumeTrashCopies(t.trashBin, t.worktreeCleanups);
  assert.equal(t.worktreeCleanups.count(), 0);
});
