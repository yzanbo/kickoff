import { test } from "vitest";
import assert from "node:assert/strict";
import { makeChat, makeChatTask } from "@shared/chat/testing";
import { COMMON_WORKDIR_LABEL } from "@shared/projects/kinds";
import { projectMoveMessage } from "./moveProjectModel";

const FILES = "作業したファイルは元のフォルダに残ります。会話はそのまま続けられます。";
const MAIN = `これからの作業は、移した先のプロジェクトフォルダ（本体）で行います。${FILES}`;

const plain = makeChat(1);
const grouped = makeChat(2, { group_id: 3 });
const linked = makeChat(4, { task: makeChatTask(7) });
const inWorktree = makeChat(5, { worktree_path: "/wt/a" });

/** 確かめの文から、どの移し方でも同じ初めの 2 文を除いた残り */
function noteOf(patch: Partial<Parameters<typeof projectMoveMessage>[0]>): string {
  const message = projectMoveMessage({ chats: [plain], descendants: [], project: { kind: null }, groupName: null, restoreNote: "", reservedNote: "", ...patch });
  assert.ok(message.startsWith(MAIN), message);
  return message.slice(MAIN.length);
}

test("projectMoveMessage: 外れるものも子チャットもなければ、作業フォルダが変わることだけを言う（共通へなら共通の作業フォルダ）", () => {
  assert.equal(noteOf({}), "");
  assert.equal(
    projectMoveMessage({ chats: [plain], descendants: [], project: { kind: "common" }, groupName: null, restoreNote: "", reservedNote: "" }),
    `これからの作業は、${COMMON_WORKDIR_LABEL}で行います。${FILES}`,
  );
});

test("projectMoveMessage: 移すチャットのどれかに付いているグループ・タスクとのつながり・作業場所が外れることを言う", () => {
  assert.equal(noteOf({ chats: [grouped] }), "いまのグループは外れます。");
  assert.equal(noteOf({ chats: [linked] }), "いまのタスクとのつながりは外れます。");
  assert.equal(noteOf({ chats: [inWorktree] }), "いまの作業場所（ワークツリー）は外れます。");
  assert.equal(noteOf({ chats: [inWorktree, plain, linked, grouped] }), "いまのグループ・タスクとのつながり・作業場所（ワークツリー）は外れます。");
});

test("projectMoveMessage: 移す先のグループに入れるときは、いまのグループが外れるとは言わない（ほかに外れるものは言う）", () => {
  assert.equal(noteOf({ chats: [grouped], groupName: "G4" }), "グループ「G4」に入れます。");
  assert.equal(noteOf({ chats: [grouped, linked, inWorktree], groupName: "G4" }), "いまのタスクとのつながり・作業場所（ワークツリー）は外れ、グループ「G4」に入れます。");
});

test("projectMoveMessage: 子チャットの数を言い、子チャットだけにあるものが外れることは、子チャットの文で言う（移すチャットにもあるものは繰り返さない）", () => {
  assert.equal(noteOf({ descendants: [makeChat(8), makeChat(9)] }), "子チャット 2 件（孫も）も一緒に移します。");
  assert.equal(noteOf({ descendants: [makeChat(8), inWorktree] }), "子チャット 2 件（孫も）も一緒に移し、その作業場所（ワークツリー）は外れます。");
  assert.equal(noteOf({ chats: [inWorktree], descendants: [inWorktree] }), "いまの作業場所（ワークツリー）は外れます。子チャット 1 件（孫も）も一緒に移します。");
  assert.equal(
    noteOf({ chats: [linked], descendants: [makeChat(8, { task: makeChatTask(7, "inherited"), worktree_path: "/wt/b" })] }),
    "いまのタスクとのつながりは外れます。子チャット 1 件（孫も）も一緒に移し、その作業場所（ワークツリー）は外れます。",
  );
});

test("projectMoveMessage: アーカイブから戻すことは、入れるグループと子チャットの間に言う", () => {
  assert.equal(
    noteOf({ groupName: "G4", restoreNote: "アーカイブから戻します。", descendants: [plain] }),
    "グループ「G4」に入れます。アーカイブから戻します。子チャット 1 件（孫も）も一緒に移します。",
  );
});
