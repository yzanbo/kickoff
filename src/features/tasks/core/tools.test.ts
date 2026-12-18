// AI のツール: タスクの一覧・1 件を読む・チャットをつなぐ / 外す・タスクを変える・ステップのチェック（聞かずにしてよいこと・チェックの付いたステップは変えない・
// 一覧は既定で完了・取消を除く）と、AI に見せないノートの場所を指す参考資料を渡さない・足させないこと。確かめ・タスク候補・作る・共通のチャットは tools.proposals.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import type { TaskDetail, TaskEvent } from "@shared/tasks/types";
import { sendAndWait } from "@/features/chat/core/testing";
import { setup, watchTools } from "@/app/core/testing/testServer";

/** タスクの機能を組み立て、チャットから AI のツールを呼ぶ形を返す */
function setupTools() {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const notesDir = path.join(t.noteFake.defaultDir, t.project.name);
  const tools = watchTools(t, t.mcpTools);
  const create = async (name: string) => (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).body.task.number as number;
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body as TaskDetail;
  const addStep = (number: number, text: string) => t.api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number }, body: { text } });
  /** 人がメニューから実装待ちにする */
  const toWaiting = (number: number) => t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body: { state: "impl_waiting", via: "menu" } });
  /** 新しいチャットで 1 回送り、その作業のツール（呼ぶのはそのチャットから） */
  const chatWithTools = async () => {
    const chatId = await sendAndWait(t, { projectId, text: "x" });
    const servers = tools.lastTools();
    return { chatId, names: tools.names(servers), call: (name: string, args: Record<string, unknown> = {}) => tools.call(name, args, servers) };
  };
  /** 記録の最後の 1 件（人か AI かと中身） */
  const lastEvent = async (number: number): Promise<TaskEvent> => (await detail(number)).events.at(-1)!;
  return { ...t, projectId, notesDir, root: path.join(notesDir, "タスク"), create, detail, addStep, toWaiting, chatWithTools, lastEvent };
}

test("8 つのツールをどのチャットにも出す。一覧は既定で完了・取消を除き（頼まれたら理由付きで出す）、探せて、タスク候補も並ぶ", async () => {
  const { api, projectId, create, chatWithTools } = setupTools();
  await create("設計");
  await create("実装");
  const old = await create("古い案");
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: old }, body: { state: "cancelled", via: "menu", cancel_reason: "やめた" } });
  await api("POST /api/projects/:projectId/candidates", { params: { projectId }, body: { title: "思いつき", heading: "アイデア" } });
  const { names, call } = await chatWithTools();
  for (const name of ["list_tasks", "read_task", "edit_candidate", "create_task", "edit_task", "check_step", "link_chat", "propose_task"]) assert.ok(names.includes(name), name);

  const list = await call("list_tasks");
  assert.match(list, /- 0001 設計［仕様作成］\n- 0002 実装［仕様作成］/);
  assert.ok(!list.includes("古い案"));
  assert.match(list, /完了・取消の 1 件は除いています/);
  assert.match(list, /- アイデア\/思いつき\.md/);
  assert.match(await call("list_tasks", { include_closed: true }), /- 0003 古い案［取消］ 取消の理由: やめた/);
  const found = await call("list_tasks", { query: "実装" });
  assert.ok(found.includes("0002 実装") && !found.includes("0001 設計"), found);
});

test("read_task: 状態・フォルダ・ステップと参考資料の ID・このチャットとのつながりと次にすることを返し、読むだけではつながない", async () => {
  const { api, projectId, root, create, detail, addStep, chatWithTools } = setupTools();
  const n = await create("設計");
  const s1 = (await addStep(n, "調べる")).body.steps[0].id as number;
  await api("POST /api/projects/:projectId/tasks/:number/refs", { params: { projectId, number: n }, body: { kind: "url", target: "https://example.com/", memo: "仕様" } });
  const { call } = await chatWithTools();
  const text = await call("read_task", { number: n });
  assert.match(text, /^タスク「0001 設計」（プロジェクト「p」）\n- 状態: 仕様作成\n/);
  assert.match(text, /- いまのリスト「実装 1」（\[x\] はチェック済み。完了条件の行がまだありません/);
  assert.ok(text.includes(`\`${path.join(root, "0001_設計")}\``), text);
  assert.ok(text.includes(`[ ] ID ${s1}: 調べる`), text);
  assert.match(text, /- ID \d+ URL https:\/\/example\.com\/ — 仕様/);
  assert.match(text, /- このチャット: どのタスクにもつながっていません。.*link_chat でつないでください（読むだけではつながりません）/);
  assert.match(text, /仕様作成のタスクです。.*confirm_steps/);
  assert.deepEqual((await detail(n)).chats, []);
  await assert.rejects(call("read_task", { number: 9 }), /タスク 9 が見つかりません/);
});

test("link_chat: 呼んだチャットだけをつなぎ（記録は AI）、ほかのタスクにつながっていればつなぎ替えの確かめを案内して断る。外すのも呼んだチャット", async () => {
  const { create, detail, chatWithTools, lastEvent } = setupTools();
  const a = await create("前");
  const b = await create("後");
  const { chatId, call } = await chatWithTools();
  assert.equal(await call("link_chat", { number: a }), "このチャットをタスク 0001「前」につなぎました。");
  assert.deepEqual(
    (await detail(a)).chats.map((c) => [c.id, c.task?.link]),
    [[chatId, "direct"]],
  );
  assert.deepEqual(await lastEvent(a).then((e) => [e.actor, e.detail.kind]), ["ai", "chat_linked"]);
  assert.match(await call("link_chat", { number: a }), /もうタスク 0001「前」につながっています/);
  await assert.rejects(call("link_chat", { number: b }), /タスク 0001「前」につながっています。つなぎ替えるなら、propose_task の relink_chat/);
  assert.match(await call("read_task", { number: b }), /- このチャット: タスク 0001「前」につながっています。.*relink_chat/);
  assert.match(await call("read_task", { number: a }), /- このチャット: このタスクにつながっています（直につないだ）/);

  assert.equal(await call("link_chat", { number: a, action: "unlink" }), "このチャットをタスク 0001「前」から外しました。");
  assert.deepEqual((await detail(a)).chats, []);
  assert.deepEqual(await lastEvent(a).then((e) => [e.actor, e.detail.kind]), ["ai", "chat_unlinked"]);
  await assert.rejects(call("link_chat", { number: a, action: "unlink" }), /つながっていないチャット/);
});

test("edit_task: チェックのないステップは確定のあとも書く・直す・消す、チェックの付いたステップは直さない・消さない・外さない（利用者に伝えるよう案内）。状態は聞かずに移す", async () => {
  const { create, detail, toWaiting, chatWithTools, lastEvent, notifications, notifyFake } = setupTools();
  const n = await create("設計");
  const { chatId, call } = await chatWithTools();
  const idOf = (text: string) => Number(/（ID (\d+)）/.exec(text)![1]);
  const first = idOf(await call("edit_task", { kind: "add_step", number: n, text: "調べる" }));
  const second = idOf(await call("edit_task", { kind: "add_step", number: n, text: "作る" }));
  const head = idOf(await call("edit_task", { kind: "add_step", number: n, text: "準備", after: null }));
  assert.match(await call("edit_task", { kind: "edit_step", number: n, step_id: first, text: "よく調べる" }), /「よく調べる」に直しました/);
  assert.match(await call("edit_task", { kind: "remove_step", number: n, step_id: second }), /「作る」を消しました/);
  assert.deepEqual(
    (await detail(n)).steps.map((s) => [s.id, s.text]),
    [
      [head, "準備"],
      [first, "よく調べる"],
    ],
  );
  // ステップの変更は、AI が変えたと記録に残す
  assert.deepEqual(
    (await detail(n)).events.flatMap((e) => (e.detail.kind.startsWith("step") ? [`${e.actor}:${e.detail.kind}`] : [])),
    ["ai:step_added", "ai:step_added", "ai:step_added", "ai:step_edited", "ai:step_removed"],
  );
  await assert.rejects(call("edit_task", { kind: "edit_step", number: n, step_id: 999, text: "x" }), /ステップ ID 999 はありません/);
  await assert.rejects(call("edit_task", { kind: "add_step", number: n }), /kind: add_step には text が要ります/);
  await assert.rejects(call("edit_task", { kind: "state", number: n }), /kind: state には state が要ります/);

  await toWaiting(n);
  const move = (state: TaskState) => call("edit_task", { kind: "state", number: n, state });
  assert.equal(await move("implementing"), "タスク 0001「設計」を実装中にしました。");
  assert.equal((await detail(n)).task.state, "implementing");
  assert.deepEqual(await lastEvent(n).then((e) => [e.actor, e.detail]), ["ai", { kind: "state", from: "impl_waiting", to: "implementing", reason: null }]);
  // 確定したあとも、チェックのないステップは直せる。位置を指定せずに足す行は、完了条件の行（実装中に入ったときに付けたいちばん下の行）の上に入る
  assert.match(await call("edit_task", { kind: "edit_step", number: n, step_id: first, text: "もっと調べる" }), /「もっと調べる」に直しました/);
  assert.match(await call("edit_task", { kind: "add_step", number: n, text: "仕上げる" }), /の「実装 1」にステップ「仕上げる」/);
  const goals = async () => (await detail(n)).steps.map((s) => [s.text, s.is_goal]);
  assert.deepEqual(await goals(), [
    ["準備", false],
    ["仕上げる", false],
    ["もっと調べる", true],
  ]);
  // goal: true で足すと、いちばん下に入って完了条件が移る。set_goal は並びを変えずに付け替える
  assert.match(await call("edit_task", { kind: "add_step", number: n, text: "動くこと", goal: true }), /（完了条件。前の完了条件の印は外れました）/);
  await assert.rejects(call("edit_task", { kind: "add_step", number: n, text: "x", goal: true, after: head }), /after を付けずに/);
  assert.deepEqual((await goals()).at(-1), ["動くこと", true]);
  assert.match(await call("edit_task", { kind: "set_goal", number: n, step_id: first }), /の「実装 1」の完了条件を、ステップ ID \d+「もっと調べる」にしました/);
  assert.match(await call("edit_task", { kind: "set_goal", number: n, step_id: first }), /もう「実装 1」の完了条件です/);
  assert.deepEqual(await lastEvent(n).then((e) => [e.actor, e.detail]), ["ai", { kind: "step_goal", text: "もっと調べる" }]);
  // チェックの付いたステップは、AI は直さない・消さない（誤りは利用者に伝える）。完了条件の付け替えは文もチェックも変えないので、できる
  await call("check_step", { number: n, step_id: head });
  const refused = new RegExp(`ステップ ID ${head} はチェック済みなので、AI は変えられません。誤りに気づいたら、チャットで利用者に伝えてください`);
  await assert.rejects(call("edit_task", { kind: "edit_step", number: n, step_id: head, text: "x" }), refused);
  await assert.rejects(call("edit_task", { kind: "remove_step", number: n, step_id: head }), refused);
  assert.match(await call("edit_task", { kind: "set_goal", number: n, step_id: head }), /完了条件を、ステップ ID \d+「準備」にしました/);
  assert.match(await move("implementing"), /もう実装中です/);
  // 終えたら実装後レビュー待ち・レビューを始める・終えたら実装後レビュー確認へ、聞かずに移す
  assert.match(await move("impl_review_waiting"), /を実装後レビュー待ちにしました。実装後レビューを頼むか/);
  // 人の番へ移した作業が終わったら、この Mac の完了の通知の本文に 1 行添える（読んだら忘れる）
  notifications.turnEnded(chatId, "completed");
  assert.equal(notifyFake.notified.at(-1)?.body.split("\n").at(-1), "タスク 0001 は実装後レビュー待ちです");
  notifications.turnEnded(chatId, "completed");
  assert.doesNotMatch(notifyFake.notified.at(-1)?.body ?? "", /タスク 0001/);
  assert.match(await move("impl_reviewing"), /を実装後レビュー中にしました。始めにいまの回のレビューの観点を書き/);
  assert.match(await move("impl_review_checking"), /を実装後レビュー確認にしました。/);
  // どの状態へも聞かずに移せる（流れを戻す・完了・取消も）
  assert.match(await move("implementing"), /を実装中にしました。/);
  // 仕様作成へ戻しても確定の記録は消さない
  assert.match(await move("spec_writing"), /を仕様作成にしました。ステップ・チェック・修正対象の印はそのままです/);
  assert.notEqual((await detail(n)).step_lists.at(0)?.confirmed_at ?? null, null);
  assert.match(await move("done"), /を完了にしました。/);
  assert.match(await call("edit_task", { kind: "state", number: n, state: "cancelled", reason: "要らなくなった" }), /を取消にしました。/);
  assert.equal((await detail(n)).task.cancel_reason, "要らなくなった");
  assert.deepEqual(
    (await detail(n)).events.flatMap((e) => (e.detail.kind === "state" ? [`${e.actor}:${e.detail.from}→${e.detail.to}`] : [])),
    [
      "user:spec_writing→impl_waiting",
      "ai:impl_waiting→implementing",
      "ai:implementing→impl_review_waiting",
      "ai:impl_review_waiting→impl_reviewing",
      "ai:impl_reviewing→impl_review_checking",
      "ai:impl_review_checking→implementing",
      "ai:implementing→spec_writing",
      "ai:spec_writing→done",
      "ai:done→cancelled",
    ],
  );
});

test("edit_task の名前・取消の理由・参考資料（基の中の絶対パスは相対に直す）と、check_step（チェックした人は AI。実装中で全部入ったら実装後レビュー待ちへ移すよう案内）", async () => {
  const { root, notesDir, create, detail, addStep, toWaiting, chatWithTools, api, projectId, lastEvent } = setupTools();
  const n = await create("設計");
  const { call } = await chatWithTools();
  assert.match(await call("edit_task", { kind: "rename", number: n, name: "基本設計" }), /名前を「基本設計」に変えました/);
  assert.equal(fs.existsSync(path.join(root, "0001_基本設計")), true);
  await call("edit_task", { kind: "cancel_reason", number: n, reason: "下書きの理由" });
  assert.equal((await detail(n)).task.cancel_reason, "下書きの理由");

  fs.mkdirSync(path.join(notesDir, "仕様"), { recursive: true });
  // まだないノートも足せるが、見つからないと添える
  assert.match(
    await call("edit_task", { kind: "add_ref", number: n, ref_kind: "note", target: path.join(notesDir, "仕様", "画面.md"), memo: "画面の案" }),
    /ノート「仕様\/画面\.md」（ID \d+）を足しました。ただし、いまは見つかりません/,
  );
  await call("edit_task", { kind: "add_ref", number: n, ref_kind: "url", target: "https://example.com/" });
  const refs = (await detail(n)).refs;
  assert.deepEqual(
    refs.map((r) => [r.kind, r.target, r.memo]),
    [
      ["note", "仕様/画面.md", "画面の案"],
      ["url", "https://example.com/", null],
    ],
  );
  assert.match(await call("read_task", { number: n }), /- ID \d+ ノート `.*仕様\/画面\.md`（見つかりません。名前を変えた・動かした・消したなど） — 画面の案/);
  assert.match(await call("edit_task", { kind: "remove_ref", number: n, ref_id: refs[1].id }), /外しました/);
  assert.equal((await detail(n)).refs.length, 1);
  assert.deepEqual(await lastEvent(n).then((e) => [e.actor, e.detail]), ["ai", { kind: "ref_removed", ref_kind: "url", target: "https://example.com/", title: null, project: null }]);

  const s1 = (await addStep(n, "調べる")).body.steps[0].id as number;
  const s2 = (await addStep(n, "作る")).body.steps[1].id as number;
  await toWaiting(n);
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "implementing", via: "start" } });
  assert.match(await call("check_step", { number: n, step_id: s1 }), /「調べる」のチェックを入れました（1\/2）。$/);
  assert.deepEqual(
    (await detail(n)).steps.map((s) => s.checked_by),
    ["ai", null],
  );
  assert.match(await call("check_step", { number: n, step_id: s2 }), /（2\/2）。全部のステップにチェックが入りました。.*edit_task の state で実装後レビュー待ち/);
  assert.match(await call("check_step", { number: n, step_id: s2 }), /もうチェックが入っています/);
  // チェックの付いたステップのチェックは、AI は外さない（外すのは利用者）
  await assert.rejects(call("check_step", { number: n, step_id: s1, checked: false }), new RegExp(`ステップ ID ${s1} はチェック済みなので、AI は変えられません`));
  assert.deepEqual(await lastEvent(n).then((e) => [e.actor, e.detail]), ["ai", { kind: "step_checked", text: "作る", checked: true }]);
});

test("AI に見せないノートの場所: 指す参考資料は read_task に出さず、AI からは足せない（リンクで中を指しても）", async () => {
  const { api, projectId, notesDir, notes, create, chatWithTools } = setupTools();
  const hidden = path.join(notes.hiddenDirs()[0], "p");
  fs.mkdirSync(hidden, { recursive: true });
  fs.writeFileSync(path.join(hidden, "秘密.md"), "# 秘密");
  fs.mkdirSync(notesDir, { recursive: true });
  fs.symlinkSync(hidden, path.join(notesDir, "リンク"));
  const n = await create("設計");
  // 人は画面から足せる（AI には渡さない）
  assert.equal((await api("POST /api/projects/:projectId/tasks/:number/refs", { params: { projectId, number: n }, body: { kind: "note", target: "リンク/秘密.md", memo: "人のメモ" } })).status, 201);
  const { call } = await chatWithTools();
  const text = await call("read_task", { number: n });
  assert.ok(!text.includes("秘密") && !text.includes("人のメモ"), text);
  await assert.rejects(call("edit_task", { kind: "add_ref", number: n, ref_kind: "note", target: "リンク/秘密.md" }), /AI に見せないノート/);
  await assert.rejects(call("edit_task", { kind: "add_ref", number: n, ref_kind: "file", target: path.join(hidden, "秘密.md") }), /AI に見せないノート/);
});

test("open_note の探し直し: 外で名前を変える前の場所・「タスク/」へ移す前の場所でも、同じ番号のタスクのいまのフォルダ（同じ名前のファイルは新しい名前）で開く", async () => {
  const { root, create, chatWithTools } = setupTools();
  const n = await create("設計");
  // Finder で名前を変えた（中の同じ名前のファイルも）。置き場を読み直す前に AI が古い場所で開こうとする
  fs.renameSync(path.join(root, "0001_設計", "設計.md"), path.join(root, "0001_設計", "仕様.md"));
  fs.renameSync(path.join(root, "0001_設計"), path.join(root, "0001_仕様"));
  const { call } = await chatWithTools();
  assert.match(await call("open_note", { path: "タスク/0001_設計/設計.md" }), /「タスク\/0001_設計\/設計\.md」は見つからなかったため、同じ番号のタスクのフォルダのノート「タスク\/0001_仕様\/仕様\.md」を/);
  assert.match(await call("open_note", { path: "開発履歴/0001_【仕様済】設計/【仕様済】設計.md" }), /ノート「タスク\/0001_仕様\/仕様\.md」を/);
  // 番号のタスクがない・中にないものは見つからないまま
  await assert.rejects(call("open_note", { path: "開発履歴/0009_ない/ない.md" }), /見つかりません/);
  await assert.rejects(call("open_note", { path: "タスク/0001_設計/ない.md" }), /見つかりません/);
  assert.equal(n, 1);
});

test("レビューの観点: 確定のあとも聞かずに書き直す・直す・消す。チェックはリストの行にも観点にも入る", async () => {
  const { create, detail, toWaiting, chatWithTools } = setupTools();
  const n = await create("設計");
  const { call } = await chatWithTools();
  const idOf = (text: string) => Number(/（ID (\d+)）/.exec(text)![1]);
  const run = idOf(await call("edit_task", { kind: "add_step", number: n, text: "作る" }));
  await toWaiting(n);
  const move = (state: TaskState) => call("edit_task", { kind: "state", number: n, state });
  await move("implementing");
  await call("check_step", { number: n, step_id: run });
  await move("impl_review_waiting");
  await move("impl_reviewing");
  assert.match(await call("read_task", { number: n }), /- レビューの観点: まだありません（edit_task の write_review_steps/);
  assert.match(await call("edit_task", { kind: "write_review_steps", number: n, texts: ["仕様", "テスト"] }), /レビューのリストを書き直しました/);
  // 新しいチャットでやり直すと書き直す（前のリストとチェックは消える）
  await call("edit_task", { kind: "write_review_steps", number: n, texts: ["仕様どおりか", "テスト"] });
  const added = idOf(await call("edit_task", { kind: "add_step", number: n, text: "文書", step_kind: "review" }));
  const review = (await detail(n)).steps.filter((s) => s.kind === "review");
  assert.deepEqual(
    review.map((s) => s.text),
    ["仕様どおりか", "テスト", "文書"],
  );
  assert.match(await call("edit_task", { kind: "edit_step", number: n, step_id: added, text: "文書と説明" }), /「文書と説明」に直しました/);
  assert.match(await call("edit_task", { kind: "remove_step", number: n, step_id: added }), /を消しました/);
  // ステップの書き換えの確かめは出さない（チェックのないステップは AI が直に直す）
  await assert.rejects(call("propose_task", { kind: "edit_steps", number: n, remove: [review.at(0)!.id] }), /edit_task の edit_step・remove_step で直してください/);
  assert.match(await call("check_step", { number: n, step_id: review.at(0)!.id }), /レビューの観点のステップ .*（1\/2）/);
  assert.match(await call("check_step", { number: n, step_id: review.at(1)!.id }), /全部見ました。.*add_finding \/ update_finding.*実装後レビュー確認（impl_review_checking）/);
  assert.equal((await detail(n)).task.steps_checked, 2);
  assert.deepEqual(
    (await detail(n)).events.flatMap((e) => (e.detail.kind === "review_steps_written" ? [`${e.actor}:${e.detail.count}`] : [])),
    ["ai:2", "ai:2"],
  );

  // 仕様作成へ戻しても新しい回もリストも作らない（確定も消さない）
  await move("impl_review_checking");
  assert.match(await move("spec_writing"), /ステップ・チェック・修正対象の印はそのままです/);
  const back = await detail(n);
  assert.deepEqual([back.task.round, back.step_lists.length, back.steps.find((s) => s.id === run)?.checked_by], [1, 1, "ai"]);
  assert.match(await call("read_task", { number: n }), /- 仕様作成のタスクです。/);
});
