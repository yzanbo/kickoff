import assert from "node:assert/strict";
import { test, vi } from "vitest";
import type { ChatOptions } from "@shared/settings/types";
import { askInNewChild } from "./askInNewChild";

test("子チャットは選んだとおりに作り、作れたときだけ次の子チャットの選択に戻す（作れなければ、送り直せるよう残す）", async () => {
  const sent: unknown[] = [];
  let answer = () => Response.json({ error: "作れません" }, { status: 409 });
  vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)).options);
    return Promise.resolve(answer());
  });
  const picked: ChatOptions = { model: "opus", effort: "high", permission_mode: "default", fast_mode: false, ultracode: true, workflow_size: "large", auto_compact_tokens: null };
  let restarted = 0;
  const ask = () => askInNewChild(1, "agent-1", { text: "なぜ？", attachments: [] }, { options: picked, startNextChat: () => void restarted++ });
  await assert.rejects(ask);
  assert.equal(restarted, 0);
  answer = () => Response.json({ id: 2 });
  assert.equal((await ask()).id, 2);
  assert.equal(restarted, 1);
  assert.deepEqual(sent, [picked, picked]);
});
