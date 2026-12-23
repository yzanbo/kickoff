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

/** レーンのタスクにつなぐ・外す操作に渡ったもの（つなぎ替えの確かめには answer で答えたことにする） */
function recordLinks(answer = true) {
  const plans: TaskDropPlan<Chat>[] = [];
  useTestContributions([
    chatTaskSources.item({
      useTasksOf: () => () => undefined,
      drop: (plan) => {
        plans.push(plan);
        return Promise.resolve(answer);
      },
    }),
  ]);
  return plans;
}

test("linkBeforeGroupMove: つなぐものは、呼んだときにつなぐ（つなぎ替えをやめたら false）", async () => {
  const chat = makeChat(1);
  for (const answer of [true, false]) {
    const plans = recordLinks(answer);
    const link = linkBeforeGroupMove([chat], lane);
    assert.deepEqual(plans, []);
    assert.equal(await link?.(), answer);
    assert.deepEqual(plans, [{ link: [chat], relink: 0, unlink: [] }]);
  }
});

test("linkBeforeGroupMove: タスクなしのレーンの中の列なら、アーカイブ済みのチャットも、呼んだときに外す", async () => {
  const plans = recordLinks();
  const chat = makeChat(1, { archived_at: "2026-12-01T00:00:00Z", task: makeChatTask(3) });
  assert.equal(await linkBeforeGroupMove([chat], noTaskLane)?.(), true);
  assert.deepEqual(plans, [{ link: [], relink: 0, unlink: [chat] }]);
});

test("linkBeforeGroupMove: レーンに落とせないもの（ほかのタスクのレーンへ運んだアーカイブ済みなど）なら null（グループを移す確かめも出さない）", () => {
  recordLinks();
  assert.equal(linkBeforeGroupMove([makeChat(1, { archived_at: "2026-12-01T00:00:00Z" })], lane), null);
});

test("linkBeforeGroupMove: つなぐもの・外すものがなければ（もうレーンのタスクのもの・ほかのプロジェクトのもの・子チャット）、何もせずに true", async () => {
  const plans = recordLinks();
  for (const chat of [makeChat(1, { task: makeChatTask(63) }), makeChat(2, { project_id: 2 }), makeChat(3, { parent_chat_id: 1 })]) {
    assert.equal(await linkBeforeGroupMove([chat], lane)?.(), true);
  }
  assert.deepEqual(plans, []);
});
