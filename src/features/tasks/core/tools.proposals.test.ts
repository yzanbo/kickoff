// AI のツール: 確かめを出す（待たせない・印の ID・置き換わる・押せないものは理由と次にすること）・タスク候補（ノートの道で入れたものも記録は AI）・
// タスクを作る・共通のチャットがほかのプロジェクトのタスクを読む / 書く（設定に従って聞く・つなげない）。読む・つなぐ・変えるは tools.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { proposalIdOf } from "@shared/tasks/tools";
import type { TaskBoard, TaskDetail } from "@shared/tasks/types";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { sendAndWait, untilIdle } from "@/features/chat/core/testing";
import { setup, watchTools } from "@/app/core/testing/testServer";

/** タスクの機能を組み立て、チャットから AI のツールを呼ぶ形を返す */
function setupTools() {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const root = path.join(t.noteFake.defaultDir, t.project.name, "タスク");
  const tools = watchTools(t, t.mcpTools);
  const create = async (name: string) => (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).body.task.number as number;
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body as TaskDetail;
  const board = async () => (await t.api("GET /api/projects/:projectId/tasks", { params: { projectId } })).body as TaskBoard;
  const addStep = async (number: number, text: string) => ((await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number }, body: { text } })).body as TaskDetail).steps.at(-1)!.id;
  const accept = (id: number) => t.api("POST /api/projects/:projectId/task-proposals/:proposalId/accept", { params: { projectId, proposalId: id }, body: {} });
  /** 新しいチャット（projectIdOf を省けばこのプロジェクト）で 1 回送り、その作業のツール */
  const chatWithTools = async (projectIdOf = projectId) => {
    const chatId = await sendAndWait(t, { projectId: projectIdOf, text: "x" });
    const servers = tools.lastTools();
    return { chatId, call: (name: string, args: Record<string, unknown> = {}) => tools.call(name, args, servers) };
  };
  return { ...t, projectId, root, tools, create, detail, board, addStep, accept, chatWithTools };
}

test("propose_task: 出した確かめは待たせずに残り、結果に確かめの印が付く。同じ種類は置き換わり、押せない・足りないものは理由と次にすることを返す", async () => {
  const { create, detail, addStep, accept, chatWithTools } = setupTools();
  const n = await create("設計");
  const { chatId, call } = await chatWithTools();
  await assert.rejects(call("propose_task", { kind: "confirm_steps", number: n }), /ステップがまだありません。先に edit_task の add_step/);
  const s1 = await addStep(n, "調べる");
  const first = await call("propose_task", { kind: "confirm_steps", number: n, note: "ステップが揃いました" });
  assert.match(first, /^タスク 0001 の「実装待ちにする」（確かめ ID: \d+）を出しました。押すのは利用者です/);
  const firstId = proposalIdOf(first)!;
  const pending = (await detail(n)).proposals;
  assert.deepEqual(
    pending.map((p) => [p.id, p.status, p.chat_id, p.payload.kind, p.note]),
    [[firstId, "pending", chatId, "confirm_steps", "ステップが揃いました"]],
  );
  assert.equal((await detail(n)).task.pending_proposals, 1);

  const second = await call("propose_task", { kind: "confirm_steps", number: n });
  assert.match(second, /前に出した同じ種類の確かめと置き換えました/);
  assert.equal((await detail(n)).proposals.find((p) => p.id === firstId)?.status, "replaced");
  // AI は完了の確かめを出せない（完了は edit_task の state で移す）。戻す確かめは取消からだけ
  await assert.rejects(call("propose_task", { kind: "done", number: n }));
  await assert.rejects(call("propose_task", { kind: "restore", number: n }), /いま仕様作成なので、「戻す」の確かめは出せません（確かめで戻すのは取消のタスクだけ/);
  await assert.rejects(call("propose_task", { kind: "cancel", number: n }), /kind: cancel には reason が要ります/);
  await assert.rejects(call("propose_task", { kind: "edit_steps", number: n, remove: [s1] }), /確定前なので、確かめは要りません。edit_task の edit_step・remove_step/);
  await assert.rejects(call("propose_task", { kind: "restore" }), /kind: restore には number が要ります/);

  // 押すのは人（押すと実装待ちへ）。確定したステップの書き換えは確かめで出せる
  assert.equal((await accept(proposalIdOf(second)!)).status, 200);
  assert.equal((await detail(n)).task.state, "impl_waiting");
  await assert.rejects(call("propose_task", { kind: "edit_steps", number: n, remove: [999] }), /ステップ ID 999 はありません/);
  await assert.rejects(call("propose_task", { kind: "edit_steps", number: n }), /remove か replace が要ります/);
  const edit = await call("propose_task", { kind: "edit_steps", number: n, replace: [{ id: s1, text: "よく調べる" }] });
  assert.deepEqual((await detail(n)).proposals.find((p) => p.id === proposalIdOf(edit))?.payload, { kind: "edit_steps", remove: [], replace: [{ id: s1, text: "よく調べる" }] });
  assert.match(await call("propose_task", { kind: "cancel", number: n, reason: "別の案にする" }), /「取消にする」（確かめ ID: \d+）を出しました/);
});

test("propose_task の relink_chat: 呼んだチャットがほかのタスクにつながっているときだけ出せ、押すとつなぎ替わる", async () => {
  const { create, detail, accept, chatWithTools } = setupTools();
  const a = await create("前");
  const b = await create("後");
  const { chatId, call } = await chatWithTools();
  await assert.rejects(call("propose_task", { kind: "relink_chat", number: b }), /どのタスクにもつながっていないので、確かめは要りません。link_chat でつないでください/);
  await call("link_chat", { number: a });
  await assert.rejects(call("propose_task", { kind: "relink_chat", number: a }), /もうタスク 0001「前」につながっています/);
  const id = proposalIdOf(await call("propose_task", { kind: "relink_chat", number: b }))!;
  assert.deepEqual((await detail(b)).proposals[0].payload, { kind: "relink_chat", chat_id: chatId });
  await accept(id);
  assert.deepEqual(
    (await detail(b)).chats.map((c) => c.id),
    [chatId],
  );
  assert.deepEqual((await detail(a)).chats, []);
});

test("edit_candidate・create_task: タスク候補に足す・動かす・ゴミ箱へ、名前か候補からタスクを作る（記録は AI）。候補の完了・取消は確かめ", async () => {
  const { root, board, detail, chatWithTools } = setupTools();
  const { call } = await chatWithTools();
  assert.match(await call("edit_candidate", { kind: "add", title: "思いつき", heading: "アイデア", content: "本文" }), /タスク候補「アイデア\/思いつき\.md」を足しました/);
  assert.equal(fs.readFileSync(path.join(root, "タスク候補", "アイデア", "思いつき.md"), "utf8"), "本文");
  await assert.rejects(call("edit_candidate", { kind: "move", path: "アイデア/思いつき.md" }), /title か heading が要ります/);
  assert.match(await call("edit_candidate", { kind: "move", path: "アイデア/思いつき.md", title: "案", heading: null }), /「アイデア\/思いつき\.md」を「案\.md」に動かしました/);
  await assert.rejects(call("edit_candidate", { kind: "move", path: "ない.md", title: "x" }), /タスク候補が見つかりません/);
  // 入れた・動かしたのは AI と候補の記録に残る（動かしても付いていく。同じ名前への move は残さない）
  assert.match(await call("edit_candidate", { kind: "move", path: "案.md", title: "案" }), /もともとその名前です/);
  const moved = (await board()).candidates.find((i) => i.path === "案.md");
  assert.equal(moved?.added_by, "ai");
  assert.deepEqual(
    moved?.events.map((e) => [e.actor, e.detail]),
    [
      ["ai", { kind: "added", path: "アイデア/思いつき.md" }],
      ["ai", { kind: "moved", from: "アイデア/思いつき.md", to: "案.md" }],
    ],
  );

  await assert.rejects(call("propose_task", { kind: "candidate_cancel", candidate_path: "案.md" }), /reason/);
  assert.match(await call("propose_task", { kind: "candidate_cancel", candidate_path: "案.md", reason: "重複" }), /^タスク候補「案\.md」の「候補を取消にする」（確かめ ID: \d+）を出しました/);
  assert.deepEqual(
    (await board()).candidates.map((i) => [i.path, i.state, i.pending_proposals]),
    [["案.md", "open", 1]],
  );
  assert.match(await call("edit_candidate", { kind: "trash", path: "案.md" }), /Kickoff のゴミ箱へ入れました/);
  assert.deepEqual((await board()).candidates, []);

  assert.match(await call("create_task", { name: "新しい" }), /^タスク 0001「新しい」を作りました（仕様作成。フォルダ: `.*0001_新しい`）。番号と名前を利用者に伝えてください/);
  assert.deepEqual(
    (await detail(1)).events.map((e) => [e.actor, e.detail.kind]),
    [
      ["ai", "created"],
      ["ai", "chat_linked"],
    ],
  );
  await assert.rejects(call("create_task", { name: "a", from_candidate: "b.md" }), /どちらか 1 つ/);
  await call("edit_candidate", { kind: "add", title: "候補" });
  await call("edit_candidate", { kind: "move", path: "候補.md", heading: "整理" });
  assert.match(await call("create_task", { from_candidate: "整理/候補.md" }), /タスク 0002「候補」を作りました/);
  assert.equal(fs.existsSync(path.join(root, "0002_候補", "候補.md")), true);
  // タスク候補の記録を AI のまま写し、そのあとに作ったことが続く
  assert.deepEqual(
    (await detail(2)).events.map((e) => [e.actor, e.detail.kind]),
    [
      ["ai", "candidate_added"],
      ["ai", "candidate_moved"],
      ["ai", "created"],
    ],
  );
});

test("create_task: 作ったタスクに呼んだチャットをつなぎ、ほかのタスクにつながっていればつなぎ替えの確かめを出す。共通のチャットからほかのプロジェクトに作ったタスクにはつながない", async () => {
  const { store, detail, accept, chatWithTools } = setupTools();
  const { chatId, call } = await chatWithTools();
  assert.match(await call("create_task", { name: "前" }), /を作りました（.*）。番号と名前を利用者に伝えてください。このチャットをこのタスクにつなぎました。$/);
  assert.deepEqual(
    (await detail(1)).chats.map((c) => [c.id, c.task?.link]),
    [[chatId, "direct"]],
  );
  const relink = await call("create_task", { name: "後" });
  assert.match(relink, /このチャットはタスク 0001「前」につながっているので、タスク 0002 の「.+」（確かめ ID: \d+）を出しました（押すのは利用者です/);
  // つなぎ替えは押すまで変えない（押せばつなぎ替わる）
  assert.deepEqual((await detail(2)).chats, []);
  assert.deepEqual((await detail(2)).proposals.map((p) => [p.payload, p.chat_id]), [[{ kind: "relink_chat", chat_id: chatId }, chatId]]);
  await accept(proposalIdOf(relink)!);
  assert.deepEqual(
    (await detail(2)).chats.map((c) => c.id),
    [chatId],
  );
  assert.deepEqual((await detail(1)).chats, []);

  const common = store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });
  const fromCommon = await chatWithTools(common.id);
  assert.match(await fromCommon.call("create_task", { name: "共通から", project: "p" }), /このチャットはほかのプロジェクトのチャットなので、このタスクにはつないでいません。$/);
  assert.deepEqual((await detail(3)).chats, []);
  assert.deepEqual((await detail(3)).proposals, []);
});

test("move_note・write_project_note: AI がノートの道でタスク候補へ入れる・名前を変えると、記録は AI（ノートの一覧と同じく候補ごと）", async () => {
  const { api, projectId, store, board, chatWithTools } = setupTools();
  await api("POST /api/projects/:projectId/notes", { params: { projectId }, body: { path: "メモ/思いつき.md" } });
  const { call } = await chatWithTools();
  assert.match(await call("move_note", { from: "メモ/思いつき.md", to: "タスク/タスク候補/思いつき.md" }), /動かしました/);
  assert.match(await call("move_note", { from: "タスク/タスク候補/思いつき.md", to: "タスク/タスク候補/アイデア/思いつき.md" }), /動かしました/);
  const moved = (await board()).candidates.find((i) => i.path === "アイデア/思いつき.md");
  assert.equal(moved?.added_by, "ai");
  assert.deepEqual(
    moved?.events.map((e) => [e.actor, e.detail]),
    [
      ["ai", { kind: "added", path: "思いつき.md" }],
      ["ai", { kind: "moved", from: "思いつき.md", to: "アイデア/思いつき.md" }],
    ],
  );
  // 共通のチャットが利用者のプロジェクトのタスク候補に作ったノートも、AI が入れた候補
  const common = store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });
  const fromCommon = await chatWithTools(common.id);
  assert.match(await fromCommon.call("write_project_note", { project: "p", path: "タスク/タスク候補/共通から.md", content: "本文" }), /作りました/);
  assert.equal((await board()).candidates.find((i) => i.path === "共通から.md")?.added_by, "ai");
});

test("共通のチャット: ほかのプロジェクトのタスクを読め、書くときは設定に従って聞き（断れば変えない）、つなげない。プロジェクトのチャットはほかを指せない", async () => {
  const { store, tools, projectId, create, detail, chatWithTools } = setupTools();
  const common = store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });
  const n = await create("設計");
  const { call } = await chatWithTools(common.id);
  assert.match(await call("list_tasks", { project: "p" }), /- 0001 設計［仕様作成］/);
  assert.match(await call("read_task", { number: n, project: projectId }), /このチャットはほかのプロジェクトのチャットなので、このタスクにはつなげません（.*move_workplace の project.*create_chat の project/);

  assert.match(await call("edit_task", { kind: "add_step", number: n, text: "調べる", project: "p" }), /^タスク p 0001「設計」の実行のリストにステップ「調べる」/);
  assert.equal(tools.asked.at(-1)?.project, "p");
  tools.answer(() => ({ action: "deny", message: "やめて" }));
  await assert.rejects(call("edit_task", { kind: "add_step", number: n, text: "作る", project: "p" }), /利用者が断りました: やめて/);
  assert.deepEqual(
    (await detail(n)).steps.map((s) => s.text),
    ["調べる"],
  );
  await assert.rejects(call("link_chat", { number: n, project: "p" }), /このタスクにはつなげません/);

  const own = await chatWithTools();
  await assert.rejects(own.call("list_tasks", { project: "共通" }), /プロジェクトのチャットからは、ほかのプロジェクトを指せません/);
});

test("共通のチャット: ほかのプロジェクトのタスクは番号の前にプロジェクトの名前を付けて伝え（ツールの結果・指示に添える確かめ）、共通のタスクは番号だけ", async () => {
  const t = setupTools();
  const { api, store, provider, create, addStep, chatWithTools } = t;
  const common = store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });
  const n = await create("設計");
  await addStep(n, "調べる");
  const own = (await api("POST /api/projects/:projectId/tasks", { params: { projectId: common.id }, body: { name: "共通の作業" } })).body.task.number as number;
  const { chatId, call } = await chatWithTools(common.id);

  const proposed = await call("propose_task", { kind: "confirm_steps", number: n, project: "p" });
  assert.match(proposed, /^タスク p 0001 の「実装待ちにする」（確かめ ID: \d+）を出しました/);
  await assert.rejects(call("check_step", { number: n, step_id: 999, project: "p" }), /タスク p 0001「設計」にステップ ID 999 はありません/);
  assert.match(await call("edit_task", { kind: "add_step", number: own, text: "まとめる" }), /^タスク 0001「共通の作業」の実行のリストにステップ「まとめる」/);

  // 指示に添える確かめも、ほかのプロジェクトのものは名前を付ける
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "続き" } });
  await untilIdle(t, chatId);
  assert.match(provider.lastTurnContext ?? "", new RegExp(`  - タスク p 0001 の「実装待ちにする」（確かめ ID: ${proposalIdOf(proposed)}）`));
});

test("参考資料のタスク: 共通のチャットは ref_project でほかのプロジェクトのタスクも足せ（書く先がほかのプロジェクトなら聞く）、read_task は読み手から見た番号で出す。プロジェクトのチャットはほかを指せず、名前も見ない", async () => {
  const { api, store, tools, projectId, create, chatWithTools } = setupTools();
  const common = store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });
  const n = await create("設計");
  const m = await create("下調べ");
  const own = (await api("POST /api/projects/:projectId/tasks", { params: { projectId: common.id }, body: { name: "共通の作業" } })).body.task.number as number;
  const { call } = await chatWithTools(common.id);
  const asked = tools.asked.length;
  // 共通のタスクへ足すのは共通の中なので聞かない
  assert.match(await call("edit_task", { kind: "add_ref", number: own, ref_kind: "task", target: String(n), ref_project: "p" }), /^タスク 0001「共通の作業」の参考資料にタスク p 0001「設計」（ID \d+）を足しました。$/);
  assert.equal(tools.asked.length, asked);
  // p のタスクへ足すのはほかのプロジェクトへの書き込みなので、設定に従って聞く（ref_project を省けば同じプロジェクトのタスク）
  assert.match(await call("edit_task", { kind: "add_ref", number: n, project: "p", ref_kind: "task", target: String(own), ref_project: "共通" }), /^タスク p 0001「設計」の参考資料にタスク 0001「共通の作業」/);
  assert.equal(tools.asked.length, asked + 1);
  assert.match(await call("edit_task", { kind: "add_ref", number: n, project: "p", ref_kind: "task", target: String(m) }), /参考資料にタスク p 0002「下調べ」/);
  // 自分自身・同じ先・番号でない先・タスクでない種類の ref_project・ないタスクは、聞く前に断る
  const before = tools.asked.length;
  await assert.rejects(call("edit_task", { kind: "add_ref", number: n, project: "p", ref_kind: "task", target: String(n) }), /タスク自身は参考資料にできません/);
  await assert.rejects(call("edit_task", { kind: "add_ref", number: n, project: "p", ref_kind: "task", target: String(m) }), /もう参考資料にあります/);
  await assert.rejects(call("edit_task", { kind: "add_ref", number: own, ref_kind: "task", target: `${projectId}:${n}` }), /target はタスクの番号だけです/);
  await assert.rejects(call("edit_task", { kind: "add_ref", number: own, ref_kind: "url", target: "https://example.com/", ref_project: "p" }), /ref_project は ref_kind: task のときだけ/);
  await assert.rejects(call("edit_task", { kind: "add_ref", number: own, ref_kind: "task", target: "99", ref_project: "p" }), /タスク p 0099 は見つかりません/);
  assert.equal(tools.asked.length, before);
  // 共通のチャットから p のタスクを読むと、同じ p のタスクにも名前を付け、共通のタスクは番号だけ
  const read = await call("read_task", { number: n, project: "p" });
  assert.match(read, /\n {2}- ID \d+ タスク「0001 共通の作業」/);
  assert.match(read, /\n {2}- ID \d+ タスク「p 0002 下調べ」/);

  const projectChat = await chatWithTools();
  await assert.rejects(projectChat.call("edit_task", { kind: "add_ref", number: m, ref_kind: "task", target: String(own), ref_project: "共通" }), /プロジェクトのチャットからは、ほかのプロジェクトを指せません/);
  const fromProject = await projectChat.call("read_task", { number: n });
  assert.match(fromProject, /\n {2}- ID \d+ ほかのプロジェクトのタスク（このチャットからは読めません）/);
  assert.match(fromProject, /\n {2}- ID \d+ タスク「0002 下調べ」/);
});

test("propose_task の edit_steps: 実装後レビュー待ち以降は実装待ち・実装中の案内文で断る", async () => {
  const { create, addStep, accept, chatWithTools } = setupTools();
  const n = await create("実装");
  const s1 = await addStep(n, "書く");
  const { call } = await chatWithTools();
  const confirmId = proposalIdOf(await call("propose_task", { kind: "confirm_steps", number: n }))!;
  await accept(confirmId);
  await call("edit_task", { kind: "state", number: n, state: "implementing" });
  await call("check_step", { number: n, step_id: s1 });
  await call("edit_task", { kind: "state", number: n, state: "impl_review_waiting" });
  await assert.rejects(call("propose_task", { kind: "edit_steps", number: n, remove: [s1] }), /確定したステップを変えられるのは実装待ち・実装中のタスクだけ/);
});

test("edit_task の state: 同一プロジェクトのチャットから実装中へ移したときだけ実装作業場所を記録し、共通チャットからは記録しない", async () => {
  const t = setupTools();
  const { store, create, detail, addStep, accept, chatWithTools } = t;
  const common = store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });

  // 1. 同一プロジェクトからの state: implementing は本体として記録される
  const n1 = await create("同プロ実装");
  await addStep(n1, "書く");
  const { call: ownCall } = await chatWithTools();
  const p1 = proposalIdOf(await ownCall("propose_task", { kind: "confirm_steps", number: n1 }))!;
  await accept(p1);
  await ownCall("edit_task", { kind: "state", number: n1, state: "implementing" });
  assert.deepEqual((await detail(n1)).impl_workplace, { kind: "main", recorded: true });

  // 2. 共通プロジェクト（別プロジェクト）のチャットから state: implementing に移しても実装作業場所は未記録のまま
  const n2 = await create("共通から状態変更");
  await addStep(n2, "書く");
  const p2 = proposalIdOf(await ownCall("propose_task", { kind: "confirm_steps", number: n2 }))!;
  await accept(p2);
  const { call: commonCall } = await chatWithTools(common.id);
  await commonCall("edit_task", { kind: "state", number: n2, project: "p", state: "implementing" });
  const d2 = await detail(n2);
  assert.equal(d2.task.state, "implementing");
  assert.deepEqual(d2.impl_workplace, { kind: "unavailable", reason: "unknown", worktree_path: null, recorded: false });
});
