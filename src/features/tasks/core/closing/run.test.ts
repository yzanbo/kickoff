// 片付けの途中で起きること: ほかの操作の断り・アプリの終わり・しまえなかった・残した・完了へ移せなかった。ワークツリーを消す所だけを偽物にして、消している間に起こす。
// 本物のワークツリーで通す筋書きは src/app/core/scenarios/taskClosing.test.ts、知らせとチャットだけの片付けは routes.cleanup.test.ts
import assert from "node:assert/strict";
import { test } from "vitest";
import type { GitWorktree } from "@shared/foundation/workplace";
import { CLOSING_RUNNING_NOTE, type ClosingBody, type ClosingOutcome, type ClosingPlan, type ClosingResult } from "@shared/tasks/closing";
import type { TaskEventDetail } from "@shared/tasks/history";
import type { TaskDetail } from "@shared/tasks/types";
import { isBusy, sendAndWait, untilIdle } from "@/features/chat/core/testing";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { errorOf, setup, until, watchTools } from "@/app/core/testing/testServer";

const worktreeOf = (branch: string): GitWorktree => ({ path: `/w/${branch}`, root: `/w/${branch}`, branch, head: "a", main: false, locked: false, prunable: false, folder_missing: false });

/**
 * 完了確認のタスク 1 と、ワークツリー（branches）ごとに 1 つずつつないだチャット（ids）。片付けは、どれも消してアーカイブする。
 * warn = 消えたあとの注意・during = 1 つ目を消している間に起こすこと・checking = 片付け始めて、失うものを調べ直している間に起こすこと
 */
async function closingTask(branches: string[]) {
  const ctx = setup({ features: ["tasks"] });
  const projectId = ctx.project.id;
  const params = { projectId, number: 1 };
  gitRepo({ dir: ctx.project.repo_path });
  const list = branches.map(worktreeOf);
  const removed: string[] = [];
  let during: () => Promise<void> = async () => {};
  let checking: (() => Promise<void>) | null = null;
  let mover: string | null = null;
  let warning: string | null = null;
  ctx.tasksApi.provideWorktrees({
    list: async () => list.filter((w) => !removed.includes(w.path)),
    holdsProject: async () => false,
    usersOf: (w) => ctx.store.chats.inWorktree(projectId, w.path),
    lossOf: async (_project, w) => {
      await checking?.();
      return { tip: w.head, detached: false, changes: { ok: true, count: 0 }, unpushed: { ok: true, count: 0 }, only_here: { ok: true, count: 0 }, has_remote: false, pushed: false };
    },
    folderOf: async () => ({ folder: "present", missing_volume: null }),
    removeBranch: async () => ({ warning: null }),
    remoteTargetOf: async () => ({ target: null, crossed: null }),
    checkRemote: async () => ({ verdict: { kind: "none" }, merged_heads: [] }),
    removeRemote: async () => {},
    movingFrom: async () => mover,
    extrasOf: () => ({ compose_names: [], db_connections: [], terminals: [] }),
    remove: async (_project, w, opts) => {
      if (removed.length === 0) await during();
      removed.push(w.path);
      return { failedMoves: [], branchDeleted: opts.deleteBranch, remoteStarted: opts.remote !== null, warning };
    },
  });
  const chat = (title: string, parent?: number) =>
    ctx.store.chats.create({ project_id: projectId, provider: "claude", title, status: "completed", ...(parent === undefined ? {} : { parent_chat_id: parent }) }).id;
  assert.equal((await ctx.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "片付け" } })).status, 201);
  assert.equal((await ctx.api("PATCH /api/projects/:projectId/tasks/:number", { params, body: { state: "done_checking", via: "menu" } })).status, 200);
  const ids: number[] = [];
  for (const w of list) {
    const id = chat(`${w.branch} のチャット`);
    ctx.store.chats.write(id, { worktree_path: w.path, branch: w.branch });
    assert.equal((await ctx.api("POST /api/projects/:projectId/tasks/:number/chats", { params, body: { chat_id: id } })).status, 201);
    ids.push(id);
  }
  const detail = async () => (await ctx.api("GET /api/projects/:projectId/tasks/:number", { params })).body as TaskDetail;
  const state = async () => (await detail()).task.state;
  /** 記録に残した片付け（古い順） */
  const records = async () => (await detail()).events.map((e) => e.detail).filter((d): d is Extract<TaskEventDetail, { kind: "closing" }> => d.kind === "closing");
  /** 片付け中か（知らせのない状態では要約に出ないので、知らせを閉じるのが断られるかで見分ける） */
  const running = async () => (await ctx.api("DELETE /api/projects/:projectId/tasks/:number/cleanup-notice", { params })).status === 409;
  const close = async (body: Partial<ClosingBody> = {}) => {
    const plan = (await ctx.api("GET /api/projects/:projectId/tasks/:number/cleanup", { params, query: {} })).body as ClosingPlan;
    const picks = plan.items.flatMap((i) => i.kind !== "worktree" ? [] : ({ kind: i.kind, path: i.path, branch: i.branch, folder: i.folder, delete_branch: true, delete_remote: null, seen: i.loss, down_volumes: false, drop_db_connections: false, close_terminals: false }));
    return (await ctx.api("POST /api/projects/:projectId/tasks/:number/cleanup", { params, body: { to: "done", chat_action: "archive", picks, counted: { remotes: [], merged: [] }, window_id: null, ...body } })).body as ClosingOutcome;
  };
  const archived = (id: number) => ctx.store.chats.get(id)?.archived_at !== null;
  return { ...ctx, params, ids, removed, reserveFrom: (chat: string | null) => void (mover = chat), warn: (text: string | null) => void (warning = text), chat, state, records, running, close, archived, during: (fn: () => Promise<void>) => void (during = fn), checking: (fn: (() => Promise<void>) | null) => void (checking = fn) };
}

/** 一部ができなかった片付けの結果 */
const partial = (outcome: ClosingOutcome) => {
  if (outcome.kind !== "partial") throw new Error(`一部の失敗になっていない: ${JSON.stringify(outcome)}`);
  return outcome.result;
};

/** 片付けたチャットの数（アーカイブ・削除） */
const countsOf = ({ archived, trashed }: ClosingResult) => [archived, trashed];

test("片付けている間は、タスクの削除・チャットを外す・完了待ちを付ける・AI からの状態の移しを断る。済めば、できる", async () => {
  const t = await closingTask(["a"]);
  const tools = watchTools(t, t.mcpTools);
  await sendAndWait(t, { projectId: t.project.id, text: "頼む" });
  const servers = tools.lastTools();
  const [id] = t.ids;
  const refused: [string, number, string][] = [];
  let byAi = "";
  t.during(async () => {
    const { params } = t;
    const answers = {
      削除: await t.api("DELETE /api/projects/:projectId/tasks/:number", { params }),
      外す: await t.api("DELETE /api/projects/:projectId/tasks/:number/chats/:chatId", { params: { ...params, chatId: id } }),
      待ち: await t.api("POST /api/projects/:projectId/tasks/:number/waits", { params, body: { add: [{ number: 2, reason: null }], remove: [], reasons: [] } }),
    };
    for (const [name, res] of Object.entries(answers)) refused.push([name, res.status, errorOf(res)]);
    byAi = await tools.call("edit_task", { kind: "state", number: 1, state: "implementing" }, servers).then(() => "通った", (e: Error) => e.message);
  });
  assert.equal((await t.close()).kind, "finished");
  assert.deepEqual(refused, ["削除", "外す", "待ち"].map((name) => [name, 409, CLOSING_RUNNING_NOTE]));
  assert.ok(byAi.includes(CLOSING_RUNNING_NOTE), byAi);
  assert.equal(await t.state(), "done");
  assert.equal((await t.api("DELETE /api/projects/:projectId/tasks/:number/chats/:chatId", { params: { ...t.params, chatId: id } })).status, 200);
});

test("取消へ移す前の、失うものを調べ直している間は、頼むボタンも断る", async () => {
  const t = await closingTask(["a"]);
  const { params } = t;
  const other = t.chat("頼む先");
  assert.equal((await t.api("PATCH /api/projects/:projectId/tasks/:number", { params, body: { state: "impl_waiting", via: "menu" } })).status, 200);
  const refused: [number, string][] = [];
  t.checking(async () => {
    if (!(await t.running())) return;
    t.checking(null);
    const res = await t.api("POST /api/projects/:projectId/tasks/:number/start-chat", { params, body: { chat_id: other, text: "実装して", kind: "execute" } });
    refused.push([res.status, errorOf(res)]);
  });
  assert.equal((await t.close({ to: "cancelled" })).kind, "finished");
  assert.deepEqual([refused, await t.state()], [[[409, CLOSING_RUNNING_NOTE]], "cancelled"]);
});

test("アプリを終えるところなら、消している 1 つは終えて、次のワークツリーへは進まない（完了確認のまま残す）", async () => {
  const t = await closingTask(["a", "b"]);
  let waited = false;
  let stopping: Promise<void> | null = null;
  const seen: [number, boolean][] = [];
  t.during(async () => {
    // コアは、機能を止める前に裏の仕事を待つ（途中で止めると、消えたのに状態も結果も残らない）
    stopping = Promise.all(t.assembled.features.map((f) => f.lingering?.settle())).then(() => void (waited = true));
    await t.state();
    seen.push([t.assembled.lingeringWork(), waited]);
  });
  const result = partial(await t.close());
  await stopping;
  assert.deepEqual([seen, t.assembled.lingeringWork(), waited], [[[1, false]], 0, true]);
  assert.deepEqual([t.removed, result.removed.map((r) => r.name)], [["/w/a"], ["a"]]);
  assert.deepEqual(result.failures, [{ kind: "worktree", name: "b", reason: "アプリを終えるので、消さずに残しました" }]);
  assert.deepEqual([await t.state(), t.archived(t.ids[0])], ["done_checking", false]);
});

test("アーカイブ・削除できないチャットがあれば、その名前と理由を返し、完了にしない（ほかは片付ける）", async () => {
  for (const [chat_action, kind] of [["archive", "archive"], ["delete", "trash_chat"]] as const) {
    const t = await closingTask(["a", "b"]);
    const cleaned = (id: number) => (chat_action === "archive" ? t.archived(id) : t.store.chats.get(id) === undefined);
    // 消している間に子チャットができ、別の片付けがその子に印を付けた
    let release = () => {};
    t.during(async () => {
      release = t.runner.holdWorkplace({ roots: [], chatIds: [t.chat("子", t.ids[0])] }).release;
    });
    const result = partial(await t.close({ chat_action }));
    assert.deepEqual([countsOf(result), result.kept_chats, result.failures.map((f) => [f.kind, f.name])], [chat_action === "archive" ? [1, 0] : [0, 1], [], [[kind, "a のチャット"]]]);
    assert.deepEqual([await t.state(), cleaned(t.ids[0]), cleaned(t.ids[1])], ["done_checking", false, true]);
    release();
    assert.equal((await t.close({ chat_action })).kind, "finished");
    // やり直した分は、別の 1 行に残る
    const counts = chat_action === "archive" ? [1, 0] : [0, 1];
    assert.deepEqual(
      (await t.records()).map(({ to, result }) => [to, result.removed.map((r) => r.name), countsOf(result), result.failures.map((f) => f.kind)]),
      [
        ["done", ["a", "b"], counts, [kind]],
        ["done", [], counts, []],
      ],
    );
  }
});

test("ワークツリーを消せなければ、削除を選んでいてもチャットに触らず、完了にしない", async () => {
  const t = await closingTask(["a", "b"]);
  t.during(async () => {
    throw new Error("使用中");
  });
  const result = partial(await t.close({ chat_action: "delete" }));
  assert.deepEqual([result.failures.map((f) => f.kind), countsOf(result), await t.state()], [["worktree", "worktree"], [0, 0], "done_checking"]);
  assert.deepEqual(t.ids.map((id) => t.archived(id)), [false, false]);
});

test("間の子だけがアーカイブ済みでも、孫は先祖と一緒に 1 回だけ片付ける（削除なら、ゴミ箱の行は 1 つで、アーカイブ済みの子も入る）", async () => {
  for (const chat_action of ["archive", "delete"] as const) {
    const t = await closingTask(["a"]);
    const [top] = t.ids;
    const child = t.chat("子", top);
    const grandchild = t.chat("孫", child);
    t.store.chats.archive(child, true);
    t.store.chats.archive(grandchild, false);
    assert.deepEqual([t.archived(child), t.archived(grandchild)], [true, false]);
    assert.equal((await t.close({ chat_action })).kind, "finished");
    assert.deepEqual((await t.records()).map(({ result }) => countsOf(result)), [chat_action === "archive" ? [1, 0] : [0, 1]]);
    if (chat_action === "archive") assert.deepEqual([top, child, grandchild].map(t.archived), [true, true, true]);
    else {
      const rows = t.store.db.prepare("SELECT id, trashed_with FROM chats WHERE id IN (?, ?, ?) ORDER BY id").all(top, child, grandchild) as { trashed_with: string | null }[];
      assert.equal(rows.length, 3);
      assert.ok(rows.every((r) => r.trashed_with !== null && r.trashed_with === rows[0].trashed_with));
      assert.equal(t.store.db.prepare("SELECT count(*) AS n FROM trash_items WHERE kind = 'chat'").get()?.n, 1);
    }
  }
});

test("作業中になった子チャットの家系は、アーカイブも削除もせずに残す。完了にはせず、残した名前を返す。取消なら、取消にして名前を返す", async () => {
  for (const [to, chat_action] of [["done", "archive"], ["cancelled", "archive"], ["done", "delete"], ["cancelled", "delete"]] as const) {
    const t = await closingTask(["a"]);
    const [id] = t.ids;
    const release = t.provider.hold();
    let child = 0;
    t.during(async () => {
      child = t.chat("子", id);
      await t.runner.message(child, { text: "作業" });
      await until(() => isBusy(t, child));
    });
    const outcome = await t.close({ to, chat_action });
    if (to === "done") {
      const result = partial(outcome);
      assert.deepEqual([result.kept_chats, result.failures, await t.state()], [["a のチャット"], [], "done_checking"]);
    } else {
      assert.ok(outcome.kind === "finished", JSON.stringify(outcome));
      assert.deepEqual([outcome.kept_chats, await t.state()], [["a のチャット"], "cancelled"]);
    }
    assert.equal(t.archived(id), false);
    release();
    await untilIdle(t, child);
  }
});

test("作業中なのがアーカイブ済みの子だけなら、アーカイブはできるが、削除は子も一緒に消えるので残す", async () => {
  for (const chat_action of ["archive", "delete"] as const) {
    const t = await closingTask(["a"]);
    const [id] = t.ids;
    const release = t.provider.hold();
    let child = 0;
    t.during(async () => {
      child = t.chat("子", id);
      await t.runner.message(child, { text: "作業" });
      await until(() => isBusy(t, child));
      t.store.chats.archive(child, true);
    });
    const outcome = await t.close({ to: "cancelled", chat_action });
    assert.ok(outcome.kind === "finished", JSON.stringify(outcome));
    assert.deepEqual([outcome.kept_chats, t.archived(id)], chat_action === "archive" ? [[], true] : [["a のチャット"], false]);
    release();
    await untilIdle(t, child);
  }
});

test("見せたあとで、消すブランチを元に移る予約ができたら、何も変えずに出し直す", async () => {
  const t = await closingTask(["a"]);
  t.reserveFrom("続き");
  const outcome = await t.close();
  assert.ok(outcome.kind === "changed", JSON.stringify(outcome));
  assert.match(outcome.reason, /チャット「続き」が、ブランチ「a」を元に移る予約をしています/);
  assert.deepEqual([t.removed, outcome.plan.items.map((i) => i.kind === "worktree" && i.moving_from), await t.state(), await t.records()], [[], ["続き"], "done_checking", []]);
  t.reserveFrom(null);
  assert.equal((await t.close()).kind, "finished");
});

test("片付けは済んだのに完了へ移せなければ、済んだことと理由を返して、知らせに残す", async () => {
  const t = await closingTask(["a"]);
  // 断る道を通らずに状態が変わった（控えから戻したときなど）
  t.during(async () => void t.store.db.prepare("UPDATE tasks SET state = 'implementing' WHERE number = 1").run());
  const result = partial(await t.close());
  assert.deepEqual([result.removed.length, result.archived, result.failures.map((f) => [f.kind, f.name])], [1, 1, [["state", "完了"]]]);
  assert.equal(await t.state(), "implementing");
  assert.deepEqual((await t.records()).map((r) => r.result), [result]);
});

test("前の片付けでできなかったことが手で片付いたら、何も片付けずに完了にしても、残りがなくなったことを記録する（2 回目からは書かない）", async () => {
  const t = await closingTask(["a"]);
  let release = () => {};
  t.during(async () => {
    release = t.runner.holdWorkplace({ roots: [], chatIds: [t.chat("子", t.ids[0])] }).release;
  });
  partial(await t.close());
  release();
  assert.equal((await t.close({ chat_action: "keep", picks: [] })).kind, "finished");
  assert.deepEqual(
    (await t.records()).map(({ result }) => [result.removed.length, result.failures.length]),
    [
      [1, 1],
      [0, 0],
    ],
  );
  assert.equal((await t.api("PATCH /api/projects/:projectId/tasks/:number", { params: t.params, body: { state: "done_checking", via: "menu" } })).status, 200);
  assert.equal((await t.close({ chat_action: "keep", picks: [] })).kind, "finished");
  assert.equal((await t.records()).length, 2);
});

test("前の片付けに残りがあっても、別の回や別の行き先のものなら、何も片付けない完了では記録しない", async () => {
  for (const to of ["done", "cancelled"] as const) {
    const t = await closingTask(["a"]);
    const move = async (state: string) => assert.equal((await t.api("PATCH /api/projects/:projectId/tasks/:number", { params: t.params, body: { state, via: "menu" } as never })).status, 200);
    let release = () => {};
    t.during(async () => {
      release = t.runner.holdWorkplace({ roots: [], chatIds: [t.chat("子", t.ids[0])] }).release;
    });
    partial(await t.close({ to }));
    release();
    await move("impl_review_waiting");
    await move("done_checking");
    assert.equal((await t.close({ chat_action: "keep", picks: [] })).kind, "finished");
    assert.deepEqual((await t.records()).map((r) => [r.to, r.result.failures.length]), [[to, 1]]);
  }
});

test("消せなかったワークツリーを残すと決めて完了にしたら、終えたことを空の結果で記録する。控えを作れなかった注意だけなら、記録を足さない", async () => {
  for (const kind of ["worktree", "trash_copy"] as const) {
    const t = await closingTask(["a"]);
    t.during(async () => {
      if (kind === "worktree") throw new Error("使用中");
    });
    t.warn(kind === "trash_copy" ? "控えを作れませんでした" : null);
    assert.deepEqual(partial(await t.close({ chat_action: "keep" })).failures.map((f) => f.kind), [kind]);
    assert.equal((await t.close({ chat_action: "keep", picks: [] })).kind, "finished");
    assert.equal((await t.records()).length, kind === "worktree" ? 2 : 1);
  }
});

test("片付けが途中のエラーで止まっても、それまでに済んだことが記録に残り、片付け中のまま残らない", async () => {
  const t = await closingTask(["a"]);
  t.store.db.exec("CREATE TRIGGER refuse_mark BEFORE UPDATE OF archived_at ON chats BEGIN SELECT RAISE(ABORT, 'しまえない'); END");
  await t.close();
  assert.deepEqual([(await t.records()).map((r) => r.result.removed.length), await t.running(), await t.state()], [[1], false, "done_checking"]);
});

test("片付けの記録を書けなくても、片付けは最後まで済み、途中のまま残らない", async () => {
  const t = await closingTask(["a"]);
  t.store.db.exec("CREATE TRIGGER refuse_closing BEFORE INSERT ON task_events WHEN NEW.kind = 'closing' BEGIN SELECT RAISE(ABORT, '書けない'); END");
  assert.equal((await t.close()).kind, "finished");
  assert.deepEqual([await t.state(), await t.running(), await t.records()], ["done", false, []]);
});
