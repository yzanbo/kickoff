// permissionMode.ts の modeVerdict が権限モード判定と ApprovalRequest への agentId・toolUseId 引き渡しを行うことの検証
import assert from "node:assert/strict";
import { test } from "vitest";
import type { ApprovalRequest } from "@/features/ai/core/providers/types";
import { modeVerdict, PLAN_MODE_DECLINED } from "./permissionMode";

test("modeVerdict: 毎回確認では requestApproval へ toolUseId と agentId・title・description を渡す", async () => {
  const requests: ApprovalRequest[] = [];
  const ctx = {
    permissionMode: "default" as const,
    signal: new AbortController().signal,
    cb: {
      requestApproval: async (req: ApprovalRequest) => {
        requests.push(req);
        return { action: "allow" as const };
      },
    },
  };

  const withAgent = await modeVerdict(ctx, "command", { name: "Bash", input: { command: "ls" } }, { toolUseId: "conv-1:call_1", agentId: "conv-1", title: "Cmd" });
  assert.deepEqual(withAgent, { allow: true });
  assert.deepEqual(requests[0], {
    kind: "permission",
    toolName: "Bash",
    input: { command: "ls" },
    title: "Cmd",
    canRemember: true,
    toolUseId: "conv-1:call_1",
    agentId: "conv-1",
  });

  // agentId なしのメインエージェント依頼では agentId を付けない
  await modeVerdict(ctx, "edit", { name: "Edit", input: { file_path: "/w/a.ts" } }, { toolUseId: "call_main" });
  assert.equal("agentId" in requests[1], false);
  assert.equal(requests[1].toolUseId, "call_main");
});

test("modeVerdict: 権限モード別の allow / deny と拒否メッセージ", async () => {
  let asked = 0;
  const makeCtx = (permissionMode: "default" | "acceptEdits" | "auto" | "plan", action: "allow_always" | "deny" = "deny", message = "") => ({
    permissionMode,
    signal: new AbortController().signal,
    cb: {
      requestApproval: async () => {
        asked++;
        return action === "deny" ? { action: "deny" as const, message } : { action: "allow_always" as const };
      },
    },
  });

  assert.deepEqual(await modeVerdict(makeCtx("plan"), "command", { name: "Bash", input: {} }), { allow: false, reason: PLAN_MODE_DECLINED });
  assert.deepEqual(await modeVerdict(makeCtx("auto"), "command", { name: "Bash", input: {} }), { allow: true });
  assert.deepEqual(await modeVerdict(makeCtx("acceptEdits"), "edit", { name: "Edit", input: {} }), { allow: true });
  assert.equal(asked, 0);

  assert.deepEqual(await modeVerdict(makeCtx("default", "allow_always"), "command", { name: "Bash", input: {} }), { allow: true, forSession: true });
  assert.deepEqual(await modeVerdict(makeCtx("default", "deny", "やめて"), "command", { name: "Bash", input: {} }), {
    allow: false,
    reason: "利用者が拒否しました（利用者の言葉: やめて）",
  });
});
