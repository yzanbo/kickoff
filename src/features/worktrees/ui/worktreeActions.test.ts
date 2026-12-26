import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import type { WorktreeBase } from "@shared/foundation/worktreeBase";
import { setAskHost } from "@/foundation/ui/kit/ask";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { worktreeSources, type WorktreeSource } from "@/foundation/ui/workplace/worktreesStore";
import { worktreeActions } from "./worktreeActions";

/** 名前のダイアログに answer で答えて、履歴の画面から作る。コアに送った中身を返す */
async function createWith(answer: { name: string; base: string } | null) {
  const main: WorktreeBase = { kind: "branch", ref: "refs/heads/main" };
  useTestContributions([worktreeSources.item({ bases: async () => ({ refs: ["refs/heads/main", "refs/heads/base"], initial: main, in_use: [], planned: [] }) } as unknown as WorktreeSource)]);
  const sent: unknown[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    if (init.method === "POST") sent.push(JSON.parse(String(init.body)));
    return Response.json([]);
  });
  setAskHost((req) => req.kind === "prompt" && req.resolve(answer?.name ?? null, [], answer?.base ?? ""));
  onTestFinished(() => setAskHost(undefined));
  return { made: await worktreeActions.create(9201), sent };
}

test("履歴の画面から作る: 選んだ元を渡す。やめたら作らない", async () => {
  assert.deepEqual(await createWith({ name: "feat/x", base: "refs/heads/base" }), { made: true, sent: [{ branch: "feat/x", base: { kind: "branch", ref: "refs/heads/base" } }] });
  assert.deepEqual(await createWith(null), { made: false, sent: [] });
});
