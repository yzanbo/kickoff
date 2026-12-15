// 作業場所のファイル・差分・コミットを開くツール（files の open_file・git の open_diff・open_commit）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import type { AiToolGroup } from "@/foundation/core/aiTools/tool";
import { testStore } from "@/app/core/testing/testStore";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { commitFile, gitRepo } from "@/foundation/core/testing/gitRepo";
import { callDef, testTurn } from "@/foundation/core/testing/toolCalls";
import { openFileToolGroup } from "@/features/files/core/index";
import { gitOpenToolGroup } from "./tools";

/** 組のツール（name を省けば最初の 1 つ）を chatId のチャットから呼ぶ */
const callIn = (group: AiToolGroup, chatId: number, args: Record<string, unknown>, name?: string) => {
  const tools = group.open(testTurn({ chatId }))!;
  return callDef(name ? tools.find((t) => t.name === name)! : tools[0], args);
};

test("open_file・open_diff: 作業場所の中のファイルを、頼んだチャットの系譜と一緒に頼む（外・ないファイルは断る。差分は消したファイルでもよい）", async () => {
  const store = testStore();
  const ctx = { store, project: store.projects.create({ name: "p", repo_path: tempDir(), provider: "claude" }) };
  const base = { project_id: ctx.project.id, provider: "claude" as const, status: "completed" as const };
  const root = ctx.store.chats.create({ ...base, title: "根" });
  const child = ctx.store.chats.create({ ...base, title: "子", parent_chat_id: root.id });
  fs.mkdirSync(path.join(ctx.project.repo_path, "src"));
  fs.writeFileSync(path.join(ctx.project.repo_path, "src", "a.ts"), "x");
  const published: BusEvent[] = [];
  const deps = { store: ctx.store, publish: (e: BusEvent) => published.push(e) };
  const openFile = (args: Record<string, unknown>) => callIn(openFileToolGroup(deps), child.id, args);
  const openDiff = (args: Record<string, unknown>) => callIn(gitOpenToolGroup(deps), child.id, args);
  assert.match(await openFile({ path: "src/a.ts", line: 12, place: "window" }), /「src\/a.ts」の 12 行目を別ウィンドウで/);
  const e = published[0];
  assert.ok(e.type === "open_view" && e.request.kind === "file");
  assert.deepEqual([e.request.path, e.request.line, e.request.worktree, e.request.lineage.map((c) => c.id)], ["src/a.ts", 12, null, [root.id, child.id]]);
  // 絶対パスも作業場所の中なら相対に（place を省けば設定の場所）
  assert.match(await openFile({ path: path.join(ctx.project.repo_path, "src", "a.ts") }), /設定の「ファイルを開く場所」の場所で/);
  assert.ok(published[1].type === "open_view" && published[1].request.kind === "file" && published[1].request.path === "src/a.ts" && published[1].request.place === null);
  assert.match(await openFile({ path: "src/a.ts", place: "tool_panel" }), /ツールパネルで/);
  assert.ok(published[2].type === "open_view" && published[2].request.kind === "file" && published[2].request.place === "tool_panel");
  await assert.rejects(openFile({ path: "ない.ts" }), /見つかりません/);
  await assert.rejects(openFile({ path: "/etc/hosts" }), /作業場所.*の外です/);
  assert.match(await openDiff({ path: "消した.ts", place: "tool_panel" }), /消した.ts の位置.*ツールパネルで/);
  assert.match(await openDiff({}), /コミットしていない変更を設定の「ファイルを開く場所」の場所で/);
  assert.ok(published[4].type === "open_view" && published[4].request.kind === "diff" && published[4].request.path === null && published[4].request.place === null);
  await assert.rejects(openDiff({ path: "../外.ts" }), /外です/);
  assert.equal(published.length, 5);
});

test("open_commit: 短い SHA・ブランチの名前を解いて、そのコミットで変わったファイル（前の名前でも）と一緒に頼む（ない・オプション・変わっていないファイル・Git の外は断る）", async () => {
  const store = testStore();
  const repo = gitRepo({ files: { "a.ts": "1", "old.ts": "x" } });
  const project = store.projects.create({ name: "p", repo_path: repo.dir, provider: "claude" });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", status: "completed", title: "根" });
  repo.git("mv", "old.ts", "new.ts");
  commitFile(repo.dir, "a.ts", "2", "二つめ");
  const head = repo.git("rev-parse", "HEAD").trim();
  const published: BusEvent[] = [];
  const openCommit = (args: Record<string, unknown>) => callIn(gitOpenToolGroup({ store, publish: (e) => published.push(e) }), chat.id, args, "open_commit");
  assert.match(await openCommit({ hash: head.slice(0, 7), path: "a.ts" }), new RegExp(`コミット ${head.slice(0, 7)}「二つめ」のファイル「a.ts」を、ツールパネルの履歴で`));
  assert.match(await openCommit({ hash: "main~1" }), /「init」を、ツールパネルの履歴で/);
  await openCommit({ hash: "main", path: "old.ts" });
  const requests = published.map((e) => (e.type === "open_view" && e.request.kind === "commit" ? [e.request.hash, e.request.path, e.request.worktree, e.request.lineage.map((c) => c.id)] : null));
  const first = repo.git("rev-parse", "HEAD~1").trim();
  assert.deepEqual(requests, [
    [head, "a.ts", null, [chat.id]],
    [first, null, null, [chat.id]],
    [head, "new.ts", null, [chat.id]],
  ]);
  await assert.rejects(openCommit({ hash: "0000000" }), /コミット「0000000」が見つかりません/);
  await assert.rejects(openCommit({ hash: "--all" }), /正しくありません/);
  await assert.rejects(openCommit({ hash: "main~1", path: "new.ts" }), /new.ts はコミット .* で変わったファイルではありません（変わったファイル: a.ts、old.ts）/);
  await assert.rejects(openCommit({ hash: "main", path: "../外.ts" }), /外です/);
  const plain = store.projects.create({ name: "q", repo_path: tempDir(), provider: "claude" });
  const plainChat = store.chats.create({ project_id: plain.id, provider: "claude", status: "completed", title: "外" });
  await assert.rejects(callIn(gitOpenToolGroup({ store, publish: (e) => published.push(e) }), plainChat.id, { hash: "HEAD" }, "open_commit"), /Git で管理していない/);
  assert.equal(published.length, 3);
});
