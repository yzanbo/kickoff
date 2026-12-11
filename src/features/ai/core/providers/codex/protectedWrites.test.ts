// 守る場所（3 つの AI の設定の置き場・.git のフックなど）への書き込みを、権限モードによらず聞く（protectedWrites.ts・preToolUse.ts・approvals.ts）
import { test } from "vitest";
import assert from "node:assert/strict";
import path from "node:path";
import type { ApprovalReply } from "@shared/ai/approvals";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { PLAN_MODE_DECLINED } from "@/features/ai/core/permissionMode";
import { withGate } from "@/app/core/testing/testGate";
import type { ApprovalRequest, ProviderTurnParams } from "@/features/ai/core/providers/types";
import { turnParams } from "@/features/ai/core/providers/testing/contract";
import { createApprovalHandler } from "./approvals";
import { codexProtectedPlaces } from "./config";
import { hookDeny } from "./hooks";
import { createPreToolUseHandler, writeKey } from "./preToolUse";
import { PROTECTED_WRITE_DENIED } from "@/features/ai/core/providers/shared/protectedPlaces";
import { protectedTargets } from "./protectedWrites";

/** 作業場所と、その共有の .git を書ける場所に入れた実行（Kickoff の Bash の砂場と同じ形） */
function setup(permissionMode: ProviderTurnParams["permissionMode"], answer: (req: ApprovalRequest) => ApprovalReply = () => ({ action: "allow" })) {
  const cwd = tempDir({ real: true });
  const approvals: ApprovalRequest[] = [];
  const steers: string[] = [];
  const approvedWrites = new Set<string>();
  const cb = {
    emit: () => {},
    requestApproval: async (req: ApprovalRequest) => {
      approvals.push(req);
      return answer(req);
    },
  };
  const sandbox = { writableDirs: [cwd, path.join(cwd, ".git")], readOnlyDirs: [], unsandboxedCommands: [], proxyPort: null };
  const params = withGate(turnParams({ cwd, permissionMode, sandbox }), cb.requestApproval);
  const signal = new AbortController().signal;
  const hook = createPreToolUseHandler({ params, cb, signal, approvedWrites });
  const items = new Map();
  const approve = createApprovalHandler({ params, cb, signal, items, steer: (t) => steers.push(t), approvedWrites });
  return { cwd, params, hook, approve, items, approvals, steers, approvedWrites };
}

const patch = (...files: string[]) => ({ tool_name: "apply_patch", tool_use_id: "exec-2", tool_input: { command: ["*** Begin Patch", ...files.map((f) => `*** Add File: ${f}\n+x`), "*** End Patch"].join("\n") } });
const reasonOf = (answer: unknown) => (answer as ReturnType<typeof hookDeny>).hookSpecificOutput.permissionDecisionReason;
const fileChange = (cwd: string, id: string, target: string) => ({ type: "fileChange", id, changes: [{ path: path.join(cwd, target), kind: { type: "add" }, diff: "+x" }], status: "inProgress" });

test("守る場所: 作業場所と書けるフォルダの直下の 3 つの AI の設定の置き場と .git・.aws、書ける .git のフックと設定。サブエージェントのワークツリーは外す。計画モードは空", () => {
  const params = turnParams({ cwd: "/w", permissionMode: "auto", sandbox: { writableDirs: ["/notes", "/repo/.git"], readOnlyDirs: [], unsandboxedCommands: [], proxyPort: null } });
  const { paths } = codexProtectedPlaces(params);
  for (const dir of ["/w/.codex", "/w/.agents", "/w/.claude", "/w/.mcp.json", "/w/.gemini", "/w/.git", "/w/.aws", "/notes/.codex", "/repo/.git/hooks", "/repo/.git/config"]) assert.ok(paths.includes(dir), dir);
  assert.deepEqual(
    protectedTargets(params, [".codex/config.toml", "src/a.ts", "/repo/.git/hooks/pre-commit", "/repo/.git/objects/ab", ".claude/settings.json", ".mcp.json", ".gemini/settings.json", ".claude/worktrees/x/a.ts"]),
    [".codex/config.toml", "/repo/.git/hooks/pre-commit", ".claude/settings.json", ".mcp.json", ".gemini/settings.json"],
  );
  // macOS の既定のディスクは大文字・小文字を区別しないので、字面を変えた書き方も同じ置き場として聞く（ワークツリーの中も同じく外す）
  assert.deepEqual(
    protectedTargets(params, [".CODEX/config.toml", ".Agents/x.txt", "/REPO/.GIT/HOOKS/pre-commit", ".Claude/Worktrees/x/a.ts", ".codexx/a"]),
    [".CODEX/config.toml", ".Agents/x.txt", "/REPO/.GIT/HOOKS/pre-commit"],
  );
  // 書けるフォルダを足す頼みは、守る場所を中に持つフォルダも入れる（サブエージェントのワークツリーの中は入れない）
  assert.deepEqual(protectedTargets(params, ["/w", "/elsewhere", "/w/.claude/worktrees/x", "/W", "/w/.Codex"], { folders: true }), ["/w", "/W", "/w/.Codex"]);
  assert.deepEqual(codexProtectedPlaces({ ...params, permissionMode: "plan" }).paths, []);
  // 利用者が砂場なしを選んだら聞かない（シェルからも書けるので、単独の Codex の :danger-full-access と同じ）
  assert.deepEqual(codexProtectedPlaces({ ...params, sandboxOff: true }).paths, []);
});

test("フック: Auto mode でも .codex・.agents・.git/hooks・ほかの AI の置き場（.claude・.mcp.json・.gemini）へのファイルの変更は承認カードで聞き、許したら Codex の承認の頼みも通す", async () => {
  for (const target of [".codex/config.toml", ".codex/hooks.json", ".agents/x.txt", ".git/hooks/pre-commit", ".claude/settings.json", ".mcp.json", ".gemini/settings.json", ".CODEX/config.toml", ".Mcp.Json"]) {
    const s = setup("auto");
    assert.equal(await s.hook(patch(target)), null, target);
    assert.equal(s.approvals.length, 1, target);
    assert.equal(s.approvals[0].canRemember, false);
    assert.ok((s.approvals[0].title ?? "").includes(target), target);
    assert.match(s.approvals[0].description ?? "", /砂場の外/);
    assert.ok(s.approvedWrites.has(writeKey(s.cwd, target)));
    s.items.set("exec-2", fileChange(s.cwd, "exec-2", target));
    assert.deepEqual(await s.approve("item/fileChange/requestApproval", { threadId: "t", turnId: "u", itemId: "exec-2", reason: null, grantRoot: null }), { decision: "accept" });
  }
  // ふつうのファイルは今どおり聞かない
  const plain = setup("auto");
  assert.equal(await plain.hook(patch("src/a.ts")), null);
  assert.equal(plain.approvals.length, 0);
});

test("フック: 守る場所への変更を断られたら、理由（利用者の言葉も）を AI に返す。計画モードは聞かずに断る", async () => {
  const s = setup("auto", () => ({ action: "deny", message: "設定は触らないで" }));
  const answer = await s.hook(patch("src/a.ts", ".codex/config.toml"));
  assert.ok(reasonOf(answer).startsWith(PROTECTED_WRITE_DENIED));
  assert.match(reasonOf(answer), /設定は触らないで/);
  assert.equal(s.approvedWrites.size, 0);
  const plan = setup("plan");
  assert.deepEqual(await plan.hook(patch(".codex/config.toml")), hookDeny(PLAN_MODE_DECLINED));
  assert.equal(plan.approvals.length, 0);
});

test("フック: 毎回確認では、守る場所とふつうのファイルを一緒に変えると、守る場所のカードのあとに権限モードでも聞く", async () => {
  const s = setup("default");
  assert.equal(await s.hook(patch(".codex/config.toml", "src/a.ts")), null);
  assert.equal(s.approvals.length, 2);
  assert.ok((s.approvals[0].title ?? "").includes(".codex/config.toml"));
});

test("Codex の承認の頼み: フックで許していない守る場所への変更は、Auto mode でも聞く。守る場所を書けるようにする頼みも聞く", async () => {
  const s = setup("auto", () => ({ action: "deny" }));
  s.items.set("f1", fileChange(s.cwd, "f1", ".codex/config.toml"));
  assert.deepEqual(await s.approve("item/fileChange/requestApproval", { threadId: "t", turnId: "u", itemId: "f1", reason: null, grantRoot: null }), { decision: "decline" });
  assert.equal(s.approvals.length, 1);
  assert.ok(s.steers[0].includes(PROTECTED_WRITE_DENIED));
  const perms = (cwd: string, dir: string) => ({ threadId: "t", turnId: "u", itemId: "p1", reason: null, permissions: { fileSystem: { read: [], write: [path.join(cwd, dir)] } } });
  assert.deepEqual(await s.approve("item/permissions/requestApproval", perms(s.cwd, ".git/hooks")), { permissions: {}, scope: "turn" });
  assert.equal(s.approvals.length, 2);
  // 許せば渡す
  const ok = setup("auto");
  const granted = (await ok.approve("item/permissions/requestApproval", perms(ok.cwd, ".codex"))) as { permissions: { fileSystem?: unknown } };
  assert.ok(granted.permissions.fileSystem);
  assert.equal(ok.approvals.length, 1);
});
