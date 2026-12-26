// AI のツール: 確かめを出す（待たせない・印の ID・置き換わる・押せないものは理由と次にすること・なくした種類は受け付けない）・タスク候補（ノートの道で入れたものも記録は AI）・
// タスクを作る・共通のチャットがほかのプロジェクトのタスクを読む / 書く（設定に従って聞く・つなげない）。読む・つなぐ・変えるは tools.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { z } from "zod";
import { proposalIdOf } from "@shared/tasks/tools";
import type { TaskBoard, TaskDetail, TaskProposal } from "@shared/tasks/types";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { sendAndWait, untilIdle } from "@/features/chat/core/testing";
import { setup, watchTools } from "@/app/core/testing/testServer";

/** タスクの機能を組み立て、チャットから AI のツールを呼ぶ形を返す */
function setupTools() {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const root = path.join(t.noteFake.defaultDir, t.project.name, "_tasks");
  const tools = watchTools(t, t.mcpTools);
  const create = async (name: string) => (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).body.task.number as number;
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body as TaskDetail;
  const board = async () => (await t.api("GET /api/projects/:projectId/tasks", { params: { projectId } })).body as TaskBoard;
  const addStep = async (number: number, text: string) => ((await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number }, body: { text } })).body as TaskDetail).steps.at(-1)!.id;
  const accept = (id: number) => t.api("POST /api/projects/:projectId/task-proposals/:proposalId/accept", { params: { projectId, proposalId: id }, body: {} });
  const proposal = async (id: number) => (await t.api("GET /api/task-proposals/:proposalId", { params: { proposalId: id } })).body as TaskProposal;
  /** 人がメニューで実装待ちにする */
  const toWaiting = (number: number) => t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body: { state: "impl_waiting", via: "menu" } });
  /** 新しいチャット（projectIdOf を省けばこのプロジェクト）で 1 回送り、その作業のツール */
  const chatWithTools = async (projectIdOf = projectId) => {
    const chatId = await sendAndWait(t, { projectId: projectIdOf, text: "x" });
    const servers = tools.lastTools();
    return { chatId, call: (name: string, args: Record<string, unknown> = {}) => tools.call(name, args, servers) };
  };
  return { ...t, projectId, root, tools, create, detail, board, addStep, accept, proposal, toWaiting, chatWithTools };
}

test("propose_task: 出した確かめは待たせずに残り、結果に確かめの印が付く。同じ種類は置き換わり、押せない・足りないものは理由と次にすることを返す", async () => {
  const { api, projectId, board, accept, proposal, chatWithTools } = setupTools();
  await api("POST /api/projects/:projectId/candidates", { params: { projectId }, body: { title: "案" } });
  const { chatId, call } = await chatWithTools();
  const first = await call("propose_task", { kind: "candidate_cancel", candidate_path: "案.md", reason: "重複", note: "別の候補と同じです" });
  assert.match(first, /^タスク候補「案\.md」の「候補を取消にする」（確かめ ID: \d+）を出しました。押すのは利用者です/);
  const firstId = proposalIdOf(first)!;
  const made = await proposal(firstId);
  assert.deepEqual([made.status, made.chat_id, made.payload, made.note], ["pending", chatId, { kind: "candidate_cancel", reason: "重複" }, "別の候補と同じです"]);
  assert.equal((await board()).candidates.find((i) => i.path === "案.md")?.pending_proposals, 1);

  const second = await call("propose_task", { kind: "candidate_cancel", candidate_path: "案.md", reason: "別の案にする" });
  assert.match(second, /前に出した同じ種類の確かめと置き換えました/);
  assert.equal((await proposal(firstId)).status, "replaced");
  await assert.rejects(call("propose_task", { kind: "candidate_cancel", candidate_path: "案.md" }), /kind: candidate_cancel には reason が要ります/);
  await assert.rejects(call("propose_task", { kind: "candidate_done" }), /kind: candidate_done には candidate_path が要ります/);
  await assert.rejects(call("propose_task", { kind: "relink_chat" }), /kind: relink_chat には number が要ります/);

  // 押すのは人。取消にした候補には、もう候補の確かめは出せない（戻すのは利用者）
  assert.equal((await accept(proposalIdOf(second)!)).status, 200);
  assert.equal((await board()).candidates.find((i) => i.path === "案.md")?.state, "cancelled");
  await assert.rejects(
    call("propose_task", { kind: "candidate_done", candidate_path: "案.md" }),
    /タスク候補「案\.md」はいま取消なので、「候補を完了にする」の確かめは出せません（完了にできるのはまだ完了・取消にしていない候補だけ/,
  );
});

test("propose_task: なくした種類（状態の確かめ・ステップを変える）は入力の検証で断る。状態は確かめを出さずに edit_task の state で移す", async () => {
  const { tools, create, detail, addStep, chatWithTools } = setupTools();
  const n = await create("設計");
  const s1 = await addStep(n, "調べる");
  const { call } = await chatWithTools();
  // MCP の入口（aiTools/host.ts）がツールを呼ぶ前に通す検証と同じもの（テストの call はこれを通さずに呼ぶ）
  const shape = tools
    .lastTools()
    .flatMap((server) => server.tools)
    .find((tool) => tool.name === "propose_task")?.shape;
  const accepts = (input: Record<string, unknown>) => z.object(shape ?? {}).safeParse(input).success;
  assert.equal(accepts({ kind: "relink_chat", number: n }), true);
  assert.equal(accepts({ kind: "candidate_cancel", candidate_path: "案.md", reason: "重複" }), true);
  for (const input of [
    { kind: "confirm_steps", number: n },
    { kind: "edit_steps", number: n, remove: [s1] },
    { kind: "done", number: n },
    { kind: "cancel", number: n, reason: "やめた" },
    { kind: "restore", number: n },
  ])
    assert.equal(accepts(input), false, input.kind);
  // チャットで頼まれたら、確かめを出さずに移す（実装待ち・取消・取消から戻す）
  const stateOf = async () => (await detail(n)).task.state;
  await call("edit_task", { kind: "state", number: n, state: "impl_waiting" });
  assert.equal(await stateOf(), "impl_waiting");
  await call("edit_task", { kind: "state", number: n, state: "cancelled", reason: "やめた" });
  assert.deepEqual([await stateOf(), (await detail(n)).task.cancel_reason], ["cancelled", "やめた"]);
  await call("edit_task", { kind: "state", number: n, state: "spec_writing" });
  assert.equal(await stateOf(), "spec_writing");
  assert.deepEqual((await detail(n)).proposals, []);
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
  assert.equal(fs.readFileSync(path.join(root, "_candidates", "アイデア", "思いつき.md"), "utf8"), "本文");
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

  assert.match(await call("create_task", { name: "新しい" }), /^タスク 0001「新しい」を作りました（仕様作成。フォルダ: `.*0001_新しい`。仕様書は中の「_spec\/新しい\.md」）。番号と名前を利用者に伝えてください/);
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
  assert.equal(fs.existsSync(path.join(root, "0002_候補", "_spec", "候補.md")), true);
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
  assert.match(await call("move_note", { from: "メモ/思いつき.md", to: "_tasks/_candidates/思いつき.md" }), /動かしました/);
  assert.match(await call("move_note", { from: "_tasks/_candidates/思いつき.md", to: "_tasks/_candidates/アイデア/思いつき.md" }), /動かしました/);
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
  assert.match(await fromCommon.call("write_project_note", { project: "p", path: "_tasks/_candidates/共通から.md", content: "本文" }), /作りました/);
  assert.equal((await board()).candidates.find((i) => i.path === "共通から.md")?.added_by, "ai");
});

test("共通のチャット: ほかのプロジェクトのタスクを読め、書くときは設定に従って聞き（断れば変えない）、つなげない。プロジェクトのチャットはほかを指せない", async () => {
  const { store, tools, projectId, create, detail, chatWithTools } = setupTools();
  const common = store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });
  const n = await create("設計");
  const { call } = await chatWithTools(common.id);
  assert.match(await call("list_tasks", { project: "p" }), /- 0001 設計［仕様作成］/);
  assert.match(await call("read_task", { number: n, project: projectId }), /このチャットはほかのプロジェクトのチャットなので、このタスクにはつなげません（.*move_workplace の project.*create_chat の project/);

  assert.match(await call("edit_task", { kind: "add_step", number: n, text: "調べる", project: "p" }), /^タスク p 0001「設計」の「実装 1」にステップ「調べる」/);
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

test("共通のチャット: ほかのプロジェクトのタスク・タスク候補はプロジェクトの名前を付けて伝え（ツールの結果・指示に添える確かめ）、共通のタスクは番号だけ", async () => {
  const t = setupTools();
  const { api, projectId, store, provider, create, addStep, chatWithTools } = t;
  const common = store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });
  const n = await create("設計");
  await addStep(n, "調べる");
  await api("POST /api/projects/:projectId/candidates", { params: { projectId }, body: { title: "案" } });
  const own = (await api("POST /api/projects/:projectId/tasks", { params: { projectId: common.id }, body: { name: "共通の作業" } })).body.task.number as number;
  const { chatId, call } = await chatWithTools(common.id);

  const proposed = await call("propose_task", { kind: "candidate_done", candidate_path: "案.md", project: "p" });
  assert.match(proposed, /^p のタスク候補「案\.md」の「候補を完了にする」（確かめ ID: \d+）を出しました/);
  await assert.rejects(call("check_step", { number: n, step_id: 999, project: "p" }), /タスク p 0001「設計」にステップ ID 999 はありません/);
  assert.match(await call("edit_task", { kind: "add_step", number: own, text: "まとめる" }), /^タスク 0001「共通の作業」の「実装 1」にステップ「まとめる」/);

  // 指示に添える確かめも、ほかのプロジェクトのものは名前を付ける
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "続き" } });
  await untilIdle(t, chatId);
  assert.match(provider.lastTurnContext ?? "", new RegExp(`  - p のタスク候補「案\\.md」の「候補を完了にする」（確かめ ID: ${proposalIdOf(proposed)}）`));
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

test("edit_task の state: 同一プロジェクトのチャットから実装中へ移したときだけ実装作業場所を記録し、共通チャットからは記録しない", async () => {
  const t = setupTools();
  const { store, create, detail, addStep, toWaiting, chatWithTools } = t;
  const common = store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });

  // 1. 同一プロジェクトからの state: implementing は本体として記録される
  const n1 = await create("同プロ実装");
  await addStep(n1, "書く");
  const { call: ownCall } = await chatWithTools();
  await toWaiting(n1);
  await ownCall("edit_task", { kind: "state", number: n1, state: "implementing" });
  assert.deepEqual((await detail(n1)).impl_workplace, { kind: "main", recorded: true });

  // 2. 共通プロジェクト（別プロジェクト）のチャットから state: implementing に移しても実装作業場所は未記録のまま
  const n2 = await create("共通から状態変更");
  await addStep(n2, "書く");
  await toWaiting(n2);
  const { call: commonCall } = await chatWithTools(common.id);
  await commonCall("edit_task", { kind: "state", number: n2, project: "p", state: "implementing" });
  const d2 = await detail(n2);
  assert.equal(d2.task.state, "implementing");
  assert.deepEqual(d2.impl_workplace, { kind: "unavailable", reason: "unknown", worktree_path: null, recorded: false });
});
