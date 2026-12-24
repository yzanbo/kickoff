import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { makeEvent } from "@shared/chat/testing";
import { settle } from "@shared/foundation/testing/async";
import { publishServerEvent } from "@/foundation/ui/api/events";
import { childCardsStore } from "./childCards";

test("親チャットの子チャットの要約: 親の作業場所を移したら取り直す（ほかのプロジェクトへ移すと、ゴミ箱の子は親から外れる）。ほかのチャットを移した・親がふつうに話した知らせでは取り直さない", async () => {
  const trashed = [{ chat_id: 5, title: "消した子", parent_event_id: null, trash_id: "t5" }];
  let reads = 0;
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ cards: [], trashed: reads++ === 0 ? trashed : [] })));
  const shown = () => childCardsStore.get(1).data?.trashed.map((c) => c.chat_id);
  onTestFinished(() => childCardsStore.drop(1));
  onTestFinished(childCardsStore.retain(1));
  await settle();
  assert.deepEqual([shown(), reads], [[5], 1]);

  const place = (project_id: number) => ({ project_id, worktree_path: null, branch: null, dir: `/p${project_id}` });
  const moved = { from: place(1), to: place(2), reason: "project_moved" as const };
  publishServerEvent({ type: "chat_event", project_id: 2, event: { ...makeEvent(10, "workplace_moved", moved), chat_id: 9 } });
  publishServerEvent({ type: "chat_event", project_id: 2, event: { ...makeEvent(11, "text", { text: "話した" }), chat_id: 1 } });
  await settle();
  assert.equal(reads, 1);
  publishServerEvent({ type: "chat_event", project_id: 2, event: { ...makeEvent(12, "workplace_moved", moved), chat_id: 1 } });
  await settle();
  assert.deepEqual([shown(), reads], [[], 2]);
});
