// API・AI ツールのテスト: レビューの回（側ごとの番号・始める・続ける・閉じる・新しい回）と、レビュー中からの抜け方
// （人は終えて確認にするか中断して戻すだけ・AI は確認へは終えて、ほかへは中断して戻してから移す）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import { REVIEW_EXIT_ONLY, REVIEW_NOT_STARTED } from "@shared/tasks/flow";
import type { TaskDetail, TaskMoveVia } from "@shared/tasks/types";
import { sendAndWait } from "@/features/chat/core/testing";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { errorOf, setup, watchTools } from "@/app/core/testing/testServer";

function setupRounds() {
  const t = setup({ features: ["tasks"] });
  // 実装後レビューの見ていたものは作業場所の Git の記録も含むので、本体を Git にする（Git でなければ比べられず、いつも新しい回になる）
  const repo = gitRepo({ dir: t.project.repo_path, files: { "a.txt": "a\n" } });
  const projectId = t.project.id;
  const params = { projectId, number: 1 };
  const taskMd = path.join(t.noteFake.defaultDir, t.project.name, "_tasks", "0001_回", "回.md");
  const detail = async () => (await t.api("GET /api/projects/:projectId/tasks/:number", { params })).body as TaskDetail;
  const move = (state: TaskState, via: TaskMoveVia) => t.api("PATCH /api/projects/:projectId/tasks/:number", { params, body: { state, via } });
  const finding = async (title: string) => (await t.api("POST /api/projects/:projectId/tasks/:number/findings", { params, body: { title } })).body as TaskDetail;
  const tools = watchTools(t, t.mcpTools);
  let chat: Promise<unknown> | null = null;
  /** AI のツールを呼ぶ（チャットは初めの 1 回だけ作る。本体のチャットなので、実装後レビューの作業場所は本体） */
  const ai = async (name: string, input: Record<string, unknown>) => {
    chat ??= sendAndWait(t, { projectId, text: "レビューして" });
    await chat;
    return tools.call(name, { number: 1, ...input });
  };
  const aiMove = (state: TaskState) => ai("edit_task", { kind: "state", state });
  const write = (text = "見る") => ai("edit_task", { kind: "write_viewpoints", viewpoints: [{ text }] });
  /** 記録を「側 番号 状態」で */
  const rounds = async () => (await detail()).reviews.map((r) => `${r.side} ${r.review_number} ${r.status}`);
  const stateMoves = async () => (await detail()).events.flatMap((e) => (e.detail.kind === "state" ? [`${e.actor}:${e.detail.from}→${e.detail.to}`] : []));
  /** タスク 1「回」を実装後レビュー待ちまで進める */
  const toReviewWaiting = async () => {
    await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "回" } });
    await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params, body: { text: "作る" } });
    await move("impl_waiting", "menu");
    await move("implementing", "start");
    await move("impl_review_waiting", "menu");
  };
  return { ...t, repo, params, taskMd, detail, move, finding, ai, aiMove, write, rounds, stateMoves, toReviewWaiting };
}

test("人の抜け方: その側の確認へメニューで移す（回を終えて件数を固める。回が始まる前は 400）か、中断して入る前の状態へ戻す（元に戻す）だけ。回が始まる前の人の指摘は回に付けない", async () => {
  const { detail, move, finding, write, rounds, stateMoves, toReviewWaiting } = setupRounds();
  await toReviewWaiting();
  // 頼むボタンで入っても回は始めない（AI が実際に始めたときに始める）。終える回がないので確認へは移せない
  const entered = (await move("impl_reviewing", "start")).body as TaskDetail;
  assert.deepEqual([entered.task.review_started, entered.task.review_back_state, entered.reviews.length], [false, "impl_review_waiting", 0]);
  const notStarted = await move("impl_review_checking", "menu");
  assert.deepEqual([notStarted.status, errorOf(notStarted)], [400, REVIEW_NOT_STARTED]);
  // ほかの行き先・移し方は断る（戻る先へも、メニュー・ドラッグでは戻さない。元に戻すでも戻る先のほかへは移さない）
  for (const [state, via] of [
    ["done_checking", "menu"],
    ["cancelled", "menu"],
    ["spec_writing", "drag"],
    ["impl_review_waiting", "menu"],
    ["impl_review_checking", "drag"],
    ["implementing", "undo"],
  ] as const) {
    const refused = await move(state, via);
    assert.deepEqual([refused.status, errorOf(refused)], [400, REVIEW_EXIT_ONLY], `${state} ${via}`);
  }
  // 回が始まる前の人の指摘は、レビューの外のもの（回に付けず、回も始めない）
  const before = await finding("人のメモ");
  assert.deepEqual([before.task.review_started, before.reviews.length, before.findings[0]?.first_review_number], [false, 0, null]);
  // AI が観点を書くと回が始まり、そのあとの人の指摘は回に付く。確認へ移すと、その回で足した指摘を数えて終える
  await write();
  assert.equal((await detail()).task.review_started, true);
  assert.equal((await finding("人の指摘")).findings.find((f) => f.title === "人の指摘")?.first_review_number, 1);
  assert.equal((await move("impl_review_checking", "menu")).status, 200);
  assert.deepEqual(
    (await detail()).reviews.map((r) => [r.status, r.finding_count]),
    [["completed", 1]],
  );

  // 確認から［再レビュー］でレビュー中へ入り直したとき、戻る先は確認。回が始まる前に戻しても何も終えない
  await move("impl_reviewing", "start");
  assert.equal((await detail()).task.review_back_state, "impl_review_checking");
  assert.equal((await move("impl_review_checking", "undo")).status, 200);
  assert.deepEqual(await rounds(), ["impl 1 completed"]);
  // 回が始まってから「中断して戻す」と、戻る先が確認でも終えずに中断中にする（終えるのは「終えて確認にする」）
  await move("impl_reviewing", "start");
  await write("2 回目");
  assert.equal((await move("impl_review_checking", "undo")).status, 200);
  assert.deepEqual(await rounds(), ["impl 1 completed", "impl 2 interrupted"]);
  // 中断して戻すのは状態の履歴に 1 行
  assert.deepEqual((await stateMoves()).slice(-2), ["user:impl_review_checking→impl_reviewing", "user:impl_reviewing→impl_review_checking"]);
});

test("AI の抜け方: 確認へは回を終えてから（回が始まる前は断る）、ほか（完了確認・取消も）は中断して戻してから移す（履歴 2 行。行き先が戻る先なら 1 行）", async () => {
  const { detail, move, aiMove, write, rounds, stateMoves, toReviewWaiting } = setupRounds();
  await toReviewWaiting();
  await move("impl_reviewing", "start");
  await assert.rejects(aiMove("impl_review_checking"), /まだレビューを始めていません。観点を書いてレビューするか、中断して戻してください/);
  assert.equal((await detail()).task.state, "impl_reviewing");
  assert.match(await aiMove("impl_review_waiting"), /を実装後レビュー待ちにしました（レビューを中断しました）。/);
  // AI がレビュー中へ移すと、そのとき回を始める。完了確認へ移すと、中断して戻してから移す
  assert.match(await aiMove("impl_reviewing"), /（実装後レビュー 1 回目を始めました）/);
  await write();
  assert.match(await aiMove("done_checking"), /を完了確認にしました（レビューを中断して実装後レビュー待ちに戻してから移しました）。/);
  assert.deepEqual(await rounds(), ["impl 1 interrupted"]);
  assert.deepEqual((await stateMoves()).slice(-3), ["ai:impl_review_waiting→impl_reviewing", "ai:impl_reviewing→impl_review_waiting", "ai:impl_review_waiting→done_checking"]);
  // 見ていたもの（タスクの .md と作業場所の Git）が変わっていなければ、戻ったときに中断していた回の続き
  assert.match(await aiMove("impl_reviewing"), /（中断していた実装後レビュー 1 回目を続けます）/);
  assert.match(await aiMove("impl_review_checking"), /（実装後レビュー 1 回目を終えました）/);
  assert.deepEqual(await rounds(), ["impl 1 completed"]);
  // 確認から入り直したレビューでも、AI が確認へ移すのは終えること
  await aiMove("impl_reviewing");
  assert.match(await aiMove("impl_review_checking"), /（実装後レビュー 2 回目を終えました）/);
  assert.deepEqual(await rounds(), ["impl 1 completed", "impl 2 completed"]);
});

test("回は側ごと: 中断した回は、見ていたものが同じなら続き、変わっていれば閉じて新しい回。進行中の回は比べずに続ける", async () => {
  const { repo, taskMd, detail, move, write, rounds, toReviewWaiting } = setupRounds();
  await toReviewWaiting();
  await move("impl_reviewing", "start");
  assert.match(await write(), /実装後レビュー 1 回目の観点を書き直しました（実装後レビュー 1 回目を始めました）/);
  await move("impl_review_waiting", "undo");
  // 何も変えずに頼み直すと、中断していた回の続き
  await move("impl_reviewing", "start");
  assert.match(await write(), /（中断していた実装後レビュー 1 回目を続けます）/);
  await move("impl_review_waiting", "undo");
  // 作業場所にまだコミットしていない変更があれば、閉じて新しい回（☑ は外せないので、直したところを観点の最初から見直す）
  fs.writeFileSync(path.join(repo.dir, "a.txt"), "直した\n");
  await move("impl_reviewing", "start");
  assert.match(await write(), /（見ていたものが変わったので、実装後レビュー 1 回目を閉じて実装後レビュー 2 回目を始めました）/);
  await move("impl_review_checking", "menu");

  // 仕様レビューは別の番号で数え、実装後レビューの記録に触らない
  await move("spec_writing", "menu");
  await move("spec_reviewing", "start");
  assert.match(await write("受け入れ"), /仕様レビュー 1 回目の観点を書き直しました（仕様レビュー 1 回目を始めました）/);
  const spec = await detail();
  assert.deepEqual([spec.task.steps_checked, spec.task.steps_total, spec.viewpoints.find((v) => v.text === "受け入れ")?.part], [0, 1, null]);
  // 進行中の回は、中身が変わっていても比べずに続ける（［続ける］で止まったレビューを続けるとき）
  fs.appendFileSync(taskMd, "\n追記\n");
  assert.doesNotMatch(await write("受け入れ 2"), /始めました|続けます/);
  await move("spec_writing", "undo");
  fs.appendFileSync(taskMd, "\nさらに追記\n");
  await move("spec_reviewing", "start");
  assert.match(await write("見直し"), /（見ていたものが変わったので、仕様レビュー 1 回目を閉じて仕様レビュー 2 回目を始めました）/);
  assert.deepEqual(await rounds(), ["impl 1 closed", "impl 2 completed", "spec 1 closed", "spec 2 in_progress"]);
});

test("新しい回にする（new_review）: いまの側の終えていない回を閉じて次の番号で始める。閉じた回の観点は AI は変えられず、人は直せる", async () => {
  const { api, params, detail, move, ai, write, rounds, toReviewWaiting } = setupRounds();
  await toReviewWaiting();
  await assert.rejects(ai("edit_task", { kind: "new_review" }), /実装後レビュー待ちなので、レビューを新しい回にできません/);
  await move("impl_reviewing", "start");
  // 回が始まる前でも始められる
  assert.match(await ai("edit_task", { kind: "new_review" }), /の実装後レビュー 1 回目を始めました。edit_task の write_viewpoints/);
  await write("前の観点");
  const old = (await detail()).viewpoints[0]!;
  assert.match(await ai("edit_task", { kind: "new_review" }), /の実装後レビュー 1 回目を閉じて、実装後レビュー 2 回目を始めました。/);
  assert.deepEqual(await rounds(), ["impl 1 closed", "impl 2 in_progress"]);
  await assert.rejects(ai("edit_task", { kind: "edit_viewpoint", viewpoint_id: old.id, text: "x" }), /いまの実装後レビューの回の観点ではないので、AI は変えられません/);
  const edited = await api("PATCH /api/projects/:projectId/tasks/:number/viewpoints/:viewpointId", { params: { ...params, viewpointId: old.id }, body: { text: "人が直した" } });
  assert.equal(edited.status, 200);
  // 人は回に観点を足せる（実装後レビューは部分を省けばコード）。ほかの回の観点の後ろには足せない
  const current = (await detail()).reviews.at(-1)!;
  const added = await api("POST /api/projects/:projectId/tasks/:number/reviews/:reviewId/viewpoints", { params: { ...params, reviewId: current.id }, body: { text: "人の観点" } });
  assert.equal(added.status, 201);
  assert.equal((added.body as TaskDetail).viewpoints.find((v) => v.text === "人の観点")?.part, "code");
  const misplaced = await api("POST /api/projects/:projectId/tasks/:number/reviews/:reviewId/viewpoints", { params: { ...params, reviewId: current.id }, body: { text: "x", after: old.id } });
  assert.equal(misplaced.status, 400);
});
