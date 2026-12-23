// 頼むボタンで頼むときに呼ぶ API の道（新しいチャット・直すボタンの fix-chat・実装後レビューの review-chat・ほかのボタンの start-chat）と、本文に載せるもの。
// ［実装の作業場所をここにする］の確かめと PUT impl-workplace
import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { startButtonOf } from "@shared/tasks/startButtons";
import { makeTaskDetail, makeTaskSummary } from "@shared/tasks/testing";
import type { WorkplaceChoice } from "@/foundation/ui/workplace/workplace";
import { fixInExistingChat, setImplWorkplaceHere, startInChat, startInNewChat, type FixChatEffects } from "./startTask";

/** 作業場所を移さずに頼む */
const HERE = { newWorktree: null, worktreePath: null };

/** fetch の呼び出しを「メソッド・URL・本文」で覚える（answer が返すものを返す） */
function stubFetch(answer: (url: string) => Response) {
  const calls: { method?: string; url: string; body?: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ method: init?.method, url, body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined });
      return answer(url);
    }),
  );
  return calls;
}

test("fixInExistingChat: 押した直すボタンの種類を載せて fix-chat を呼び、成功後にだけ画面を書き換え、queued のとき送信待ちを知らせる", async () => {
  const order: string[] = [];
  const nextDetail = makeTaskDetail(12, { task: makeTaskSummary(12, { state: "impl_review_fix_step_writing" }) });
  const chat = makeChat(9);
  const calls = stubFetch(() => Response.json({ result: "queued", chat, detail: nextDetail }));
  const effects: FixChatEffects = {
    applyDetail: (projectId, detail) => order.push(`apply:${projectId}:${detail.task.state}`),
    showChat: (c) => order.push(`open:${c.id}`),
    notifyQueued: (c) => order.push(`queued:${c.id}`),
  };

  const res = await fixInExistingChat(1, 12, 9, "review_fix", "修正をお願いします", effects);
  assert.equal(res.result, "queued");
  assert.deepEqual(calls, [{ method: "POST", url: "/api/projects/1/tasks/12/fix-chat", body: { chat_id: 9, text: "修正をお願いします", kind: "review_fix" } }]);
  assert.deepEqual(order, ["apply:1:impl_review_fix_step_writing", "open:9", "queued:9"]);
});

test("startInChat: 直すボタンで fix-chat が失敗したときはエラーをそのまま投げ、画面を確認の状態のまま保てるようにする", async () => {
  const calls = stubFetch(() => Response.json({ error: "送信に失敗しました" }, { status: 409 }));
  const confirming = makeTaskSummary(12, { state: "impl_review_checking" });
  await assert.rejects(startInChat(1, confirming, startButtonOf("impl_review_checking", "review_fix")!, makeChat(7), "修正", HERE), /送信に失敗しました/);
  // PATCH や /messages を個別に呼ばず fix-chat だけ（状態を移すのはコア）
  assert.deepEqual(calls.map((c) => `${c.method}:${c.url}`), ["POST:/api/projects/1/tasks/12/fix-chat"]);

  let touched = false;
  const touch = () => {
    touched = true;
  };
  await assert.rejects(fixInExistingChat(1, 12, 7, "spec_fix", "修正", { applyDetail: touch, showChat: touch, notifyQueued: touch }), /送信に失敗しました/);
  assert.equal(touched, false);
});

test("startInChat: ［実行する］は新しいワークツリーへ移したあとのチャットを取り直し、start-chat だけを呼ぶ（移す・作業場所の記録・送るのはコア）", async () => {
  const beforeChat = makeChat(15, { worktree_path: null });
  const movedChat = makeChat(15, { worktree_path: "/repo-wt-new", branch: "task/0012-a" });
  const updatedDetail = makeTaskDetail(12, {
    task: makeTaskSummary(12, { state: "impl_step_writing", worker_chat_id: 15 }),
    impl_workplace: { kind: "worktree", worktree_path: "/repo-wt-new", branch: "task/0012-a", recorded: true },
  });
  const calls = stubFetch((url) => {
    if (url.startsWith("/api/chats/15?limit=1")) {
      return Response.json({ chat: movedChat, events: [], has_earlier: false, after_missing: false, approvals: [], live: { running: false }, streaming_text: null, streaming_length: 0 });
    }
    if (url === "/api/projects/1/tasks/12/start-chat") return Response.json({ result: "sent", chat: movedChat, detail: updatedDetail });
    throw new Error(`unexpected fetch: ${url}`);
  });

  const moved: WorkplaceChoice[] = [];
  const opened: number[] = [];
  const applied: string[] = [];
  const ok = await startInChat(1, makeTaskSummary(12, { state: "impl_waiting" }), startButtonOf("impl_waiting", "execute")!, beforeChat, "実装を進めて", { newWorktree: { branch: "task/0012-a", base: { kind: "branch", ref: "refs/heads/task/0011" } }, worktreePath: null }, {
    effects: {
      moveWorkplace: async (_chat, place) => moved.push(place) > 0,
      applyDetail: (_pid, detail) => applied.push(detail.task.state),
      showChat: (c) => opened.push(c.id),
      notifyQueued: () => undefined,
    },
  });
  assert.equal(ok, true);
  assert.deepEqual(moved, [{ kind: "new", branch: "task/0012-a", base: { kind: "branch", ref: "refs/heads/task/0011" } }]);
  assert.deepEqual(
    calls.map((c) => `${c.method ?? "GET"}:${c.url}`),
    ["GET:/api/chats/15?limit=1", "POST:/api/projects/1/tasks/12/start-chat"],
  );
  assert.deepEqual(calls[1]?.body, { chat_id: 15, text: "実装を進めて", kind: "execute" });
  assert.deepEqual(applied, ["impl_step_writing"]);
  assert.deepEqual(opened, [15]);
});

test("startInChat: ［実装後レビューを頼む］と実装後レビュー中の［続ける］は PATCH や /messages を使わず review-chat だけを呼び（移すのはコア）、queued なら知らせる", async () => {
  const chat = makeChat(9);
  const nextDetail = makeTaskDetail(12, { task: makeTaskSummary(12, { state: "impl_reviewing" }) });
  const calls = stubFetch(() => Response.json({ result: "queued", chat, detail: nextDetail }));
  const notified: number[] = [];
  const effects = { applyDetail: () => undefined, showChat: () => undefined, notifyQueued: (c: { id: number }) => notified.push(c.id) };
  assert.equal(await startInChat(1, makeTaskSummary(12, { state: "impl_review_waiting" }), startButtonOf("impl_review_waiting", "review")!, chat, "レビューしてください", HERE, { effects }), true);
  assert.equal(await startInChat(1, nextDetail.task, startButtonOf("impl_reviewing", "review")!, chat, "続けて", HERE, { effects }), true);
  assert.deepEqual(calls, [
    { method: "POST", url: "/api/projects/1/tasks/12/review-chat", body: { chat_id: 9, text: "レビューしてください" } },
    { method: "POST", url: "/api/projects/1/tasks/12/review-chat", body: { chat_id: 9, text: "続けて" } },
  ]);
  assert.deepEqual(notified, [9, 9]);
});

test("startInChat: ［仕様レビュー開始］と仕様レビュー中の［続ける］は start-chat だけを呼び、送信待ちに入ったら知らせる。断られたらエラーを投げて画面を書き換えない", async () => {
  const chat = makeChat(40);
  const moved = makeTaskDetail(12, { task: makeTaskSummary(12, { state: "spec_reviewing" }) });
  const calls = stubFetch(() => Response.json({ result: "queued", chat, detail: moved }));
  const order: string[] = [];
  const effects = { applyDetail: () => order.push("apply"), showChat: () => order.push("open"), notifyQueued: () => order.push("queued") };
  await startInChat(1, makeTaskSummary(12, { state: "spec_writing" }), startButtonOf("spec_writing", "spec_review")!, chat, "仕様を見て", HERE, { effects });
  await startInChat(1, moved.task, startButtonOf("spec_reviewing", "spec_review")!, chat, "続けて", HERE, { effects });
  assert.deepEqual(calls, [
    { method: "POST", url: "/api/projects/1/tasks/12/start-chat", body: { chat_id: 40, text: "仕様を見て", kind: "spec_review" } },
    { method: "POST", url: "/api/projects/1/tasks/12/start-chat", body: { chat_id: 40, text: "続けて", kind: "spec_review" } },
  ]);
  assert.deepEqual(order, ["apply", "open", "queued", "apply", "open", "queued"]);

  // ロック中の［続ける］はコアが 409 で断る（文はそのまま投げ、画面は書き換えない）
  stubFetch(() => Response.json({ error: "チャット「作業」で AI が作業中です。止めてから頼めます" }, { status: 409 }));
  order.length = 0;
  await assert.rejects(startInChat(1, moved.task, startButtonOf("spec_reviewing", "spec_review")!, chat, "続けて", HERE, { effects }), /止めてから頼めます/);
  assert.deepEqual(order, []);
});

test("startInNewChat: 押したボタンの種類を載せる。checkBusy が false なら本体かつ Git の作業場所があっても作業中の確かめを出さない", async () => {
  const chat = makeChat(21);
  const detail = makeTaskDetail(12, { task: makeTaskSummary(12, { state: "impl_reviewing" }) });
  const calls = stubFetch(() => Response.json({ chat, detail }));
  let busyChecked = false;
  const ok = await startInNewChat(
    1,
    makeTaskSummary(12, { state: "impl_review_waiting" }),
    "review",
    "本体でレビュー",
    { newWorktree: null, worktreePath: null },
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
  assert.deepEqual(calls, [{ method: "POST", url: "/api/projects/1/tasks/12/new-chat", body: { text: "本体でレビュー", kind: "review" } }]);
});

test("startInNewChat & startInChat: provider と options（モデル・推論の深さ・ファストモード）を全送信経路へ渡す", async () => {
  const chat = makeChat(30, { status: "completed", model: "sonnet", effort: null, fast_mode: false });
  const detail = makeTaskDetail(12, { task: makeTaskSummary(12, { state: "impl_waiting" }) });
  const reviewDetail = makeTaskDetail(12, { task: makeTaskSummary(12, { state: "impl_review_waiting" }) });
  const calls = stubFetch((url) => {
    if (url.endsWith("/review-chat")) return Response.json({ result: "started", chat, detail: reviewDetail });
    if (url.endsWith("/fix-chat") || url.endsWith("/start-chat")) return Response.json({ result: "queued", chat, detail });
    return Response.json({ chat, detail });
  });
  const fx = {
    applyDetail: () => undefined,
    invalidateWorktrees: () => undefined,
    registerChat: () => undefined,
    showChat: () => undefined,
    notifyQueued: () => undefined,
    moveWorkplace: async () => true,
  };
  const opts = { model: "opus", effort: "high" as const, fast_mode: true };

  // 1. new-chat
  await startInNewChat(1, detail.task, "execute", "新規実行", { newWorktree: null, worktreePath: null }, { hasGitWorkplace: false, initialBranch: "task/0012" }, { provider: "codex", options: opts, effects: fx });
  // 2. review-chat
  await startInChat(1, reviewDetail.task, startButtonOf("impl_review_waiting", "review")!, chat, "レビュー", HERE, { options: opts, effects: fx });
  // 3. fix-chat
  await startInChat(1, makeTaskSummary(12, { state: "impl_review_checking" }), startButtonOf("impl_review_checking", "review_fix")!, chat, "指摘修正", HERE, { options: opts, effects: fx });
  // 4. start-chat（実装中の［続ける］。実装の作業場所の記録はコアがする）
  await startInChat(1, makeTaskSummary(12, { state: "implementing" }), startButtonOf("implementing", "continue")!, chat, "続ける", HERE, { options: opts, effects: fx });

  assert.deepEqual(
    calls.map(({ url, body }) => ({ url, body })),
    [
      { url: "/api/projects/1/tasks/12/new-chat", body: { text: "新規実行", kind: "execute", provider: "codex", options: opts } },
      { url: "/api/projects/1/tasks/12/review-chat", body: { chat_id: 30, text: "レビュー", options: opts } },
      { url: "/api/projects/1/tasks/12/fix-chat", body: { chat_id: 30, text: "指摘修正", kind: "review_fix", options: opts } },
      { url: "/api/projects/1/tasks/12/start-chat", body: { chat_id: 30, text: "続ける", kind: "continue", options: opts } },
    ],
  );
});

test("setImplWorkplaceHere: 確かめてから PUT impl-workplace で記録を書き換えて画面に入れ、やめたら何も呼ばない", async () => {
  const detail = makeTaskDetail(12, { impl_workplace: { kind: "worktree", worktree_path: "/repo-wt-a", branch: "feat/a", recorded: true } });
  const calls = stubFetch(() => Response.json(detail));
  const asked: { title: string; message?: string; confirmLabel?: string }[] = [];
  const applied: number[] = [];
  const fx = (answer: unknown) => ({
    ask: async (o: { title: string; message?: string; confirmLabel?: string }) => {
      asked.push({ title: o.title, message: o.message, confirmLabel: o.confirmLabel });
      return answer;
    },
    applyDetail: (projectId: number, d: { task: { number: number } }) => applied.push(projectId * 100 + d.task.number),
  });

  assert.equal(await setImplWorkplaceHere(1, 12, { kind: "worktree", worktree_path: "/repo-wt-a" }, "a · feat/a", fx(null)), false);
  assert.deepEqual(calls, []);
  assert.deepEqual(applied, []);

  assert.equal(await setImplWorkplaceHere(1, 12, { kind: "worktree", worktree_path: "/repo-wt-a" }, "a · feat/a", fx({ checked: [], selected: "" })), true);
  assert.deepEqual(asked.at(-1), {
    title: "実装の作業場所を書き換えますか？",
    message: "実装の作業場所の記録を「a · feat/a」にします。実装後レビューは、この作業場所のチャットに頼めるようになります。",
    confirmLabel: "書き換える",
  });
  assert.deepEqual(calls, [{ method: "PUT", url: "/api/projects/1/tasks/12/impl-workplace", body: { kind: "worktree", worktree_path: "/repo-wt-a" } }]);
  assert.deepEqual(applied, [112]);
});

test("前に実装したワークツリーで始める: いまあるチャットは移してから送り、やめたら送らない。新しいチャットは［実行する］のときだけ作業中のチャットを確かめる", async () => {
  const task = makeTaskSummary(12, { state: "impl_waiting" });
  const chat = makeChat(15);
  const calls = stubFetch((url) =>
    url.startsWith("/api/chats/15") ? Response.json({ chat, events: [], has_earlier: false, after_missing: false, approvals: [], live: { running: false }, streaming_text: null, streaming_length: 0 }) : Response.json({ result: "sent", chat, detail: makeTaskDetail(12) }),
  );
  const at = { newWorktree: null, worktreePath: "/wt/run" };
  const order: string[] = [];
  let ok = false;
  const effects = {
    moveWorkplace: async (_chat: unknown, place: WorkplaceChoice, label: string | undefined) => {
      order.push(`move:${place.kind === "existing" ? place.path : place.kind}:${label}`);
      return ok;
    },
    confirmBusy: async (_projectId: number, path: string) => {
      order.push(`busy:${path}`);
      return ok;
    },
    checkBusy: async () => {
      throw new Error("本体の確かめは出さない");
    },
    applyDetail: () => undefined,
    invalidateWorktrees: () => undefined,
    registerChat: () => undefined,
    showChat: () => undefined,
    notifyQueued: () => undefined,
  };
  const inChat = () => startInChat(1, task, { kind: "execute" }, chat, "実行して", at, { worktreeLabel: "run · task/0012", effects });
  const inNew = (opts: { confirmWorktree?: boolean }) => startInNewChat(1, task, "execute", "実行して", at, { hasGitWorkplace: true, initialBranch: "task/0012" }, { ...opts, effects });

  // やめたら、何も送らない
  assert.equal(await inChat(), false);
  assert.equal(await inNew({ confirmWorktree: true }), false);
  assert.deepEqual(order, ["move:/wt/run:run · task/0012", "busy:/wt/run"]);
  assert.equal(calls.length, 0);

  ok = true;
  assert.equal(await inChat(), true);
  assert.equal(await inNew({ confirmWorktree: true }), true);
  assert.deepEqual(calls.map((c) => c.url), ["/api/chats/15?limit=1", "/api/projects/1/tasks/12/start-chat", "/api/projects/1/tasks/12/new-chat"]);
  assert.deepEqual(calls.at(-1)?.body, { text: "実行して", kind: "execute", worktree_path: "/wt/run" });

  // 直し・続き（confirmWorktree なし）は聞かない
  order.length = 0;
  assert.equal(await inNew({}), true);
  assert.deepEqual(order, []);
});

test("startInNewChat: 新しいワークツリーで始めるなら、名前と選んだ元を一緒に送る（作業中の確かめで替えたときも、そこで選んだ元）", async () => {
  const calls = stubFetch(() => Response.json({ chat: makeChat(21), detail: makeTaskDetail(12) }));
  const base = { kind: "branch", ref: "refs/heads/task/0011" } as const;
  const none = () => undefined;
  const effects = { checkBusy: async () => ({ branch: "task/0012-b", base }), applyDetail: none, invalidateWorktrees: none, registerChat: none, showChat: none };
  const start = (newWorktree: { branch: string; base: typeof base } | null) =>
    startInNewChat(1, makeTaskSummary(12, { state: "impl_waiting" }), "execute", "実行して", { newWorktree, worktreePath: null }, { hasGitWorkplace: true, initialBranch: "task/0012" }, { effects });
  await start({ branch: "task/0012", base });
  await start(null);
  assert.deepEqual(
    calls.map((c) => c.body),
    ["task/0012", "task/0012-b"].map((branch) => ({ text: "実行して", kind: "execute", new_worktree_branch: branch, new_worktree_base: base })),
  );
});
