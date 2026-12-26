// API のテスト: タスク（タスク候補・番号とフォルダ・状態・ステップ・名前の変更と見つけ直し・取り込み待ち・消す・控え）。共通の準備は testing/testServer.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import type { TaskMoveVia } from "@shared/tasks/types";
import type { BusEvent } from "@shared/foundation/contract";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { until } from "@/foundation/core/testing/until";
import { setup } from "@/app/core/testing/testServer";

/** タスクの機能だけを組み立て、プロジェクトのノートのフォルダとタスクの置き場を返す */
function setupTasks(opts: { clock?: ReturnType<typeof manualClock> } = {}) {
  const t = setup({ features: ["tasks"], ...opts });
  const notesDir = path.join(t.noteFake.defaultDir, t.project.name);
  const root = path.join(notesDir, "_tasks");
  const projectId = t.project.id;
  const board = async () => (await t.api("GET /api/projects/:projectId/tasks", { params: { projectId } })).body;
  const detail = (number: number) => t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } });
  const create = (body: { name: string } | { from_candidate: string }) => t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body });
  const patch = (number: number, body: { state?: TaskState; via?: TaskMoveVia; cancel_reason?: string; name?: string }) =>
    t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body });
  const readBackup = (folder: string) => JSON.parse(fs.readFileSync(path.join(root, folder, ".kickoff-task.json"), "utf8"));
  return { ...t, notesDir, root, projectId, board, detail, create, patch, readBackup };
}

test("タスク候補に入れた候補をタスク化する: 次の番号のフォルダへ .md が移り、仕様作成・記録・控えができ、知らせ tasks が出る", async () => {
  const { api, bus, projectId, root, board, create, readBackup } = setupTasks();
  const events: BusEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const added = await api("POST /api/projects/:projectId/candidates", { params: { projectId }, body: { title: "思いつき", content: "本文" } });
  assert.equal(added.status, 201);
  const { events: addedEvents, ...item } = added.body;
  assert.deepEqual(item, { path: "思いつき.md", name: "思いつき", heading: null, state: "open", state_changed_at: null, cancel_reason: null, pending_proposals: 0, added_by: "user" });
  assert.deepEqual(
    addedEvents.map((e: { actor: string; detail: unknown }) => [e.actor, e.detail]),
    [["user", { kind: "added", path: "思いつき.md" }]],
  );
  assert.equal(fs.readFileSync(path.join(root, "_candidates", "思いつき.md"), "utf8"), "本文");
  assert.equal((await board()).candidates.length, 1);

  const made = await create({ from_candidate: "思いつき.md" });
  assert.equal(made.status, 201);
  assert.equal(made.body.task.number, 1);
  assert.equal(made.body.task.folder, "0001_思いつき");
  assert.equal(made.body.task.name, "思いつき");
  assert.equal(made.body.task.state, "spec_writing");
  assert.equal(fs.readFileSync(path.join(root, "0001_思いつき", "_spec", "思いつき.md"), "utf8"), "本文");
  assert.equal(fs.existsSync(path.join(root, "_candidates", "思いつき.md")), false);
  // タスク候補に入れた記録を写してから、作ったことを残す
  assert.deepEqual(
    made.body.events.map((e: { detail: unknown }) => e.detail),
    [
      { kind: "candidate_added", path: "思いつき.md" },
      { kind: "created", from_candidate: "思いつき.md" },
    ],
  );
  assert.ok(events.some((e) => e.type === "tasks" && e.project_id === projectId && e.number === 1));
  const backup = readBackup("0001_思いつき");
  assert.equal(backup.number, 1);
  assert.equal(backup.name, "思いつき");
  assert.equal(backup.state, "spec_writing");

  // タスク候補を通さずに作ると、仕様書のフォルダに、タスクと同じ名前の .md を 1 つ置く
  const direct = await create({ name: "直接 作る" });
  assert.equal(direct.body.task.number, 2);
  assert.equal(fs.existsSync(path.join(root, "0002_直接 作る", "_spec", "直接 作る.md")), true);
  const after = await board();
  assert.deepEqual(
    after.tasks.map((t: { number: number }) => t.number),
    [1, 2],
  );
  assert.deepEqual(after.candidates, []);
  // 名前のないものは作らない
  assert.equal((await create({ name: "  " })).status, 400);
});

test("ステップを書いて実装待ちにし、実装・実装後レビュー・確認を通って完了確認へ進める。どの状態へも移せ、取消の理由は省け、仕様作成へ戻してもリストの確定・ステップ・チェックは消さない", async () => {
  const { api, projectId, create, patch, detail, board, readBackup } = setupTasks();
  await create({ name: "流れ" });
  const step = (text: string, after?: number | null) => api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number: 1 }, body: { text, after } });
  const a = (await step("a")).body.steps[0].id;
  await step("b");
  const withC = (await step("c", a)).body;
  assert.deepEqual(
    withC.steps.map((s: { text: string }) => s.text),
    ["a", "c", "b"],
  );
  const ids = withC.steps.map((s: { id: number }) => s.id);
  const reordered = (await api("PUT /api/projects/:projectId/tasks/:number/steps/order", { params: { projectId, number: 1 }, body: { ids: [ids[2], ids[0], ids[1]] } })).body;
  assert.deepEqual(
    reordered.steps.map((s: { text: string }) => s.text),
    ["b", "a", "c"],
  );

  // 仕様作成で書いたステップは確定前の「実装 1」に入り、実装待ちにしても確定しない
  const waiting = (await patch(1, { state: "impl_waiting", via: "menu" })).body;
  assert.deepEqual(
    waiting.step_lists.map((l: { kind: string; number: number; confirmed_at: string | null }) => [l.kind, l.number, l.confirmed_at]),
    [["impl", 1, null]],
  );
  // 実装中に入ると確定し、完了条件の行がなければいちばん下の行に付ける
  const started = (await patch(1, { state: "implementing", via: "start" })).body;
  assert.equal(started.task.state, "implementing");
  const confirmedAt = started.step_lists[0].confirmed_at;
  assert.notEqual(confirmedAt, null);
  assert.deepEqual(
    started.steps.map((s: { text: string; is_goal: boolean }) => [s.text, s.is_goal]),
    [
      ["b", false],
      ["a", false],
      ["c", true],
    ],
  );

  const checked = (await api("PATCH /api/projects/:projectId/tasks/:number/steps/:stepId", { params: { projectId, number: 1, stepId: ids[0] }, body: { checked: true } })).body;
  const first = checked.steps.find((s: { id: number }) => s.id === ids[0]);
  assert.equal(first?.checked_by, "user");
  assert.notEqual(first?.checked_at, null);
  assert.equal(checked.task.steps_checked, 1);
  assert.equal(checked.task.steps_total, 3);

  // 実装中から実装後レビュー待ち → 実装後レビュー中。回が始まる前は確認へ移せないので中断して戻し（元に戻す）、実装後レビュー確認へはメニューで移す（どの状態からも完了確認にできる）
  assert.equal((await patch(1, { state: "impl_review_waiting", via: "menu" })).body.task.state, "impl_review_waiting");
  assert.equal((await patch(1, { state: "impl_reviewing", via: "start" })).body.task.state, "impl_reviewing");
  assert.equal((await patch(1, { state: "impl_review_checking", via: "menu" })).status, 400);
  assert.equal((await patch(1, { state: "impl_review_waiting", via: "undo" })).body.task.state, "impl_review_waiting");
  assert.equal((await patch(1, { state: "impl_review_checking", via: "menu" })).body.task.state, "impl_review_checking");
  assert.equal((await patch(1, { state: "done_checking", via: "menu" })).body.task.state, "done_checking");
  // 完了確認から戻せる（一覧にも出る）
  assert.equal((await patch(1, { state: "impl_review_checking", via: "drag" })).body.task.state, "impl_review_checking");
  assert.equal((await board()).tasks[0].state, "impl_review_checking");
  // 仕様作成へ戻しても、確定・ステップ・チェックは消さない（新しいリストを作らない。すぐ戻せば元どおり）。一覧の行の進みは、仕様作成では出さない
  const back = (await patch(1, { state: "spec_writing", via: "menu" })).body;
  assert.deepEqual(
    [back.step_lists.map((l: { confirmed_at: string | null }) => l.confirmed_at), back.steps.filter((s: { checked_at: string | null }) => s.checked_at !== null).length, back.steps.length, back.task.steps_total],
    [[confirmedAt], 1, 3, 0],
  );
  // 位置を指定せずに足す行は、完了条件の行の上に入る
  assert.deepEqual(
    (await step("直す")).body.steps.map((s: { text: string }) => s.text),
    ["b", "a", "直す", "c"],
  );
  assert.equal((await patch(1, { state: "impl_waiting", via: "menu" })).body.task.state, "impl_waiting");
  // 取消の理由は省ける。書けば残し、戻しても消さない（次に取消にするときの下書き）
  const noReason = (await patch(1, { state: "cancelled", via: "menu" })).body;
  assert.deepEqual([noReason.task.state, noReason.task.cancel_reason], ["cancelled", null]);
  await patch(1, { state: "impl_waiting", via: "menu" });
  const cancelled = (await patch(1, { state: "cancelled", via: "menu", cancel_reason: "要らなくなった" })).body;
  assert.equal(cancelled.task.state, "cancelled");
  assert.equal(cancelled.task.cancel_reason, "要らなくなった");
  const restored = (await patch(1, { state: "spec_writing", via: "menu" })).body;
  assert.equal(restored.task.state, "spec_writing");
  assert.equal(restored.step_lists[0].confirmed_at, confirmedAt);
  assert.equal(restored.task.cancel_reason, "要らなくなった");

  const states = (await detail(1)).body.events.flatMap((e: { detail: { kind: string; from?: string; to?: string } }) => (e.detail.kind === "state" ? [`${e.detail.from}→${e.detail.to}`] : []));
  assert.deepEqual(states, [
    "spec_writing→impl_waiting",
    "impl_waiting→implementing",
    "implementing→impl_review_waiting",
    "impl_review_waiting→impl_reviewing",
    "impl_reviewing→impl_review_waiting",
    "impl_review_waiting→impl_review_checking",
    "impl_review_checking→done_checking",
    "done_checking→impl_review_checking",
    "impl_review_checking→spec_writing",
    "spec_writing→impl_waiting",
    "impl_waiting→cancelled",
    "cancelled→impl_waiting",
    "impl_waiting→cancelled",
    "cancelled→spec_writing",
  ]);
  const backup = readBackup("0001_流れ");
  assert.equal(backup.history.length, 14);
  // 控えにはリストと、ステップの入っているリスト（step_lists の何番目か）と完了条件を書く
  assert.deepEqual(
    backup.step_lists.map((l: { kind: string; number: number; confirmed_at: string | null }) => [l.kind, l.number, l.confirmed_at]),
    [["impl", 1, confirmedAt]],
  );
  assert.deepEqual(
    backup.steps.map((s: { text: string; list: number | null; goal: boolean; checked_by: string | null }) => [s.list, s.text, s.goal, s.checked_by]),
    [
      [0, "b", false, null],
      [0, "a", false, "user"],
      [0, "直す", false, null],
      [0, "c", true, null],
    ],
  );
  // 回は持たない（レビューは記録ごとに側と番号を持つ）
  assert.equal("round" in backup, false);
});

test("名前を変えるとフォルダと仕様書のフォルダの中の同じ名前のファイルも変わる（外にある資料は変えない）。外で名前を変えたら控えの番号で見つけ直し、なくなれば「見つからない」", async () => {
  const { root, create, patch, board, readBackup } = setupTasks();
  await create({ name: "古い" });
  fs.writeFileSync(path.join(root, "0001_古い", "_spec", "古い.html"), "<p>");
  fs.writeFileSync(path.join(root, "0001_古い", "古い.drawio"), "<mxfile/>");
  fs.writeFileSync(path.join(root, "0001_古い", "ほか.md"), "");
  const renamed = (await patch(1, { name: "新しい" })).body;
  assert.equal(renamed.task.folder, "0001_新しい");
  const visible = (...dir: string[]) => fs.readdirSync(path.join(root, "0001_新しい", ...dir)).filter((n) => !n.startsWith(".")).sort();
  assert.deepEqual(visible(), ["_spec", "ほか.md", "古い.drawio"]);
  assert.deepEqual(visible("_spec"), ["新しい.html", "新しい.md"]);
  assert.deepEqual(renamed.events.at(-1)?.detail, { kind: "renamed", from: "古い", to: "新しい" });
  assert.equal(readBackup("0001_新しい").name, "新しい");

  // Kickoff の外で番号ごと名前を変えても、控えの番号で同じタスクと分かる
  fs.renameSync(path.join(root, "0001_新しい"), path.join(root, "番号を消した"));
  const found = (await board()).tasks[0];
  assert.equal(found.folder, "番号を消した");
  assert.equal(found.name, "番号を消した");
  assert.equal(found.folder_missing, false);

  fs.renameSync(path.join(root, "番号を消した"), path.join(tempDir(), "外"));
  const missing = (await board()).tasks[0];
  assert.equal(missing.folder_missing, true);
  assert.equal(missing.folder, "番号を消した");
});

test("ノートの一覧でフォルダの名前を変えても、中の同じ名前のファイルが付いていく（同じ名前のファイルがもうあれば上書きしない）", async () => {
  const { api, projectId, root, create, board } = setupTasks();
  await create({ name: "古い" });
  await create({ name: "重なる" });
  fs.writeFileSync(path.join(root, "0002_重なる", "_spec", "先にある.md"), "残す");
  const move = (from: string, to: string) => api("POST /api/projects/:projectId/notes/move", { params: { projectId }, body: { from, to } });
  await move("_tasks/0001_古い", "_tasks/0001_新しい");
  await move("_tasks/0002_重なる", "_tasks/0002_先にある");
  const visible = (folder: string) => fs.readdirSync(path.join(root, folder, "_spec")).filter((n) => !n.startsWith(".")).sort();
  await until(() => fs.existsSync(path.join(root, "0001_新しい", "_spec", "新しい.md")));
  assert.deepEqual(visible("0001_新しい"), ["新しい.md"]);
  assert.deepEqual(
    (await board()).tasks.map((t) => [t.number, t.name]),
    [
      [1, "新しい"],
      [2, "先にある"],
    ],
  );
  assert.deepEqual(visible("0002_先にある"), ["先にある.md", "重なる.md"]);
  assert.equal(fs.readFileSync(path.join(root, "0002_先にある", "_spec", "先にある.md"), "utf8"), "残す");
});

test("取り込み待ち: DB にない番号付きのフォルダを出し、印を状態として読む。次の番号はいちばん大きい番号の次から", async () => {
  const { root, board, create } = setupTasks();
  fs.mkdirSync(path.join(root, "0083_【仕様済】移したもの"), { recursive: true });
  fs.mkdirSync(path.join(root, "テンプレート"));
  const b = await board();
  assert.equal(b.exists, true);
  assert.deepEqual(b.pending, [{ folder: "0083_【仕様済】移したもの", number: 83, name: "移したもの", mark: "impl_waiting", backup: null, backup_problem: null, duplicate: false, chats: [] }]);
  assert.equal((await create({ name: "新しい" })).body.task.number, 84);
});

test("タスクを消すとフォルダをゴミ箱へ入れ、番号は使い直さない", async () => {
  const { api, bus, projectId, root, create, detail } = setupTasks();
  await create({ name: "一つ目" });
  await create({ name: "二つ目" });
  const events: BusEvent[] = [];
  bus.subscribe((e) => events.push(e));
  assert.equal((await api("DELETE /api/projects/:projectId/tasks/:number", { params: { projectId, number: 2 } })).status, 204);
  assert.ok(events.some((e) => e.type === "tasks" && e.project_id === projectId && e.number === 2 && e.deleted));
  assert.equal(fs.existsSync(path.join(root, "0002_二つ目")), false);
  assert.equal((await detail(2)).status, 404);
  assert.equal((await create({ name: "三つ目" })).body.task.number, 3);
});

test("タスク候補を完了・取消にする・戻す（取消には理由。戻しても理由は残す。完了の候補はタスク化できない）", async () => {
  const { api, projectId, root, board, create } = setupTasks();
  const added = (await api("POST /api/projects/:projectId/candidates", { params: { projectId }, body: { title: "候補", heading: "見出し" } })).body;
  assert.equal(added.path, "見出し/候補.md");
  assert.equal(added.heading, "見出し");
  const set = (state: "open" | "done" | "cancelled", cancel_reason?: string) => api("PATCH /api/projects/:projectId/candidates", { params: { projectId }, body: { path: added.path, state, cancel_reason } });
  assert.equal((await set("cancelled")).status, 400);
  const cancelled = (await set("cancelled", "すぐ直した")).body;
  assert.equal(cancelled.state, "cancelled");
  assert.notEqual(cancelled.state_changed_at, null);
  const reopened = (await set("open")).body;
  assert.equal(reopened.state, "open");
  assert.equal(reopened.cancel_reason, "すぐ直した");
  assert.equal((await set("done")).body.state, "done");
  assert.equal((await create({ from_candidate: added.path })).status, 409);
  const b = await board();
  assert.deepEqual(b.candidate_headings, ["見出し"]);
  assert.equal(b.candidates[0].state, "done");
  const backup = JSON.parse(fs.readFileSync(path.join(root, "_candidates", ".kickoff-candidate.json"), "utf8"));
  assert.deepEqual(
    backup.items.map((i: { path: string; state: string }) => [i.path, i.state]),
    [["見出し/候補.md", "done"]],
  );

  // 外で消した候補と同じ名前で入れ直すと、前の状態は引き継がない
  fs.rmSync(path.join(root, "_candidates", "見出し", "候補.md"));
  const again = await api("POST /api/projects/:projectId/candidates", { params: { projectId }, body: { title: "候補", heading: "見出し" } });
  assert.equal(again.body.state, "open");
  assert.equal(again.body.cancel_reason, null);
});

test("参考資料: 足す・メモを直す・外す（先の形を確かめる）。ノートを動かすと付いていく", async () => {
  const { api, projectId, create } = setupTasks();
  await create({ name: "資料" });
  await create({ name: "相手" });
  const add = (kind: "note" | "task" | "file" | "url" | "chat", target: string, memo?: string) =>
    api("POST /api/projects/:projectId/tasks/:number/refs", { params: { projectId, number: 1 }, body: { kind, target, memo } });
  assert.equal((await add("note", "メモ/a.md", "置き場所")).status, 201);
  assert.equal((await add("url", "https://example.com/x")).status, 201);
  assert.equal((await add("task", "0002")).status, 201);
  assert.equal((await add("url", "javascript:alert(1)")).status, 400);
  assert.equal((await add("file", "../外")).status, 400);
  assert.equal((await add("task", "99")).status, 400);
  await api("POST /api/projects/:projectId/notes", { params: { projectId }, body: { path: "メモ/a.md" } });
  await api("POST /api/projects/:projectId/notes/move", { params: { projectId }, body: { from: "メモ", to: "資料のメモ" } });
  const refs = (await api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number: 1 } })).body.refs;
  assert.deepEqual(
    refs.map((r: { kind: string; target: string; memo: string | null }) => [r.kind, r.target, r.memo]),
    [
      ["note", "資料のメモ/a.md", "置き場所"],
      ["url", "https://example.com/x", null],
      ["task", "2", null],
    ],
  );
  const memo = (await api("PATCH /api/projects/:projectId/tasks/:number/refs/:refId", { params: { projectId, number: 1, refId: refs[1].id }, body: { memo: "見本" } })).body;
  assert.equal(memo.refs[1].memo, "見本");
  const removed = (await api("DELETE /api/projects/:projectId/tasks/:number/refs/:refId", { params: { projectId, number: 1, refId: refs[0].id } })).body;
  assert.equal(removed.refs.length, 2);
});

test("ステップと参考資料の変更は、人が変えたと記録に残す（変わらない直し・同じ並びは残さない。参考資料のタスクはそのときの名前も）", async () => {
  const { api, projectId, create, detail } = setupTasks();
  await create({ name: "記録" });
  await create({ name: "相手" });
  const params = { projectId, number: 1 };
  const a = (await api("POST /api/projects/:projectId/tasks/:number/steps", { params, body: { text: "a" } })).body.steps[0].id;
  await api("PATCH /api/projects/:projectId/tasks/:number/steps/:stepId", { params: { ...params, stepId: a }, body: { text: "a" } });
  await api("PATCH /api/projects/:projectId/tasks/:number/steps/:stepId", { params: { ...params, stepId: a }, body: { text: "a2", checked: true } });
  await api("PUT /api/projects/:projectId/tasks/:number/steps/order", { params, body: { ids: [a] } });
  await api("DELETE /api/projects/:projectId/tasks/:number/steps/:stepId", { params: { ...params, stepId: a } });
  const ref = (await api("POST /api/projects/:projectId/tasks/:number/refs", { params, body: { kind: "task", target: "2", memo: "相手" } })).body.refs[0].id;
  await api("PATCH /api/projects/:projectId/tasks/:number/refs/:refId", { params: { ...params, refId: ref }, body: { memo: "相手" } });
  await api("PATCH /api/projects/:projectId/tasks/:number/refs/:refId", { params: { ...params, refId: ref }, body: { memo: null } });
  await api("DELETE /api/projects/:projectId/tasks/:number/refs/:refId", { params: { ...params, refId: ref } });
  const own = { ref_kind: "task", target: "2", title: "相手", project: null } as const;
  assert.deepEqual(
    (await detail(1)).body.events.slice(1).map((e) => [e.actor, e.detail]),
    [
      ["user", { kind: "step_added", text: "a" }],
      ["user", { kind: "step_edited", text: "a2" }],
      ["user", { kind: "step_checked", text: "a2", checked: true }],
      ["user", { kind: "step_removed", text: "a2" }],
      ["user", { kind: "ref_added", ...own }],
      ["user", { kind: "ref_memo", ...own, memo: null }],
      ["user", { kind: "ref_removed", ...own }],
    ],
  );
});

test("一覧を探す: 番号・名前・取消の理由・ステップの文・参考資料のメモ・タスク候補の名前で当たる", async () => {
  const { api, projectId, create, patch } = setupTasks();
  await create({ name: "サイドバーの幅" });
  await create({ name: "通知の音" });
  await api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number: 2 }, body: { text: "音量を覚える" } });
  await api("POST /api/projects/:projectId/tasks/:number/refs", { params: { projectId, number: 1 }, body: { kind: "url", target: "https://example.com/", memo: "ドラッグの見本" } });
  await patch(2, { state: "cancelled", via: "menu", cancel_reason: "OS に任せる" });
  await api("POST /api/projects/:projectId/candidates", { params: { projectId }, body: { title: "幅の候補", heading: "見出し" } });
  const search = async (q: string) => (await api("GET /api/projects/:projectId/task-search", { params: { projectId }, query: { q } })).body;
  assert.deepEqual(await search("幅"), { tasks: [1], candidates: ["見出し/幅の候補.md"] });
  assert.deepEqual(await search("0002"), { tasks: [2], candidates: [] });
  assert.deepEqual(await search("音量"), { tasks: [2], candidates: [] });
  assert.deepEqual(await search("ＯＳ"), { tasks: [2], candidates: [] });
  assert.deepEqual(await search("見本"), { tasks: [1], candidates: [] });
  assert.deepEqual(await search(""), { tasks: [1, 2], candidates: ["見出し/幅の候補.md"] });
});

test("Kickoff の外でタスクの置き場が変わったら、まとめて読み直して知らせ tasks を出す", async () => {
  const clock = manualClock();
  const { bus, projectId, root, board } = setupTasks({ clock });
  await board();
  const events: BusEvent[] = [];
  bus.subscribe((e) => events.push(e));
  fs.mkdirSync(path.join(root, "_candidates"), { recursive: true });
  fs.writeFileSync(path.join(root, "_candidates", "外で足した.md"), "");
  bus.publish({ type: "notes", project_id: projectId, path: "_tasks/_candidates/外で足した.md" });
  bus.publish({ type: "notes", project_id: projectId, path: "_tasks/_candidates/外で足した.md" });
  // タスクの置き場の外の変化は見ない
  bus.publish({ type: "notes", project_id: projectId, path: "ほか.md" });
  await clock.advance(300);
  await until(() => events.some((e) => e.type === "tasks"));
  assert.equal(events.filter((e) => e.type === "tasks").length, 1);
  assert.deepEqual(
    (await board()).candidates.map((i: { name: string }) => i.name),
    ["外で足した"],
  );
});
