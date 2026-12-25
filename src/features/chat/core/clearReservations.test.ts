import assert from "node:assert/strict";
import { test } from "vitest";
import { testStore } from "@/app/core/testing/testStore";
import { reservationRefusals, type ClearReservationDeps } from "./clearReservations";

test("取り消せない家系: 作業場所の片付けの途中は、作業中と分けて返す", () => {
  const store = testStore();
  const project = store.projects.create({ name: "demo", repo_path: "/tmp/demo", provider: "claude" });
  const chat = (title: string) => store.chats.create({ project_id: project.id, provider: "claude", title, status: "completed" }).id;
  const [held, busy, free] = [chat("片付け中"), chat("作業中"), chat("空き")];
  const occupied = new Map([
    [held, "held"],
    [busy, "busy"],
  ] as const);
  const runner: ClearReservationDeps["runner"] = { reservationOf: () => null, cancelReservations: async () => {}, requireIdle: () => {}, occupiedBy: (id) => occupied.get(id) ?? null };
  assert.deepEqual(reservationRefusals({ store, runner }, [held, busy, free]), [
    { chat_id: held, reason: "held" },
    { chat_id: busy, reason: "busy" },
  ]);
});
