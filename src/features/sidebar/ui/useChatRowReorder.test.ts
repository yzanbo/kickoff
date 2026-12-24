import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { defineSurface } from "@/features/panel/ui";
import { useTestPanelStore } from "@/features/panel/ui/testing";
import type { RowDropPlan } from "./rowDropModel";
import { rowDropRun } from "./useChatRowReorder";

installMemoryStorage();

const [first, second] = [makeChat(12, { parent_chat_id: 8 }), makeChat(2, { parent_chat_id: 1 })];

/** 行 6 へ plan を落とす（refuse に合う URL はコアが断る）。並びへの操作・コアに頼んだ変更・出たダイアログを残す */
function drop(plan: RowDropPlan, refuse?: RegExp) {
  // 外したあとの後始末が読む、右の欄のタブ
  useTestPanelStore({ surfaces: [defineSurface({ id: "agents", label: "右の欄", accepts: ["subagent", "file"], closeOnEsc: false, whenEmpty: "close" })] });
  const sent: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    sent.push(`${init.method} ${url}`);
    return refuse?.test(url) ? Response.json({ error: "断る" }, { status: 409 }) : Response.json(makeChat(1));
  });
  const asked = answerConfirm(false);
  const placed: unknown[] = [];
  const order = { move: (...args: unknown[]) => void placed.push(["move", ...args]), insert: (...args: unknown[]) => void placed.push(["insert", ...args]) };
  rowDropRun(1, { id: 6 }, order)(plan, null, { kind: "chats", chats: [], local: true });
  return { sent, placed, titles: () => asked.map((a) => a.title) };
}

test("rowDropRun: 子チャットの複数を行の間へ落とすと、1 回だけ確かめて外し、外せたものを、並びのまま落とした側へまとめて入れる", async () => {
  const all = drop({ kind: "between", chats: [first, second], along: [], side: "after" });
  await vi.waitFor(() => assert.deepEqual(all.placed, [["insert", 1, [12, 2], 6, "after"]]));
  assert.deepEqual([all.sent, all.titles()], [["POST /api/chats/12/detach", "POST /api/chats/2/detach"], ["2 件の子チャットを親から外しますか？"]]);

  const some = drop({ kind: "between", chats: [first, second], along: [], side: "before" }, /chats\/12/);
  await vi.waitFor(() => assert.deepEqual(some.placed, [["insert", 1, [2], 6, "before"]]));
  assert.deepEqual(some.titles().slice(1), ["1 件は親から外せませんでした"]);
});

test("rowDropRun: 1 件を外せなかったら、並びに入れずに理由を知らせる", async () => {
  const { sent, placed, titles } = drop({ kind: "between", chats: [first], along: [], side: "after" }, /detach/);
  await vi.waitFor(() => assert.deepEqual(titles(), ["「チャット12」を親チャットから外しますか？", "親から外せませんでした"]));
  assert.deepEqual([sent, placed], [["POST /api/chats/12/detach"], []]);
});

test("rowDropRun: 並べ替えは手動の並びへ、先祖の行へは確かめてからその子に上げる（並びは変えない）", async () => {
  assert.deepEqual(drop({ kind: "move", moved: [5, 3], side: "before" }).placed, [["move", 1, [5, 3], 6, "before"]]);
  const raised = drop({ kind: "into", chats: [first, second] });
  await vi.waitFor(() => assert.equal(raised.sent.length, 2));
  assert.deepEqual([raised.titles().length, raised.placed], [1, []]);
});
