import assert from "node:assert/strict";
import { test } from "vitest";
import { VIEWING_TTL_MS } from "@shared/notifications/types";
import { makeChat, makeChatTask } from "@shared/chat/testing";
import { aiNotice, chatNotice, noticeChatName } from "./notices";
import { seenFromAncestor } from "./center";
import { ViewingRegistry } from "./viewing";

test("noticeChatName: 子チャット・ノートのチャットは頭に添え、名前がなければ Untitled Chat", () => {
  assert.equal(noticeChatName(makeChat(1, { title: "調査" })), "調査");
  assert.equal(noticeChatName(makeChat(2, { title: "子", parent_chat_id: 1 })), "子チャット: 子");
  assert.equal(noticeChatName(makeChat(3, { title: "", note_path: "a.md" })), "ノート: Untitled Chat");
});

test("noticeChatName: タスクのチャットは番号を前に付けて状態を添える（子チャットの頭はその前。スマホのプッシュの名前も同じ）", () => {
  const task = makeChatTask(63, "inherited", { state: "implementing" });
  assert.equal(noticeChatName(makeChat(4, { title: "移行", parent_chat_id: 1, task })), "子チャット: 0063 移行 ［実装中］");
  const done = chatNotice(makeChat(5, { title: "調査", status: "completed", task: makeChatTask(7) }), "P")!;
  assert.equal(done.title, "✓ 完了: 0007 調査 ［仕様作成］");
  assert.deepEqual(done.push, { title: "0007 調査 ［仕様作成］", body: "終わりました" });
});

test("chatNotice: 添える行（タスクを人の番へ移したなど）は、この Mac の通知の本文だけに足す（スマホのプッシュには載せない）", () => {
  const done = chatNotice(makeChat(1, { title: "調査", status: "completed" }), "P", ["タスク 0095 を実装後レビュー待ちにしました"])!;
  assert.equal(done.body, "P ・ AI の作業が終わりました\nタスク 0095 を実装後レビュー待ちにしました");
  assert.deepEqual(done.push, { title: "調査", body: "終わりました" });
});

test("chatNotice: 終わった・失敗だけ。プッシュの文はチャットの名前と状態だけ（失敗の理由・プロジェクト名は載せない）", () => {
  assert.equal(chatNotice(makeChat(1, { status: "running" }), "P"), null);
  const failed = chatNotice(makeChat(1, { title: "調査", status: "failed", error: "秘密を含む失敗の文" }), "P")!;
  assert.match(failed.body, /秘密を含む/);
  assert.deepEqual(failed.push, { title: "調査", body: "失敗しました" });
});

test("ViewingRegistry: 呼び主ごとに覚え（ほかの人が見ていても自分は見ていない）、古い知らせは数えない", () => {
  let now = 0;
  const views = new ViewingRegistry(() => now);
  views.report({ kind: "host" }, { chat_id: 5, ci_project_id: null });
  assert.equal(views.viewingChat("host", 5), true);
  assert.equal(views.viewingChat(7, 5), false);
  views.report({ kind: "host" }, { chat_id: null, ci_project_id: 2 });
  assert.equal(views.viewingChat("host", 5), false);
  assert.equal(views.viewingCi("host", 2), true);
  now += VIEWING_TTL_MS + 1;
  assert.equal(views.viewingCi("host", 2), false);
});

test("親・先祖のチャットを見ているとき: 子孫の完了・失敗・回答待ちは、この Mac では見ているとみなす（AI からの知らせ・関係のないチャットは別）", () => {
  const views = new ViewingRegistry(() => 0);
  // 1 ← 2 ← 3（孫）。9 は関係のないチャット
  const parents: Record<number, number | null> = { 1: null, 2: 1, 3: 2, 9: null };
  const parentOf = (id: number) => parents[id] ?? null;
  const done = (chatId: number) => chatNotice(makeChat(chatId, { status: "completed", parent_chat_id: parents[chatId] }), "P")!;
  views.report({ kind: "host" }, { chat_id: 1, ci_project_id: null });
  assert.equal(seenFromAncestor(done(2), views, parentOf), true);
  assert.equal(seenFromAncestor(done(3), views, parentOf), true, "孫も、いちばん上の親を見ていれば");
  assert.equal(seenFromAncestor(done(9), views, parentOf), false);
  assert.equal(seenFromAncestor(done(1), views, parentOf), false, "自分を見ているかは、いままでの判定で見る");
  assert.equal(seenFromAncestor(aiNotice(makeChat(2, { parent_chat_id: 1 }), "済みました", "P"), views, parentOf), false);
  // 端末が親を見ていても、この Mac が見ていなければ数えない
  views.report({ kind: "host" }, { chat_id: 9, ci_project_id: null });
  views.report({ kind: "device", deviceId: 7 } as Parameters<typeof views.report>[0], { chat_id: 1, ci_project_id: null });
  assert.equal(seenFromAncestor(done(2), views, parentOf), false);
});

test("aiNotice: Mac の通知には本文とプロジェクト名、プッシュにはチャットの名前と「AI からの知らせ」だけ", () => {
  const notice = aiNotice(makeChat(4, { project_id: 2, title: "移行", parent_chat_id: 1 }), "1 つ目のステップが済みました", "app");
  assert.deepEqual(notice, {
    kind: "ai_notice",
    target: { kind: "chat", project_id: 2, chat_id: 4 },
    title: "AI からの知らせ: 子チャット: 移行",
    body: "app ・ 1 つ目のステップが済みました",
    push: { title: "子チャット: 移行", body: "AI からの知らせ" },
  });
});
