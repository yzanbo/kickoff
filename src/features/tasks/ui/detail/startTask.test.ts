import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { makeTaskDetail, makeTaskSummary } from "@shared/tasks/testing";
import { fixInExistingChat, startInChat, startInNewChat, type FixChatEffects } from "./startTask";

test("fixInExistingChat: fix-chat 成功後にのみ画面状態を更新し、queued のとき送信待ちを通知する", async () => {
  const calls: string[] = [];
  const nextDetail = makeTaskDetail(12, { task: makeTaskSummary(12, { state: "impl_review_fixing" }) });
  const chat = makeChat(9);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`fetch:${init?.method}:${url}`);
      return Response.json({ result: "queued", chat, detail: nextDetail });
    }),
  );

  const applied: number[] = [];
  const opened: number[] = [];
  const notified: number[] = [];
  const effects: FixChatEffects = {
    applyDetail: (projectId, detail) => {
      calls.push(`apply:${projectId}:${detail.task.state}`);
      applied.push(detail.task.number);
    },
    showChat: (c) => {
      calls.push(`open:${c.id}`);
      opened.push(c.id);
    },
    notifyQueued: (c) => {
      calls.push(`queued:${c.id}`);
      notified.push(c.id);
    },
  };

  const res = await fixInExistingChat(1, 12, 9, "修正をお願いします", [101], effects);
  assert.equal(res.result, "queued");
  assert.deepEqual(applied, [12]);
  assert.deepEqual(opened, [9]);
  assert.deepEqual(notified, [9]);
  assert.deepEqual(calls, ["fetch:POST:/api/projects/1/tasks/12/fix-chat", "apply:1:impl_review_fixing", "open:9", "queued:9"]);
});

test("startInChat: fix-chat が失敗したときはエラーをそのまま投げ、ストアを実装後レビュー確認のまま保てるようにする", async () => {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method}:${url}`);
      return Response.json({ error: "送信に失敗しました" }, { status: 409 });
    }),
  );

  const confirmingTask = makeTaskSummary(12, { state: "impl_review_checking" });
  await assert.rejects(
    startInChat(1, confirmingTask, makeChat(7), "修正", null, { fixFindingIds: [101] }),
    /送信に失敗しました/,
  );
  // PATCH や /messages を個別に叩かず fix-chat のみ呼ぶ
  assert.deepEqual(calls, ["POST:/api/projects/1/tasks/12/fix-chat"]);

  let touched = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ error: "送信に失敗しました" }, { status: 409 })),
  );
  await assert.rejects(
    fixInExistingChat(1, 12, 7, "修正", [101], {
      applyDetail: () => {
        touched = true;
      },
      showChat: () => {
        touched = true;
      },
      notifyQueued: () => {
        touched = true;
      },
    }),
    /送信に失敗しました/,
  );
  assert.equal(touched, false);
});

test("startInChat: moveChatWorkplace 後にチャット詳細を再取得して最新の作業場所を impl_workplace に記録する", async () => {
  const calls: { method?: string; url: string; body?: unknown }[] = [];
  const beforeChat = makeChat(15, { worktree_path: null });
  const movedChat = makeChat(15, { worktree_path: "/repo-wt-new", branch: "task/0012-a" });
  const updatedDetail = makeTaskDetail(12, {
    task: makeTaskSummary(12, { state: "implementing" }),
    impl_workplace: { kind: "worktree", worktree_path: "/repo-wt-new", branch: "task/0012-a", recorded: true },
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      calls.push({ method: init?.method, url, body });
      if (url.startsWith("/api/chats/15?limit=1")) {
        return Response.json({ chat: movedChat, events: [], has_earlier: false, after_missing: false, approvals: [], live: { running: false }, streaming_text: null, streaming_length: 0 });
      }
      if (url === "/api/projects/1/tasks/12") {
        return Response.json(updatedDetail);
      }
      if (url === "/api/chats/15/messages") {
        return Response.json({ result: "started", chat: movedChat });
      }
      throw new Error(`unexpected fetch: ${url}`);
    }),
  );

  const opened: number[] = [];
  const applied: string[] = [];
  const ok = await startInChat(1, makeTaskSummary(12, { state: "impl_waiting" }), beforeChat, "実装を進めて", "task/0012-a", {
    effects: {
      moveWorkplace: async () => true,
      applyDetail: (_pid, detail) => applied.push(detail.task.state),
      showChat: (c) => opened.push(c.id),
      notifyQueued: () => undefined,
      onFailure: () => () => undefined,
    },
  });
  assert.equal(ok, true);
  assert.equal(calls[0]?.url, "/api/chats/15?limit=1");
  assert.deepEqual(calls[1], {
    method: "PATCH",
    url: "/api/projects/1/tasks/12",
    body: { state: "implementing", via: "start", impl_workplace: { kind: "worktree", worktree_path: "/repo-wt-new" } },
  });
  assert.equal(calls[2]?.url, "/api/chats/15/messages");
  assert.deepEqual(applied, ["implementing"]);
  assert.deepEqual(opened, [15]);
});

test("startInChat: impl_review_waiting・impl_reviewing・impl_review_fixed は PATCH や /messages を使わず review-chat のみを呼び queued で通知する", async () => {
  const calls: { method?: string; url: string; body?: unknown }[] = [];
  const nextDetail = makeTaskDetail(12, { task: makeTaskSummary(12, { state: "impl_review_waiting" }) });
  const chat = makeChat(9);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ method: init?.method, url, body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined });
      return Response.json({ result: "queued", chat, detail: nextDetail });
    }),
  );

  const notified: number[] = [];
  const ok = await startInChat(1, makeTaskSummary(12, { state: "impl_review_waiting" }), chat, "レビューしてください", null, {
    effects: {
      applyDetail: () => undefined,
      showChat: () => undefined,
      notifyQueued: (c) => notified.push(c.id),
    },
  });
  assert.equal(ok, true);
  assert.deepEqual(calls, [{ method: "POST", url: "/api/projects/1/tasks/12/review-chat", body: { chat_id: 9, text: "レビューしてください" } }]);
  assert.deepEqual(notified, [9]);
});

test("startInNewChat: checkBusy が false なら本体かつ Git 作業場所ありでも作業中確認を出さず new-chat を呼ぶ", async () => {
  const calls: { url: string; body: unknown }[] = [];
  const chat = makeChat(21);
  const detail = makeTaskDetail(12, { task: makeTaskSummary(12, { state: "impl_reviewing" }) });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined });
      return Response.json({ chat, detail });
    }),
  );

  let busyChecked = false;
  const ok = await startInNewChat(
    1,
    makeTaskSummary(12, { state: "impl_review_waiting" }),
    "本体でレビュー",
    { branch: null, worktreePath: null },
    { hasGitWorkplace: true, initialBranch: "task/0012" },
    {
      checkBusy: false,
      effects: {
        checkBusy: async () => {
          busyChecked = true;
          return null;
        },
        applyDetail: () => undefined,
        invalidateWorktrees: () => undefined,
        registerChat: () => undefined,
        showChat: () => undefined,
      },
    },
  );
  assert.equal(ok, true);
  assert.equal(busyChecked, false);
  assert.deepEqual(calls, [{ url: "/api/projects/1/tasks/12/new-chat", body: { text: "本体でレビュー" } }]);
});

test("startInNewChat & startInChat: provider と options（モデル・推論の深さ・ファストモード）を全送信経路へ渡す", async () => {
  const calls: { url: string; body: unknown }[] = [];
  const chat = makeChat(30, { status: "completed", model: "sonnet", effort: null, fast_mode: false });
  const detail = makeTaskDetail(12, { task: makeTaskSummary(12, { state: "impl_waiting" }) });
  const reviewDetail = makeTaskDetail(12, { task: makeTaskSummary(12, { state: "impl_review_waiting" }) });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined });
      if (url.endsWith("/review-chat")) return Response.json({ result: "started", chat, detail: reviewDetail });
      if (url.endsWith("/fix-chat")) return Response.json({ result: "queued", chat, detail });
      if (url.endsWith("/messages")) return Response.json({ result: "started", chat });
      if (url.startsWith("/api/projects/1/tasks/12")) return Response.json(detail);
      return Response.json({ chat, detail });
    }),
  );

  const fx = {
    applyDetail: () => undefined,
    invalidateWorktrees: () => undefined,
    registerChat: () => undefined,
    showChat: () => undefined,
    notifyQueued: () => undefined,
    moveWorkplace: async () => true,
    onFailure: () => () => undefined,
  };
  const opts = { model: "opus", effort: "high" as const, fast_mode: true };

  // 1. new-chat
  await startInNewChat(1, detail.task, "新規実行", { branch: null, worktreePath: null }, { hasGitWorkplace: false, initialBranch: "task/0012" }, { provider: "codex", options: opts, effects: fx });
  // 2. review-chat
  await startInChat(1, reviewDetail.task, chat, "レビュー", null, { options: opts, effects: fx });
  // 3. fix-chat
  await startInChat(1, makeTaskSummary(12, { state: "impl_review_checking" }), chat, "指摘修正", null, { fixFindingIds: [1], options: opts, effects: fx });
  // 4. 通常既存チャット（running の続ける → PATCH + /messages）
  await startInChat(1, makeTaskSummary(12, { state: "implementing" }), chat, "続ける", null, { options: opts, effects: fx });

  assert.deepEqual(calls, [
    { url: "/api/projects/1/tasks/12/new-chat", body: { text: "新規実行", provider: "codex", options: opts } },
    { url: "/api/projects/1/tasks/12/review-chat", body: { chat_id: 30, text: "レビュー", options: opts } },
    { url: "/api/projects/1/tasks/12/fix-chat", body: { chat_id: 30, text: "指摘修正", fix_finding_ids: [1], options: opts } },
    { url: "/api/projects/1/tasks/12", body: { impl_workplace: { kind: "main", worktree_path: null } } },
    { url: "/api/chats/30/messages", body: { text: "続ける", options: opts, attachments: [], when: "later" } },
  ]);
});
