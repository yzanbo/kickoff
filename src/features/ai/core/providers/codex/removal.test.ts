// Codex の会話を消す（thread/delete）と、答えの分け方。偽の app-server で確かめる（本物の codex・~/.codex は触らない）
import assert from "node:assert/strict";
import { test } from "vitest";
import { TimeoutError } from "@shared/foundation/time";
import { fakeCodexServer } from "@/features/ai/core/testing/fakeStdioServer";
import { StdioRpcError, type StdioRpc } from "@/features/ai/core/providers/stdioRpc";
import { CodexProvider } from "./provider";
import { codexRemoveFailure, codexSessionRemoval } from "./removal";

const guards = { stillUnused: () => true, relativesInUse: () => false, saveLeftovers: () => {} };

test("消す: thread/delete を 1 回だけ送る。直前に使われていたら送らない", async () => {
  const server = fakeCodexServer();
  server.handle("thread/delete", () => ({}));
  const removal = new CodexProvider({ spawn: server.spawn }).sessionRemoval;
  const sent = () => server.requests.filter((r) => r.method === "thread/delete").map((r) => r.params);
  assert.deepEqual(await removal.remove("t-1", { ...guards, stillUnused: () => false }), { kind: "in_use" });
  assert.deepEqual(sent(), []);
  assert.deepEqual(await removal.remove("t-1", guards), { kind: "gone" });
  assert.deepEqual(sent(), [{ threadId: "t-1" }]);
});

test("答えの分け方: もうないなら「消えた」。同じ番号でも文と会話の ID が合わなければ、消えたことにしない", () => {
  const rpc = (message: string, code = -32600) => new StdioRpcError("thread/delete", message, code);
  assert.deepEqual(codexRemoveFailure(rpc("no rollout found for thread id t-1"), "t-1"), { kind: "gone" });
  assert.deepEqual(codexRemoveFailure(rpc("no rollout found for thread id t-2"), "t-1"), { kind: "kept", reason: "unknown_answer" });
  assert.deepEqual(codexRemoveFailure(rpc("cannot delete thread t-1: forked history still references it"), "t-1"), { kind: "kept", reason: "referenced" });
  assert.deepEqual(codexRemoveFailure(rpc("", -32603), "t-1"), { kind: "kept", reason: "unknown_answer" });
  assert.deepEqual(codexRemoveFailure(new TimeoutError("時間切れ"), "t-1"), { kind: "kept", reason: "timeout" });
  assert.deepEqual(codexRemoveFailure(new Error("app-server が終了しました"), "t-1"), { kind: "kept", reason: "unknown_answer" });
});

test("CLI がなければ起動せずに残す。使っている途中でなくなったときも同じ理由にする", async () => {
  let installed = false;
  let sessions = 0;
  const removal = codexSessionRemoval({
    installed: () => installed,
    session: () => {
      sessions++;
      installed = false;
      return Promise.reject(new Error("起動できません"));
    },
  });
  assert.deepEqual(await removal.remove("t-1", guards), { kind: "kept", reason: "cli_missing" });
  assert.equal(sessions, 0);
  installed = true;
  assert.deepEqual(await removal.remove("t-1", guards), { kind: "kept", reason: "cli_missing" });
  assert.equal(sessions, 1);
});

test("まだあるか: 「その会話はない」という答えだけを「ない」とし、読めない・CLI がないときは分からないとする", async () => {
  const failures: Record<string, StdioRpcError> = {
    gone: new StdioRpcError("thread/read", "thread not loaded: gone", -32600),
    other: new StdioRpcError("thread/read", "thread not loaded: gone", -32600),
    broken: new StdioRpcError("thread/read", "failed to read thread: Permission denied (os error 13)", -32603),
  };
  const session = (failure?: StdioRpcError) => (failure ? () => Promise.reject(failure) : <T>(fn: (rpc: StdioRpc) => Promise<T>) => fn({ request: async () => ({}) } as unknown as StdioRpc));
  const exists = (id: string, installed = true) => codexSessionRemoval({ installed: () => installed, session: session(failures[id]) }).exists!(id);
  assert.deepEqual([await exists("alive"), await exists("gone"), await exists("other"), await exists("broken"), await exists("alive", false)], [true, false, null, null, null]);
});

test("名前は会話の最初の発言から。読めない会話は飛ばす", async () => {
  const server = fakeCodexServer();
  server.handle("thread/read", (p) => {
    if (p.threadId === "t-2") throw new Error("読めません");
    return { thread: { preview: p.threadId === "t-1" ? "ログイン画面を直して" : "" } };
  });
  const removal = new CodexProvider({ spawn: server.spawn }).sessionRemoval;
  assert.deepEqual([...(await removal.labels!(["t-1", "t-2", "t-3"]))], [["t-1", "ログイン画面を直して"]]);
});
