// 頼むボタンで頼むときに呼ぶ API の道（新しいチャット・直すボタンの fix-chat・実装後レビューの review-chat・ほかは PATCH してから送る）と、本文に載せるもの。
// ［実装の作業場所をここにする］の確かめと PUT impl-workplace
import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { startButtonOf } from "@shared/tasks/startButtons";
import { makeTaskDetail, makeTaskSummary } from "@shared/tasks/testing";
import { fixInExistingChat, setImplWorkplaceHere, startInChat, startInNewChat, type FixChatEffects } from "./startTask";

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
  await assert.rejects(startInChat(1, confirming, startButtonOf("impl_review_checking", "review_fix")!, makeChat(7), "修正", null), /送信に失敗しました/);
  // PATCH や /messages を個別に呼ばず fix-chat だけ（状態を移すのはコア）
  assert.deepEqual(calls.map((c) => `${c.method}:${c.url}`), ["POST:/api/projects/1/tasks/12/fix-chat"]);

  let touched = false;
  const touch = () => {
    touched = true;
  };
  await assert.rejects(fixInExistingChat(1, 12, 7, "spec_fix", "修正", { applyDetail: touch, showChat: touch, notifyQueued: touch }), /送信に失敗しました/);
  assert.equal(touched, false);
});

test("startInChat: ［実行する］は新しいワークツリーへ移したあとのチャットを取り直し、実装ステップ作成へ移して（via: start）その作業場所を実装の作業場所に記録してから送る", async () => {
  const beforeChat = makeChat(15, { worktree_path: null });
  const movedChat = makeChat(15, { worktree_path: "/repo-wt-new", branch: "task/0012-a" });
  const updatedDetail = makeTaskDetail(12, {
    task: makeTaskSummary(12, { state: "impl_step_writing" }),
    impl_workplace: { kind: "worktree", worktree_path: "/repo-wt-new", branch: "task/0012-a", recorded: true },
  });
  const calls = stubFetch((url) => {
    if (url.startsWith("/api/chats/15?limit=1")) {
      return Response.json({ chat: movedChat, events: [], has_earlier: false, after_missing: false, approvals: [], live: { running: false }, streaming_text: null, streaming_length: 0 });
    }
    if (url === "/api/projects/1/tasks/12") return Response.json(updatedDetail);
    if (url === "/api/chats/15/messages") return Response.json({ result: "started", chat: movedChat });
    throw new Error(`unexpected fetch: ${url}`);
  });

  const opened: number[] = [];
  const applied: string[] = [];
  const ok = await startInChat(1, makeTaskSummary(12, { state: "impl_waiting" }), startButtonOf("impl_waiting", "execute")!, beforeChat, "実装を進めて", "task/0012-a", {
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
    body: { state: "impl_step_writing", via: "start", impl_workplace: { kind: "worktree", worktree_path: "/repo-wt-new" } },
  });
  assert.equal(calls[2]?.url, "/api/chats/15/messages");
  assert.deepEqual(applied, ["impl_step_writing"]);
  assert.deepEqual(opened, [15]);
});

test("startInChat: ［実装後レビューを頼む］と実装後レビュー中の［続ける］は PATCH や /messages を使わず review-chat だけを呼び（移すのはコア）、queued なら知らせる", async () => {
  const chat = makeChat(9);
  const nextDetail = makeTaskDetail(12, { task: makeTaskSummary(12, { state: "impl_reviewing" }) });
  const calls = stubFetch(() => Response.json({ result: "queued", chat, detail: nextDetail }));
  const notified: number[] = [];
  const effects = { applyDetail: () => undefined, showChat: () => undefined, notifyQueued: (c: { id: number }) => notified.push(c.id) };
  assert.equal(await startInChat(1, makeTaskSummary(12, { state: "impl_review_waiting" }), startButtonOf("impl_review_waiting", "review")!, chat, "レビューしてください", null, { effects }), true);
  assert.equal(await startInChat(1, nextDetail.task, startButtonOf("impl_reviewing", "review")!, chat, "続けて", null, { effects }), true);
  assert.deepEqual(calls, [
    { method: "POST", url: "/api/projects/1/tasks/12/review-chat", body: { chat_id: 9, text: "レビューしてください" } },
    { method: "POST", url: "/api/projects/1/tasks/12/review-chat", body: { chat_id: 9, text: "続けて" } },
  ]);
  assert.deepEqual(notified, [9, 9]);
});

test("startInChat: 仕様側のボタンは実装の作業場所を書かない。［仕様レビュー開始］は仕様レビュー中へ移してから送り、仕様レビュー中の［続ける］は移さずに送る", async () => {
  const chat = makeChat(40);
  const moved = makeTaskDetail(12, { task: makeTaskSummary(12, { state: "spec_reviewing" }) });
  const calls = stubFetch((url) => (url.endsWith("/messages") ? Response.json({ result: "started", chat }) : Response.json(moved)));
  const effects = { applyDetail: () => undefined, showChat: () => undefined, notifyQueued: () => undefined };
  await startInChat(1, makeTaskSummary(12, { state: "spec_writing" }), startButtonOf("spec_writing", "spec_review")!, chat, "仕様を見て", null, { effects });
  await startInChat(1, moved.task, startButtonOf("spec_reviewing", "spec_review")!, chat, "続けて", null, { effects });
  assert.deepEqual(calls, [
    { method: "PATCH", url: "/api/projects/1/tasks/12", body: { state: "spec_reviewing", via: "start" } },
    { method: "POST", url: "/api/chats/40/messages", body: { text: "仕様を見て", options: {}, attachments: [], when: "later" } },
    { method: "POST", url: "/api/chats/40/messages", body: { text: "続けて", options: {}, attachments: [], when: "later" } },
  ]);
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
  assert.deepEqual(calls, [{ method: "POST", url: "/api/projects/1/tasks/12/new-chat", body: { text: "本体でレビュー", kind: "review" } }]);
});

test("startInNewChat & startInChat: provider と options（モデル・推論の深さ・ファストモード）を全送信経路へ渡す", async () => {
  const chat = makeChat(30, { status: "completed", model: "sonnet", effort: null, fast_mode: false });
  const detail = makeTaskDetail(12, { task: makeTaskSummary(12, { state: "impl_waiting" }) });
  const reviewDetail = makeTaskDetail(12, { task: makeTaskSummary(12, { state: "impl_review_waiting" }) });
  const calls = stubFetch((url) => {
    if (url.endsWith("/review-chat")) return Response.json({ result: "started", chat, detail: reviewDetail });
    if (url.endsWith("/fix-chat")) return Response.json({ result: "queued", chat, detail });
    if (url.endsWith("/messages")) return Response.json({ result: "started", chat });
    if (url.startsWith("/api/projects/1/tasks/12")) return Response.json(detail);
    return Response.json({ chat, detail });
  });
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
  await startInNewChat(1, detail.task, "execute", "新規実行", { branch: null, worktreePath: null }, { hasGitWorkplace: false, initialBranch: "task/0012" }, { provider: "codex", options: opts, effects: fx });
  // 2. review-chat
  await startInChat(1, reviewDetail.task, startButtonOf("impl_review_waiting", "review")!, chat, "レビュー", null, { options: opts, effects: fx });
  // 3. fix-chat
  await startInChat(1, makeTaskSummary(12, { state: "impl_review_checking" }), startButtonOf("impl_review_checking", "review_fix")!, chat, "指摘修正", null, { options: opts, effects: fx });
  // 4. いまあるチャット（実装中の［続ける］→ 実装の作業場所を記録する PATCH + /messages）
  await startInChat(1, makeTaskSummary(12, { state: "implementing" }), startButtonOf("implementing", "continue")!, chat, "続ける", null, { options: opts, effects: fx });

  assert.deepEqual(
    calls.map(({ url, body }) => ({ url, body })),
    [
      { url: "/api/projects/1/tasks/12/new-chat", body: { text: "新規実行", kind: "execute", provider: "codex", options: opts } },
      { url: "/api/projects/1/tasks/12/review-chat", body: { chat_id: 30, text: "レビュー", options: opts } },
      { url: "/api/projects/1/tasks/12/fix-chat", body: { chat_id: 30, text: "指摘修正", kind: "review_fix", options: opts } },
      { url: "/api/projects/1/tasks/12", body: { impl_workplace: { kind: "main", worktree_path: null } } },
      { url: "/api/chats/30/messages", body: { text: "続ける", options: opts, attachments: [], when: "later" } },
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
