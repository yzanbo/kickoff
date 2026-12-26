import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat, makeChatTask } from "@shared/chat/testing";
import { makeTaskDetail, makeTaskSummary } from "@shared/tasks/testing";
import { chatInTask, chatMembershipChanged, chatsHeadNoteOf, chatsOfTops, chatsToPick, linkItemOf, taskChatSections, taskChatToOpen, tasksToPick, unlinkOf, withChatUpdate, withoutChat } from "./taskChatModel";

const at = (minute: number) => `2026-12-01T00:${String(minute).padStart(2, "0")}:00Z`;
const ids = (chats: readonly { id: number }[]) => chats.map((c) => c.id);

test("チャットの知らせ: 並んでいてつながったままなら置き換え、入った・出たは読み直しに回す", () => {
  const linked = makeChat(1, { task: makeChatTask(7) });
  const detail = makeTaskDetail(7, { chats: [linked] });
  assert.equal(chatInTask(linked, 1, 7), true);
  assert.equal(chatInTask(makeChat(1, { project_id: 2, task: makeChatTask(7) }), 1, 7), false);

  const renamed = makeChat(1, { title: "新しい名前", task: makeChatTask(7) });
  assert.deepEqual(withChatUpdate(detail, renamed, 1).chats, [renamed]);
  assert.equal(chatMembershipChanged(detail, renamed, 1), false);

  // 出た（ほかのタスクへ・外した）: ここでは変えず、読み直す
  const moved = makeChat(1, { task: makeChatTask(8) });
  assert.equal(withChatUpdate(detail, moved, 1), detail);
  assert.equal(chatMembershipChanged(detail, moved, 1), true);
  assert.equal(chatMembershipChanged(detail, makeChat(1, { task: null }), 1), true);

  // 入った（並んでいない）: 読み直す。関係のないチャットは何もしない
  const joined = makeChat(2, { task: makeChatTask(7, "inherited") });
  assert.equal(withChatUpdate(detail, joined, 1), detail);
  assert.equal(chatMembershipChanged(detail, joined, 1), true);
  assert.equal(chatMembershipChanged(detail, makeChat(3), 1), false);
  assert.equal(chatMembershipChanged(undefined, joined, 1), false);

  assert.deepEqual(withoutChat(detail, 1).chats, []);
  assert.equal(withoutChat(detail, 9), detail);
});

test("欄の分け方: 直につないだチャットの下に引き継いだ子・孫、ファイルのチャット、アーカイブ", () => {
  const chats = [
    makeChat(1, { active_at: at(1), task: makeChatTask(7) }),
    makeChat(2, { active_at: at(5), parent_chat_id: 1, task: makeChatTask(7, "inherited") }),
    // 孫は子を飛ばして、いちばん近い上に並ぶチャットの下へ
    makeChat(3, { active_at: at(3), parent_chat_id: 2, task: makeChatTask(7, "inherited") }),
    makeChat(4, { active_at: at(9), task: makeChatTask(7) }),
    makeChat(5, { active_at: at(2), note_path: "_tasks/0007_調べる/メモ.md", task: makeChatTask(7, "file") }),
    makeChat(6, { active_at: at(4), parent_chat_id: 5, task: makeChatTask(7, "inherited") }),
    makeChat(7, { active_at: at(8), archived_at: at(8), task: makeChatTask(7) }),
    makeChat(8, { active_at: at(7), archived_at: at(7), parent_chat_id: 1, task: makeChatTask(7, "inherited") }),
  ];
  const sections = taskChatSections(chats);
  assert.deepEqual(
    sections.direct.map((t) => [t.chat.id, ids(t.children)]),
    [
      [4, []],
      [1, [2, 3]],
    ],
  );
  assert.deepEqual(
    sections.files.map((t) => [t.chat.id, ids(t.children)]),
    [[5, [6]]],
  );
  assert.deepEqual(ids(chatsOfTops(sections.files)), [5, 6]);
  assert.deepEqual(ids(sections.archived), [7, 8]);
  assert.equal(sections.count, 6);
});

test("畳んだ見出しの様子: 状態ごとの数を全体の並びで。1 件だけなら数を付けず、急ぐものがなければ「すべて既読」、なければそのわけ", () => {
  assert.deepEqual(chatsHeadNoteOf(["read", "failed", "unread", "running", "needs_input", "running"], 0), {
    marks: [
      { state: "running", text: "作業中 2" },
      { state: "needs_input", text: "回答待ち 1" },
      { state: "unread", text: "未読 1" },
      { state: "failed", text: "失敗 1" },
    ],
  });
  assert.deepEqual(chatsHeadNoteOf(["needs_input"], 3), { marks: [{ state: "needs_input", text: "回答待ち" }] });
  assert.deepEqual(chatsHeadNoteOf(["read"], 0), { text: "既読" });
  assert.deepEqual(chatsHeadNoteOf(["read", "read"], 0), { text: "すべて既読" });
  assert.deepEqual(chatsHeadNoteOf([], 2), { text: "アーカイブ済みのみ" });
  assert.deepEqual(chatsHeadNoteOf([], 0), { text: "まだありません" });
});

test("欄の分け方: 子に直のつながりがあれば上に並べ、上に並ぶ先祖が見えない子も上に並べる", () => {
  const sections = taskChatSections([
    makeChat(1, { active_at: at(1), task: makeChatTask(7) }),
    makeChat(2, { active_at: at(2), parent_chat_id: 1, task: makeChatTask(7) }),
    makeChat(3, { active_at: at(3), parent_chat_id: 2, task: makeChatTask(7, "inherited") }),
    // 親をアーカイブした（親だけ戻していない）子
    makeChat(4, { active_at: at(4), archived_at: at(4), task: makeChatTask(7) }),
    makeChat(5, { active_at: at(5), parent_chat_id: 4, task: makeChatTask(7, "inherited") }),
  ]);
  assert.deepEqual(
    sections.direct.map((t) => [t.chat.id, ids(t.children)]),
    [
      [5, []],
      [2, [3]],
      [1, []],
    ],
  );
  assert.deepEqual(ids(sections.archived), [4]);
  assert.deepEqual(taskChatSections([]), { direct: [], files: [], archived: [], count: 0 });
});

test("タスクから外す: 直につないだチャットは押せ、ファイルのチャットは押せず、子チャットとつながっていないチャットには出さない", () => {
  assert.equal(unlinkOf(makeChat(1, { task: makeChatTask(7) })), true);
  assert.equal(unlinkOf(makeChat(1, { task: makeChatTask(7, "file") })), false);
  assert.equal(unlinkOf(makeChat(2, { parent_chat_id: 1, task: makeChatTask(7, "inherited") })), null);
  assert.equal(unlinkOf(makeChat(1)), null);
});

test("右クリックのつなぐ・つなぎ替える: つながりで分け、子チャットとアーカイブしたチャットには出さない", () => {
  assert.equal(linkItemOf(makeChat(1)), "link");
  assert.equal(linkItemOf(makeChat(1, { task: makeChatTask(7) })), "relink");
  assert.equal(linkItemOf(makeChat(1, { task: makeChatTask(7, "file") })), "relink");
  assert.equal(linkItemOf(makeChat(2, { parent_chat_id: 1 })), null);
  assert.equal(linkItemOf(makeChat(2, { parent_chat_id: 1, task: makeChatTask(7, "inherited") })), null);
  assert.equal(linkItemOf(makeChat(1, { archived_at: at(1) })), null);
});

test("🔗 で選べるチャット: このタスクのもの・アーカイブしたもの・子チャットは出さず、名前とタスクの番号で探す", () => {
  const chats = [
    makeChat(1, { title: "画面を直す", task: makeChatTask(7) }),
    makeChat(2, { title: "画面を調べる", task: makeChatTask(12) }),
    makeChat(3, { title: "表を作る" }),
    makeChat(4, { title: "画面の色", archived_at: at(1) }),
    makeChat(5, { title: "" }),
    makeChat(6, { title: "画面の子", parent_chat_id: 2, task: makeChatTask(12, "inherited") }),
  ];
  assert.deepEqual(ids(chatsToPick(chats, 7, "", 10).shown), [2, 3, 5]);
  assert.deepEqual(ids(chatsToPick(chats, 7, "画面", 10).shown), [2]);
  assert.deepEqual(ids(chatsToPick(chats, 7, "0012", 10).shown), [2]);
  assert.deepEqual(ids(chatsToPick(chats, 7, "untitled", 10).shown), [5]);
  assert.deepEqual(chatsToPick(chats, 7, "", 2), { shown: [chats[1], chats[2]], more: 1 });
});

test("右クリックで選べるタスク: 一覧と同じ並び。探していなければ完了・取消は出さず、数を返す", () => {
  const tasks = [
    makeTaskSummary(3, { name: "調べる", state: "done" }),
    makeTaskSummary(63, { name: "ツールパネル", state: "impl_waiting" }),
    makeTaskSummary(9, { name: "色", state: "implementing" }),
    makeTaskSummary(5, { name: "古い案", state: "cancelled" }),
    makeTaskSummary(2, { name: "検討", state: "spec_writing" }),
  ];
  const numbers = (r: { shown: { number: number }[] }) => r.shown.map((t) => t.number);
  assert.deepEqual(numbers(tasksToPick(tasks, "")), [2, 63, 9]);
  assert.equal(tasksToPick(tasks, "").closedHidden, 2);
  assert.deepEqual(numbers(tasksToPick(tasks, "63")), [63]);
  assert.deepEqual(numbers(tasksToPick(tasks, "0003")), [3]);
  assert.deepEqual(numbers(tasksToPick(tasks, "古い")), [5]);
  assert.equal(tasksToPick(tasks, "古い").closedHidden, 0);
});

test("タスクと一緒に開くチャット: 作業を頼まれたチャット（子チャットでも）、なければ最後に動いた親のないチャット", () => {
  const chats = [
    makeChat(1, { task: makeChatTask(7), active_at: at(1) }),
    makeChat(2, { task: makeChatTask(7), active_at: at(5) }),
    makeChat(3, { task: makeChatTask(7, "inherited"), parent_chat_id: 1, active_at: at(9) }),
  ];
  const open = (worker_chat_id: number | null) => taskChatToOpen(makeTaskSummary(7, { worker_chat_id }), 1, chats)?.id ?? null;
  assert.equal(open(1), 1);
  assert.equal(open(3), 3);
  assert.equal(open(null), 2);
  // 頼まれたチャットを画面が知らない（消した・読めていない）
  assert.equal(open(99), 2);
  // 子チャットしかなければ開かない
  assert.equal(taskChatToOpen(makeTaskSummary(7), 1, chats.slice(2)), null);
});

test("タスクと一緒に開くチャット: どちらの決め方でも、アーカイブ・ノートのチャット・ほかのタスク・ほかのプロジェクトは選ばない", () => {
  const outside = [
    makeChat(1, { task: makeChatTask(7), archived_at: at(1) }),
    makeChat(1, { task: makeChatTask(7, "file"), note_path: "_tasks/0007_a/a.md" }),
    makeChat(1, { task: makeChatTask(8) }),
    makeChat(1, { task: makeChatTask(7), project_id: 2 }),
    makeChat(1, { task: null }),
  ];
  for (const worker_chat_id of [1, null]) {
    assert.deepEqual(outside.map((c) => taskChatToOpen(makeTaskSummary(7, { worker_chat_id }), 1, [c])), outside.map(() => null));
  }
});
