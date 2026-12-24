// API のテスト: ステップのリスト（実装 N・修正 N）。足す先と位置・完了条件・状態に入ったときにリストを作る / 使い回す / 確定する・
// いまのリスト（最後に使い始めたもの）・進みの数え方（レビュー中は観点）・控えの往復（リストを持つ前の控えの読み替えも）。共通の準備は testing/testServer.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import { currentStepList } from "@shared/tasks/steps";
import type { NewStepBody, TaskDetail, TaskMoveVia, TaskPatch } from "@shared/tasks/types";
import { sendAndWait } from "@/features/chat/core/testing";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { setup, watchTools } from "@/app/core/testing/testServer";

/** いまのリスト（画面で開くリスト・位置のない行の足す先）を「種類 番号」で */
const currentOf = (d: TaskDetail): string | null => {
  const list = currentStepList(d.step_lists);
  return list && `${list.kind} ${list.number}`;
};

function setupLists() {
  // リストを作った時刻と、実装後レビューを終えた時刻の前後で決まることがあるので、時計は手で進める
  const clock = manualClock();
  const t = setup({ features: ["tasks"], clock });
  const projectId = t.project.id;
  const root = path.join(t.noteFake.defaultDir, t.project.name, "_tasks");
  const params = { projectId, number: 1 };
  const create = (name: string) => t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } });
  const detailOf = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body as TaskDetail;
  const detail = () => detailOf(1);
  const board = async () => (await t.api("GET /api/projects/:projectId/tasks", { params: { projectId } })).body;
  const add = (body: NewStepBody) => t.api("POST /api/projects/:projectId/tasks/:number/steps", { params, body });
  /** 足して、足したステップの ID を返す */
  const step = async (text: string, after?: number | null) => ((await add({ text, after })).body as TaskDetail).steps.find((s) => s.text === text)!.id;
  const stepPatch = (stepId: number, body: { text?: string; checked?: boolean; goal?: true }) =>
    t.api("PATCH /api/projects/:projectId/tasks/:number/steps/:stepId", { params: { ...params, stepId }, body });
  const check = (stepId: number) => stepPatch(stepId, { checked: true });
  const patch = (body: TaskPatch) => t.api("PATCH /api/projects/:projectId/tasks/:number", { params, body });
  // AI の番（青）へは頼むボタン（start）・知らせ（notice）で入る（元に戻す（undo）はレビューの中断と片付けの知らせだけ）。ほかはメニューで移す
  const move = (state: TaskState, via: TaskMoveVia = "menu") => patch({ state, via });
  // 人が足した指摘には ☑ が付くので外しておく（直す指摘は、修正を始める前に select で ☑ を付ける）
  const selectFix = (findingId: number, selected: boolean) =>
    t.api("PATCH /api/projects/:projectId/tasks/:number/findings/:findingId", { params: { ...params, findingId }, body: { selected_for_fix: selected } });
  const finding = async (title: string) => {
    const id = ((await t.api("POST /api/projects/:projectId/tasks/:number/findings", { params, body: { title } })).body as TaskDetail).findings.find((f) => f.title === title)!.id;
    await selectFix(id, false);
    return id;
  };
  const select = (findingId: number) => selectFix(findingId, true);
  const readBackup = (folder: string) => JSON.parse(fs.readFileSync(path.join(root, folder, ".kickoff-task.json"), "utf8"));
  // 回が始まる前は確認へ移せないので、AI に観点を書かせて回を始める（チャットは初めの 1 回だけ作る）
  let chat: Promise<unknown> | null = null;
  const beginReview = async (viewpoints: { text: string; part?: string }[] = [{ text: "見る" }]) => {
    const tools = watchTools(t, t.mcpTools);
    chat ??= sendAndWait(t, { projectId, text: "レビューして" });
    await chat;
    await tools.call("edit_task", { kind: "write_viewpoints", number: 1, viewpoints });
  };
  /** リストを「種類 番号（確定・直す指摘の数）」で並べる */
  const listsOf = (d: TaskDetail) => d.step_lists.map((l) => `${l.kind} ${l.number}${l.confirmed_at === null ? "" : " 確定"}${l.finding_count === null ? "" : ` 指摘 ${l.finding_count}`}`);
  /** ステップを「リスト:文（完了条件なら *）」で並べる */
  const rows = (d: TaskDetail) =>
    d.steps.map((s) => {
      const list = d.step_lists.find((l) => l.id === s.list_id)!;
      return `${list.kind} ${list.number}:${s.text}${s.is_goal ? "*" : ""}`;
    });
  return { ...t, clock, projectId, root, params, create, detail, detailOf, board, add, step, stepPatch, check, move, finding, select, readBackup, beginReview, listsOf, rows };
}

test("並べ替えは同じリストの中だけ（ほかのリストの行を混ぜると断る）。レビュー中の進みは、その側のいまの回の観点（回が始まる前は 0）、ほかはいまのリストで数える", async () => {
  const { api, params, create, detail, board, step, check, move, rows, beginReview } = setupLists();
  await create("二つ");
  // 仕様作成で足すと、確定前の「実装 1」ができる
  const run = await step("作る");
  const head = await step("先に", null);
  assert.deepEqual(rows(await detail()), ["impl 1:先に", "impl 1:作る"]);
  const order = (ids: number[]) => api("PUT /api/projects/:projectId/tasks/:number/steps/order", { params, body: { ids } });
  assert.deepEqual(rows((await order([run, head])).body), ["impl 1:作る", "impl 1:先に"]);

  // 実装待ちは進みを出さない（書いたリストがあっても数えない）。実装中に入ると、いまのリスト（実装 1）を数える
  const progressOf = (t: { steps_total: number; steps_checked: number; steps_list: unknown }) => [t.steps_total, t.steps_checked, t.steps_list];
  await move("impl_waiting");
  assert.deepEqual(progressOf((await detail()).task), [0, 0, null]);
  await move("implementing", "start");
  assert.deepEqual(progressOf((await detail()).task), [2, 0, { kind: "impl", number: 1 }]);
  await check(run);
  await check(head);
  // チェックのあるリストは使い回さないので「実装 2」ができる。前のリストの行と混ぜては並べ替えられない
  await move("impl_step_writing", "start");
  const next = await step("次");
  assert.equal((await order([next, run])).status, 400);
  await move("implementing", "start");
  await check(next);
  await move("impl_review_waiting");
  const reviewing = (await move("impl_reviewing", "start")).body.task;
  assert.deepEqual(progressOf(reviewing), [0, 0, null]);
  await beginReview([{ text: "型" }, { text: "受け入れ", part: "spec" }]);
  const viewpointId = (await detail()).viewpoints[0]!.id;
  await api("PATCH /api/projects/:projectId/tasks/:number/viewpoints/:viewpointId", { params: { ...params, viewpointId }, body: { checked: true } });
  assert.deepEqual(
    (await board()).tasks.map((t: { steps_checked: number; steps_total: number }) => [t.steps_checked, t.steps_total]),
    [[1, 2]],
  );
  // 人の番の確認では、最後のリスト（実装 2）を数える
  assert.deepEqual(progressOf((await move("impl_review_checking")).body.task), [1, 1, { kind: "impl", number: 2 }]);
});

test("状態に入ると、リストを作る・使い回す・確定する（移し方によらない）。チェックがあれば次の番号、修正中に直接入ると終えたレビューのあとの修正の続き", async () => {
  const { api, params, clock, create, detail, step, check, move, finding, select, beginReview, listsOf, rows } = setupLists();
  await create("リスト");
  const a = await step("a");
  // 実装ステップ作成に入っても、チェックのない「実装 1」はそのまま使う
  await move("impl_step_writing", "start");
  await step("b");
  assert.deepEqual(listsOf(await detail()), ["impl 1"]);
  // 実装中に入ると確定し、完了条件の行がなければいちばん下の行に付ける
  assert.deepEqual(rows((await move("implementing", "start")).body), ["impl 1:a", "impl 1:b*"]);
  assert.deepEqual(listsOf(await detail()), ["impl 1 確定"]);
  // チェックのあるリストは使い回さず、次の番号を作る（知らせのボタンで入っても同じ）。位置を指定せずに足す行は、いまのリストへ
  await check(a);
  await move("impl_step_writing", "notice");
  const c = await step("c");
  assert.deepEqual(listsOf(await detail()), ["impl 1 確定", "impl 2"]);
  // 実装中に直接入っても（知らせのボタンなど）、いちばん新しい実装のリストの続き
  await move("implementing", "notice");
  assert.deepEqual(rows(await detail()), ["impl 1:a", "impl 1:b*", "impl 2:c*"]);
  await check(c);

  // 実装後レビューで指摘を 2 つ足し、1 つに ☑ を付けて修正中へ入ると「修正 1」を作って確定し、直す指摘の数を入れる
  await move("impl_review_waiting");
  await move("impl_reviewing", "start");
  await beginReview();
  const f1 = await finding("境界");
  const f2 = await finding("名前");
  await move("impl_review_checking");
  await clock.advance(1000);
  await select(f1);
  assert.equal((await move("impl_review_fixing", "start")).status, 200);
  assert.equal(listsOf(await detail()).at(-1), "fix 1 確定 指摘 1");
  const fixed = await step("直す");
  await check(fixed);
  await api("PATCH /api/projects/:projectId/tasks/:number/findings/:findingId", { params: { ...params, findingId: f1 }, body: { status: "fixed" } });
  // 終えたレビューのあとに作った修正のリストがあれば、修正中に直接入っても、その続き（行があれば完了条件を付ける）
  await move("impl_review_fixed");
  await move("impl_review_fixing", "notice");
  assert.deepEqual(listsOf(await detail()), ["impl 1 確定", "impl 2 確定", "fix 1 確定 指摘 1"]);
  assert.equal(rows(await detail()).at(-1), "fix 1:直す*");
  // 再レビューを終えたあとに直接入ると、前のレビューのための「修正 1」に混ぜず「修正 2」を作る
  await move("impl_review_fixed");
  await move("impl_reviewing", "start");
  await beginReview();
  await clock.advance(1000);
  await move("impl_review_checking");
  await clock.advance(1000);
  await select(f2);
  await move("impl_review_fixing", "start");
  assert.equal(listsOf(await detail()).at(-1), "fix 2 確定 指摘 1");
  // 修正ステップ作成へ入っても、チェックのない「修正 2」はそのまま使う。チェックが付けば「修正 3」を作る
  await move("impl_review_fix_step_writing", "start");
  assert.equal((await detail()).step_lists.length, 4);
  await check(await step("名前を直す"));
  await move("impl_review_checking");
  await move("impl_review_fix_step_writing", "start");
  assert.deepEqual(listsOf(await detail()).slice(3), ["fix 2 確定 指摘 1", "fix 3 指摘 1"]);
  // 修正ステップ作成から修正中へ入ると、いちばん新しい修正のリストで作業する
  await step("確かめる");
  await move("impl_review_fixing", "start");
  assert.deepEqual(listsOf(await detail()).at(-1), "fix 3 確定 指摘 1");
  assert.equal(rows(await detail()).at(-1), "fix 3:確かめる*");
  // 仕様の側の状態ではリストを作らない
  await move("spec_writing");
  await move("spec_reviewing", "start");
  assert.equal((await detail()).step_lists.length, 5);
});

test("いまのリストは最後に使い始めたもの: 修正 1 のあとに AI が実装中へ直に入ると実装 1 の続きになり、位置のない add_step は実装 1 の完了条件の上へ。開くリスト・進みも実装 1", async () => {
  const t = setupLists();
  const { clock, projectId, create, detail, step, check, move, finding, select, beginReview, listsOf, rows } = t;
  await create("続き");
  const made = await step("作る");
  await move("impl_waiting");
  await move("implementing", "start");
  await check(made);
  await move("impl_review_waiting");
  await move("impl_reviewing", "start");
  await beginReview();
  const f = await finding("境界");
  await move("impl_review_checking");
  await clock.advance(1000);
  await select(f);
  await move("impl_review_fixing", "start");
  await step("直す");
  assert.equal(currentOf(await detail()), "fix 1");
  // 利用者がチャットで「実装の続きをして」と頼み、AI が edit_task の state で実装中へ直に入る
  await clock.advance(1000);
  const tools = watchTools(t, t.mcpTools);
  await sendAndWait(t, { projectId, text: "実装の続きをして" });
  await tools.call("edit_task", { kind: "state", number: 1, state: "implementing" });
  assert.match(await tools.call("edit_task", { kind: "add_step", number: 1, text: "続ける" }), /の「実装 1」にステップ「続ける」/);
  const d = await detail();
  assert.deepEqual(listsOf(d), ["impl 1 確定", "fix 1 確定 指摘 1"]);
  assert.deepEqual(rows(d), ["impl 1:続ける", "impl 1:作る*", "fix 1:直す"]);
  assert.equal(currentOf(d), "impl 1");
  assert.deepEqual([d.task.state, d.task.steps_checked, d.task.steps_total], ["implementing", 1, 2]);
});

test("ステップ作成（［実行する］の道）は、後に修正のリストがあっても、チェックのない実装のリストを使い回して、いまのリストにする", async () => {
  const { clock, create, detail, step, move, finding, select, beginReview, listsOf, rows } = setupLists();
  await create("やり直し");
  await step("作る");
  await move("impl_review_waiting");
  await move("impl_reviewing", "start");
  await beginReview();
  const f = await finding("境界");
  await move("impl_review_checking");
  await clock.advance(1000);
  await select(f);
  await move("impl_review_fixing", "start");
  await step("直す");
  await move("impl_waiting");
  await clock.advance(1000);
  await move("impl_step_writing", "start");
  await step("足す");
  const d = await detail();
  assert.deepEqual(listsOf(d), ["impl 1", "fix 1 確定 指摘 1"]);
  assert.equal(currentOf(d), "impl 1");
  assert.deepEqual(rows(d), ["impl 1:作る", "fix 1:直す", "impl 1:足す"]);
  assert.deepEqual([d.task.steps_checked, d.task.steps_total], [0, 2]);
});

test("足す位置と完了条件: 位置を指定しない行は完了条件の行の上、goal で足すといちばん下に入って完了条件が移る。付け替えは並びを変えず、チェック済みの行にもできる。前のリストにも足せる", async () => {
  const { create, detail, add, step, stepPatch, check, move, rows } = setupLists();
  await create("完了条件");
  const a = await step("a");
  assert.equal((await add({ text: "動く", goal: true })).status, 201);
  const goal = (await detail()).steps.find((s) => s.is_goal)!.id;
  await step("b");
  assert.deepEqual(rows(await detail()), ["impl 1:a", "impl 1:b", "impl 1:動く*"]);
  // 完了条件にする行は、位置を指定して足せない
  assert.equal((await add({ text: "x", goal: true, after: a })).status, 400);
  // 付け替えは並びを変えない。チェック済みの行にも付けられる（文もチェックも変えないため）
  await check(a);
  assert.deepEqual(rows((await stepPatch(a, { goal: true })).body), ["impl 1:a*", "impl 1:b", "impl 1:動く"]);
  assert.deepEqual(rows((await stepPatch(goal, { goal: true })).body), ["impl 1:a", "impl 1:b", "impl 1:動く*"]);
  assert.deepEqual(
    (await detail()).events.flatMap((e) => (e.detail.kind === "step_goal" ? [`${e.actor}:${e.detail.text}`] : [])),
    ["user:動く", "user:a", "user:動く"],
  );
  // 次のリストができても、前のリストの欄から（list_id）・前のリストの行の後ろへ（after）足せる。足す先と合わない組は断る
  await move("impl_step_writing", "start");
  const first = (await detail()).step_lists.at(0)!.id;
  const c = await step("c");
  assert.equal((await add({ text: "d", list_id: first })).status, 201);
  assert.equal((await add({ text: "e", after: goal })).status, 201);
  assert.equal((await add({ text: "x", after: c, list_id: first })).status, 400);
  assert.equal((await add({ text: "x", list_id: 9999 })).status, 404);
  assert.deepEqual(rows(await detail()), ["impl 1:a", "impl 1:b", "impl 1:d", "impl 1:動く*", "impl 1:e", "impl 2:c"]);
});

test("控えの往復: リスト（いまのリストにした時刻も）とステップのリスト・完了条件を書いた控えは、そのまま戻す（時刻のないリストは作った時刻）。取り込み待ちの進みは、いまのリストで数える", async () => {
  const { api, projectId, root, board, detail, listsOf, rows, readBackup } = setupLists();
  const at = "2026-11-01T00:00:00.000Z";
  const backup = {
    kind: "kickoff-task",
    version: 1,
    number: 1,
    name: "直した",
    state: "implementing",
    state_changed_at: "2026-11-04T00:00:00.000Z",
    cancel_reason: null,
    step_lists: [
      // 修正 1 のあとに実装 1 の続きを始めた（いまのリストにした時刻が修正 1 より後）
      { kind: "impl", number: 1, finding_count: null, created_at: at, used_at: "2026-11-04T00:00:00.000Z", confirmed_at: at },
      { kind: "fix", number: 1, finding_count: 2, created_at: "2026-11-02T00:00:00.000Z", confirmed_at: "2026-11-03T00:00:00.000Z" },
    ],
    steps: [
      { text: "作る", list: 0, goal: true, checked_at: at, checked_by: "ai" },
      { text: "観点", kind: "review", checked_at: at, checked_by: "ai" },
      { text: "直す", list: 1, checked_at: "2026-11-03T00:00:00.000Z", checked_by: "ai" },
      { text: "確かめる", list: 1, goal: true, checked_at: null, checked_by: null },
    ],
    refs: [],
    history: [],
  };
  fs.mkdirSync(path.join(root, "0001_直した"), { recursive: true });
  fs.writeFileSync(path.join(root, "0001_直した", ".kickoff-task.json"), JSON.stringify(backup));
  assert.deepEqual((await board()).pending.map((p: { backup: unknown }) => p.backup), [{ state: "implementing", steps_total: 1, steps_checked: 1 }]);
  await api("POST /api/projects/:projectId/task-imports", { params: { projectId }, body: { folders: ["0001_直した"] } });
  const d = await detail();
  assert.deepEqual(listsOf(d), ["impl 1 確定", "fix 1 確定 指摘 2"]);
  assert.deepEqual(rows(d), ["impl 1:作る*", "fix 1:直す", "fix 1:確かめる*"]);
  // リストを持つ控えに残るレビューの観点の行は、移行と同じく、その回の実装後レビューの観点にする（記録がなければ完了で指摘 0 件の記録を足す）
  assert.deepEqual(
    [d.reviews.map((r) => [r.side, r.review_number, r.status, r.finding_count]), d.viewpoints.map((v) => [v.part, v.text, v.checked_by])],
    [[["impl", 1, "completed", 0]], [["code", "観点", "ai"]]],
  );
  const used = ["2026-11-04T00:00:00.000Z", "2026-11-02T00:00:00.000Z"];
  assert.deepEqual(d.step_lists.map((l) => l.used_at), used);
  assert.deepEqual([currentOf(d), d.task.state, d.task.steps_total, d.task.steps_checked], ["impl 1", "implementing", 1, 1]);
  assert.deepEqual(readBackup("0001_直した").step_lists.map((l: { used_at: string }) => l.used_at), used);
});

test("リストを持つ前の控え（回ごと）は、移行と同じ決まりで読む: ステップのない回は飛ばして詰め、前の回はいちばん早いチェックで確定、いまの回は仕様作成なら確定前", async () => {
  const { api, projectId, root, board, detailOf, listsOf, rows } = setupLists();
  const legacy = (number: number, name: string, patch: Record<string, unknown>) => {
    const folder = `000${number}_${name}`;
    const backup = { kind: "kickoff-task", version: 1, number, name, state_changed_at: "2026-11-05T00:00:00.000Z", cancel_reason: null, refs: [], history: [], ...patch };
    fs.mkdirSync(path.join(root, folder), { recursive: true });
    fs.writeFileSync(path.join(root, folder, ".kickoff-task.json"), JSON.stringify(backup));
    return folder;
  };
  const reviewing = legacy(1, "直した", {
    state: "reviewing",
    steps_confirmed_at: "2026-11-04T00:00:00.000Z",
    round: 3,
    steps: [
      { text: "前の実行", round: 1, kind: "run", checked_at: "2026-11-02T00:00:00.000Z", checked_by: "ai" },
      { text: "先の実行", round: 1, kind: "run", checked_at: "2026-11-01T00:00:00.000Z", checked_by: "user" },
      { text: "見た", round: 2, kind: "review", checked_at: null, checked_by: null },
      { text: "直す", round: 3, kind: "run", checked_at: "2026-11-04T00:00:00.000Z", checked_by: "ai" },
      { text: "確かめる", round: 3, kind: "run", checked_at: null, checked_by: null },
      { text: "観点", round: 3, kind: "review", checked_at: null, checked_by: null },
    ],
  });
  const writing = legacy(2, "下書き", { state: "spec_writing", steps_confirmed_at: "2026-11-01T00:00:00.000Z", steps: [{ text: "下書き", checked_at: null, checked_by: null }] });
  // 実装後レビュー中の進みは、いまの回のレビューの観点。仕様作成は一覧の行と同じく進みを出さない（行があっても 0）
  assert.deepEqual(
    (await board()).pending.map((p: { backup: unknown }) => p.backup),
    [
      { state: "impl_reviewing", steps_total: 1, steps_checked: 0 },
      { state: "spec_writing", steps_total: 0, steps_checked: 0 },
    ],
  );
  await api("POST /api/projects/:projectId/task-imports", { params: { projectId }, body: { folders: [reviewing, writing] } });
  const d = await detailOf(1);
  assert.deepEqual(
    d.step_lists.map((l) => [l.kind, l.number, l.confirmed_at]),
    [
      ["impl", 1, "2026-11-01T00:00:00.000Z"],
      ["impl", 2, "2026-11-04T00:00:00.000Z"],
    ],
  );
  assert.deepEqual(rows(d), ["impl 1:前の実行", "impl 1:先の実行*", "impl 2:直す", "impl 2:確かめる*"]);
  // 回ごとの観点は、その回の最後の実装後レビューへ。いまの回は実装後レビュー中なので進行中の記録、記録のない前の回は完了の記録を足す
  const numberOf = (reviewId: number) => d.reviews.find((r) => r.id === reviewId)?.review_number;
  assert.deepEqual(
    d.reviews.map((r) => [r.review_number, r.status]),
    [
      [1, "in_progress"],
      [2, "completed"],
    ],
  );
  assert.deepEqual(d.viewpoints.map((v) => `${numberOf(v.review_id)}:${v.text}`).sort(), ["1:観点", "2:見た"]);
  assert.deepEqual([d.task.state, d.task.review_started, d.task.steps_total], ["impl_reviewing", true, 1]);
  // 仕様作成の下書きは、確定の記録があっても確定前のリスト
  assert.deepEqual(listsOf(await detailOf(2)), ["impl 1"]);
});

test("修正のリストのない古い修正中（控え）は、いまのリストの実装 N を修正中の進みに数えない（取り込み待ちの行も取り込んだ後も 0。全部済んだ知らせを出さないため）", async () => {
  const { api, projectId, root, board, detail } = setupLists();
  const at = "2026-11-02T00:00:00.000Z";
  const backup = { kind: "kickoff-task", version: 1, number: 1, name: "直している", state: "review_fixing", state_changed_at: at, cancel_reason: null, refs: [], history: [] };
  const steps = [{ text: "作った", round: 1, kind: "run", checked_at: at, checked_by: "ai" }];
  fs.mkdirSync(path.join(root, "0001_直している"), { recursive: true });
  fs.writeFileSync(path.join(root, "0001_直している", ".kickoff-task.json"), JSON.stringify({ ...backup, steps_confirmed_at: at, round: 1, steps }));
  assert.deepEqual((await board()).pending.map((p: { backup: unknown }) => p.backup), [{ state: "impl_review_fixing", steps_total: 0, steps_checked: 0 }]);
  await api("POST /api/projects/:projectId/task-imports", { params: { projectId }, body: { folders: ["0001_直している"] } });
  const d = await detail();
  assert.deepEqual([currentOf(d), d.task.state, d.task.steps_total, d.task.steps_checked, d.task.steps_list], ["impl 1", "impl_review_fixing", 0, 0, null]);
});

test("戻してもリストを作り直さない:仕様作成・完了・取消へ戻しても確定とリストはそのままで、人はどのステップも（チェック済みでも）変えられる", async () => {
  const { create, detail, step, stepPatch, check, move, listsOf, rows } = setupLists();
  await create("戻す");
  const first = await step("1 つ目");
  await move("impl_waiting");
  await move("implementing", "start");
  await check(first);
  await move("impl_review_waiting");
  const back = (await move("spec_writing")).body as TaskDetail;
  assert.deepEqual(listsOf(back), ["impl 1 確定"]);
  assert.equal((await stepPatch(first, { checked: false })).status, 200);
  assert.equal((await stepPatch(first, { text: "直した" })).status, 200);
  await step("2 つ目");
  for (const state of ["done", "spec_writing", "cancelled", "spec_writing"] as const) await move(state);
  const d = await detail();
  assert.deepEqual([listsOf(d), rows(d)], [["impl 1 確定"], ["impl 1:2 つ目", "impl 1:直した*"]]);
});
