import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { chatsApi } from "@/features/chat/ui/api/chats";
import { readHolds } from "./readHolds";
import { toggleChatsRead } from "./readToggle";

/** 既読・未読にする頼みを残し（refuse の ID は断る）、出したお知らせの見出しと文を読む */
function record(...refuse: number[]) {
  const sent: string[] = [];
  const answer = (name: string) => (id: number) => {
    sent.push(`${name} ${id}`);
    return refuse.includes(id) ? Promise.reject(new Error(`${id} は断る`)) : Promise.resolve(makeChat(id));
  };
  const seen = vi.spyOn(chatsApi, "markSeen").mockImplementation(answer("既読"));
  const unseen = vi.spyOn(chatsApi, "markUnseen").mockImplementation(answer("未読"));
  onTestFinished(() => {
    seen.mockRestore();
    unseen.mockRestore();
  });
  const asked = answerConfirm(false);
  return { sent, told: () => asked.map((a) => [a.title, a.message]) };
}

test("toggleChatsRead: 何件かのうちの一部を断られても残りは変え、断られたものの数と、名前・理由をまとめて知らせる", async () => {
  const { sent, told } = record(1, 3);
  await toggleChatsRead([1, 2, 3].map((id) => makeChat(id, { unread: true })));
  assert.deepEqual(sent, ["既読 1", "既読 2", "既読 3"]);
  assert.deepEqual(told(), [["2 件は未読・既読を変えられませんでした", "「チャット1」: 1 は断る\n「チャット3」: 3 は断る"]]);
});

test("toggleChatsRead: 変えるものが 1 件なら、断られた理由だけを知らせ、未読にした覚えも残さない（作業中のものは変えない）", async () => {
  const { sent, told } = record(2);
  const chat = makeChat(2);
  await toggleChatsRead([makeChat(1, { status: "running" }), chat]);
  assert.deepEqual([sent, told()], [["未読 2"], [["未読・既読を変えられませんでした", "2 は断る"]]]);
  assert.equal(readHolds.isHeld(chat), false);
});
