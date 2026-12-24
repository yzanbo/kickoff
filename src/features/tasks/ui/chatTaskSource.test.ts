import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { makeChat, makeChatTask } from "@shared/chat/testing";
import type { Chat } from "@shared/chat/types";
import { makeTaskDetail } from "@shared/tasks/testing";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import type { TaskDropPlan } from "@/features/chatList/ui";
import { chatTaskSource } from "./chatTaskSource";

const task63 = { number: 63, name: "タスク", state: "implementing" as const, state_changed_at: "2026-12-01T00:00:00Z" };
const lane = { projectId: 1, task: task63 };
const noTaskLane = { projectId: 1, task: null };
const plan = (patch: Partial<TaskDropPlan<Chat>>): TaskDropPlan<Chat> => ({ link: [], relink: 0, unlink: [], ...patch });

/** つなぐ・外す要求を順に残す。refuse のチャットは断り、確かめには answer で答える */
function record({ answer = true, refuse = [] }: { answer?: boolean; refuse?: readonly number[] } = {}) {
  const log: string[] = [];
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    const chatId = init?.method === "POST" ? Number(JSON.parse(String(init.body)).chat_id) : Number(url.split("/").at(-1));
    log.push(`${init?.method === "POST" ? "つなぐ" : "外す"} ${chatId}`);
    return Promise.resolve(refuse.includes(chatId) ? Response.json({ error: "断る" }, { status: 409 }) : Response.json(makeTaskDetail(63)));
  });
  const asked = answerConfirm(answer ? false : null);
  return { log, titles: () => asked.map((a) => a.title) };
}

const free = [makeChat(1), makeChat(2)];
const linked = [makeChat(1, { task: makeChatTask(3) }), makeChat(2, { task: makeChatTask(3) })];

test("つなぐ・外すは、できたものを返し、断られたものは知らせる（ボードは、返したものだけグループを移す）", async () => {
  for (const [target, two, title] of [
    [lane, plan({ link: free }), "つなげませんでした"],
    [noTaskLane, plan({ unlink: linked }), "外せませんでした"],
  ] as const) {
    const chats = [...two.link, ...two.unlink];
    const all = record();
    assert.deepEqual(await chatTaskSource.drop(two, target), chats);
    assert.deepEqual([all.log.length, all.titles()], [2, []]);
    const part = record({ refuse: [1] });
    assert.deepEqual(await chatTaskSource.drop(two, target), [chats[1]]);
    assert.ok(part.titles().length === 1 && part.titles()[0].startsWith("1 件は") && part.titles()[0].endsWith(title), part.titles()[0]);
    const none = record({ refuse: [1, 2] });
    assert.deepEqual(await chatTaskSource.drop(two, target), []);
    assert.ok(none.titles().length === 1 && none.titles()[0].startsWith("2 件は"), none.titles()[0]);
    const [first, second] = [0, 1].map((i) => plan({ link: two.link.slice(i, i + 1), unlink: two.unlink.slice(i, i + 1) }));
    const one = record({ refuse: [1] });
    assert.deepEqual([await chatTaskSource.drop(first, target), await chatTaskSource.drop(second, target)], [[], [chats[1]]]);
    assert.ok(one.titles().length === 1 && one.titles()[0].endsWith(title), one.titles()[0]);
  }
});

test("つなぎ替えの確かめでやめた・つなぐ・外すものがなければ、何も送らずに空を返す", async () => {
  const cancelled = record({ answer: false });
  assert.deepEqual(await chatTaskSource.drop(plan({ link: linked, relink: 2 }), lane), []);
  assert.deepEqual([cancelled.titles().length, cancelled.log], [1, []]);
  const nothing = record();
  assert.deepEqual([await chatTaskSource.drop(plan({}), lane), await chatTaskSource.drop(plan({}), noTaskLane)], [[], []]);
  assert.deepEqual([nothing.titles(), nothing.log], [[], []]);
});
