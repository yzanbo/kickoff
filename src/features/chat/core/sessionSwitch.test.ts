import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { testStore } from "@/app/core/testing/testStore";
import { switchAfterCompact } from "./sessionSwitch";
import type { AgentProvider } from "@/features/ai/core";

function setup() {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: "/work/p", provider: "claude" });
  const chat = store.chats.create({ project_id: project.id, title: "長い", provider: "claude", status: "completed" });
  store.chats.update(chat.id, { session_id: "old" });
  const trimmed: string[] = [];
  const provider = {
    sessions: { trim: async (sessionId: string) => (trimmed.push(sessionId), { sessionId: "new", previousFile: "/claude/old.jsonl" }) },
  } as unknown as AgentProvider;
  const trashed: { sessionId: string; file: string; label: string }[] = [];
  const trash = async (sessionId: string, file: string, ctx: { label: string }) => void trashed.push({ sessionId, file, label: ctx.label });
  return { store, chat, provider, trimmed, trashed, trash };
}

test("乗り換え: 圧縮した作業のあとだけ、新しいセッションに乗り換え、記録の起点を付け替えて、古い記録をゴミ箱へ入れる", async () => {
  const { store, chat, provider, trimmed, trashed, trash } = setup();
  const since = store.events.add(chat.id, { type: "result", status: "completed", text: "前", session_id: "old", message_id: "m1" }).id;
  // 圧縮していない作業では何もしない
  assert.equal(await switchAfterCompact({ store, provider, trash }, chat.id, "/work/p", since), null);
  assert.equal(trimmed.length, 0);

  store.events.add(chat.id, { type: "compact", trigger: "auto", pre_tokens: 1000 });
  store.events.add(chat.id, { type: "result", status: "completed", text: "後", session_id: "old", message_id: "m2" });
  assert.equal(await switchAfterCompact({ store, provider, trash }, chat.id, "/work/p", since), "new");
  assert.equal(store.chats.get(chat.id)?.session_id, "new");
  const results = store.events.list(chat.id).filter((e) => e.type === "result");
  assert.deepEqual(
    results.map((e) => (e.type === "result" ? e.data.session_id : null)),
    ["new", "new"],
  );
  assert.deepEqual(trashed, [{ sessionId: "old", file: "/claude/old.jsonl", label: "会話記録（「長い」の圧縮より前）" }]);
});

test("乗り換え: ほかのチャット（分岐したものなど）が元の記録を指していれば、古い記録は残す", async () => {
  const { store, chat, provider, trashed, trash } = setup();
  const other = store.chats.create({ project_id: chat.project_id, title: "分岐", provider: "claude", status: "completed" });
  store.events.add(other.id, { type: "result", status: "completed", text: "写し", session_id: "old", message_id: "m0" });
  store.events.add(chat.id, { type: "compact", trigger: "manual", pre_tokens: 1000 });
  assert.equal(await switchAfterCompact({ store, provider, trash }, chat.id, "/work/p", 0), "new");
  assert.equal(trashed.length, 0);
});

test("乗り換え: 元の会話の写し元を新しいセッションに引き継ぎ、元の会話を写した子が使っている間は、古い記録を残す", async () => {
  const { store, chat, provider, trashed, trash } = setup();
  store.sessionSources.add("old", { source_id: "parent", source_provider: "claude", source_cwd: "/work/p" });
  const child = store.chats.create({ project_id: chat.project_id, title: "子", provider: "claude", status: "completed" });
  store.chats.update(child.id, { session_id: "child" });
  store.sessionSources.add("child", { source_id: "old", source_provider: "claude", source_cwd: "/work/p" });
  store.events.add(chat.id, { type: "compact", trigger: "manual", pre_tokens: 1000 });
  assert.equal(await switchAfterCompact({ store, provider, trash }, chat.id, "/work/p", 0), "new");
  assert.deepEqual(store.sessionSources.sourcesOf("new").map((s) => s.source_id), ["parent"]);
  // 孫にあたる会話は、さかのぼった先も写し元に持つ
  assert.deepEqual(store.sessionSources.sourcesOf("child").map((s) => s.source_id), ["old", "parent"]);
  assert.equal(trashed.length, 0);
});

test("乗り換え: ワークフローの行のセッションも付け替え、コミットのあとに画面へ届け直す（続きから再開できるかを、行のセッションで見るため）", async () => {
  const { store, chat, provider, trash } = setup();
  const run = { task_id: "w1", tool_use_id: null, name: "調査", run_id: "wf_a", script: null, status: "cut" as const, phase: null, agents: [], duration_ms: 0 };
  store.events.add(chat.id, { type: "workflow", ...run, session_id: "old" });
  store.events.add(chat.id, { type: "workflow", ...run, task_id: "w0", session_id: "older" });
  store.events.add(chat.id, { type: "compact", trigger: "manual", pre_tokens: 1000 });
  // 届いた画面が読み直しても付け替えた中身になるよう、届けるのは確定（トランザクションの終わり）のあと
  const sent = vi.spyOn(store.events, "publish");
  const inTx: boolean[] = [];
  sent.mockImplementation(() => void inTx.push(store.db.isTransaction));
  assert.equal(await switchAfterCompact({ store, provider, trash }, chat.id, "/work/p", 0), "new");
  assert.deepEqual(store.events.list(chat.id, { types: ["workflow"] }).map((e) => (e.type === "workflow" ? [e.data.task_id, e.data.session_id] : null)), [["w1", "new"], ["w0", "older"]]);
  assert.deepEqual(sent.mock.calls.map(([, e]) => (e.type === "workflow" ? [e.data.task_id, e.data.session_id] : null)), [["w1", "new"]]);
  assert.deepEqual(inTx, [false]);
});
