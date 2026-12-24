import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat, makeChatTask } from "@shared/chat/testing";
import type { Chat } from "@shared/chat/types";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { chatTaskSources, type TaskDropPlan } from "@/features/chatList/ui";
import { linkBeforeGroupMove } from "./useTaskLaneDrop";

const task63 = { number: 63, name: "タスク", state: "implementing" as const, state_changed_at: "2026-12-01T00:00:00Z" };
const lane = { projectId: 1, task: task63 };
const noTaskLane = { projectId: 1, task: null };

/** レーンのタスクにつなぐ・外す操作に渡ったもの（refuse のチャットは断られたことにする） */
function recordLinks(refuse: readonly number[] = []) {
  const plans: TaskDropPlan<Chat>[] = [];
  useTestContributions([
    chatTaskSources.item({
      useTasksOf: () => () => undefined,
      drop: (plan) => {
        plans.push(plan);
        return Promise.resolve([...plan.link, ...plan.unlink].filter((c) => !refuse.includes(c.id)));
      },
    }),
  ]);
  return plans;
}

test("linkBeforeGroupMove: つなぐものは、呼んだときにつなぎ、断られたものを返す（つなぎ替えをやめた・1 件もつなげなかったら null で、何も移さない）", async () => {
  const chats = [makeChat(1), makeChat(2)];
  for (const [refuse, answer] of [[[], new Set()], [[2], new Set([2])], [[1, 2], null]] as const) {
    const plans = recordLinks(refuse);
    const link = linkBeforeGroupMove(chats, lane);
    assert.deepEqual(plans, []);
    assert.deepEqual(await link?.(), answer);
    assert.deepEqual(plans, [{ link: chats, relink: 0, unlink: [] }]);
  }
});

test("linkBeforeGroupMove: タスクなしのレーンの中の列なら、アーカイブ済みのチャットも、呼んだときに外す", async () => {
  const plans = recordLinks();
  const chat = makeChat(1, { archived_at: "2026-12-01T00:00:00Z", task: makeChatTask(3) });
  assert.deepEqual(await linkBeforeGroupMove([chat], noTaskLane)?.(), new Set());
  assert.deepEqual(plans, [{ link: [], relink: 0, unlink: [chat] }]);
});

test("linkBeforeGroupMove: レーンに落とせないもの（ほかのタスクのレーンへ運んだアーカイブ済みなど）なら null（グループを移す確かめも出さない）", () => {
  recordLinks();
  assert.equal(linkBeforeGroupMove([makeChat(1, { archived_at: "2026-12-01T00:00:00Z" })], lane), null);
});

test("linkBeforeGroupMove: つなぐもの・外すものがなければ（もうレーンのタスクのもの・ほかのプロジェクトのもの・子チャット）、何もせずに続ける", async () => {
  const plans = recordLinks();
  for (const chat of [makeChat(1, { task: makeChatTask(63) }), makeChat(2, { project_id: 2 }), makeChat(3, { parent_chat_id: 1 })]) {
    assert.deepEqual(await linkBeforeGroupMove([chat], lane)?.(), new Set());
  }
  assert.deepEqual(plans, []);
});
