// AI のツール: タスクの一覧・1 件を読む・チャットをつなぐ / 外す（子チャットは断る）・タスクを変える・ステップのチェック（聞かずにしてよいこと・チェックの付いたステップは変えない・
// 一覧は既定で完了・取消を除く）と、AI に見せないノートの場所を指す参考資料を渡さない・足させないこと。確かめ・タスク候補・作る・共通のチャットは tools.proposals.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { CHILD_CHAT_LINK_NOTE, CHILD_CHAT_UNLINK_NOTE, type TaskState } from "@shared/chat/chatTask";
import { FOLLOW_DESIGN } from "@shared/tasks/promptRules";
import type { TaskEvent } from "@shared/tasks/history";
import type { TaskDetail } from "@shared/tasks/types";
import { sendAndWait } from "@/features/chat/core/testing";
import { setup, watchTools } from "@/app/core/testing/testServer";

/** タスクの機能を組み立て、チャットから AI のツールを呼ぶ形を返す（withChildren なら子チャットも作れる） */
function setupTools(withChildren = false) {
  const t = setup({ features: withChildren ? ["tasks", "childChats"] : ["tasks"] });
  const projectId = t.project.id;
  const notesDir = path.join(t.noteFake.defaultDir, t.project.name);
  const tools = watchTools(t, t.mcpTools);
  const create = async (name: string) => (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).body.task.number as number;
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body as TaskDetail;
  const addStep = (number: number, text: string) => t.api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number }, body: { text } });
  /** 人がメニューから実装待ちにする */
  const toWaiting = (number: number) => t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body: { state: "impl_waiting", via: "menu" } });
  /** 新しいチャット（parentChatId があればその子チャット）で 1 回送り、その作業のツール（呼ぶのはそのチャットから） */
  const chatWithTools = async (parentChatId?: number) => {
    const chatId = await sendAndWait(t, { projectId, text: "x", parentChatId });
    const servers = tools.lastTools();
    return { chatId, names: tools.names(servers), call: (name: string, args: Record<string, unknown> = {}) => tools.call(name, args, servers) };
  };
  /** 記録の最後の 1 件（人か AI かと中身） */
  const lastEvent = async (number: number): Promise<TaskEvent> => (await detail(number)).events.at(-1)!;
  return { ...t, projectId, notesDir, root: path.join(notesDir, "_tasks"), create, detail, addStep, toWaiting, chatWithTools, lastEvent };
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
  assert.match(text, /仕様作成のタスクです（利用者と仕様を考えます）。仕様書は、タスクのフォルダの「_spec」の中の「タスクの名前.md」に書きます（ほかの名前の仕様書がもうあれば、それを直します）。仕様レビューを頼まれたら edit_task の state で仕様レビュー中（spec_reviewing）にしてから始め/);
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

test("子チャット: 親と同じタスクで、link_chat のつなぐ・外すと relink_chat は断り、create_task はタスクだけ作る。read_task は親から外してもらうよう案内する", async () => {
  const { detail, create, chatWithTools } = setupTools(true);
  const a = await create("親の");
  const b = await create("ほか");
  const parent = await chatWithTools();
  await parent.call("link_chat", { number: a });
  const child = await chatWithTools(parent.chatId);
  assert.match(await child.call("read_task", { number: a }), /- このチャット: このタスクにつながっています（親のチャットから引き継いだ）/);
  assert.match(await child.call("read_task", { number: b }), /- このチャット: 子チャットなので、親と同じタスクになります（いまはタスク 0001「親の」）。.*利用者に親から外してもらってください。/);
  await assert.rejects(child.call("link_chat", { number: b }), new RegExp(CHILD_CHAT_LINK_NOTE));
  await assert.rejects(child.call("link_chat", { number: a, action: "unlink" }), new RegExp(CHILD_CHAT_UNLINK_NOTE));
  await assert.rejects(child.call("propose_task", { kind: "relink_chat", number: b }), new RegExp(CHILD_CHAT_LINK_NOTE));
  assert.match(await child.call("create_task", { name: "見つけた" }), /タスク 0003「見つけた」を作りました.*子チャットなので、このチャットはつないでいません（親と同じタスクのまま）。$/);
  const made = await detail(3);
  assert.deepEqual([made.chats, made.proposals], [[], []]);
  assert.deepEqual(
    (await detail(a)).chats.map((c) => [c.id, c.task?.link]),
    [
      [parent.chatId, "direct"],
      [child.chatId, "inherited"],
    ],
  );
  // 親にタスクがなくても、子チャットだけはつながない
  await parent.call("link_chat", { number: a, action: "unlink" });
  await assert.rejects(child.call("link_chat", { number: b }), new RegExp(CHILD_CHAT_LINK_NOTE));
  assert.match(await child.call("read_task", { number: b }), /子チャットなので、親と同じタスクになります（いまはどのタスクにもつながっていません）/);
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
  assert.equal(await move("implementing"), `タスク 0001「設計」を実装中にしました。${FOLLOW_DESIGN}`);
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
  assert.equal(notifyFake.notified.at(-1)?.body.split("\n").at(-1), "タスク 0001 を実装後レビュー待ちにしました");
  notifications.turnEnded(chatId, "completed");
  assert.doesNotMatch(notifyFake.notified.at(-1)?.body ?? "", /タスク 0001/);
  // AI がレビュー中へ移すと、そのとき回を始め、確認へ移すと終える
  assert.match(await move("impl_reviewing"), /を実装後レビュー中にしました（実装後レビュー 1 回目を始めました）。始めにレビューの観点を書き/);
  assert.match(await move("impl_review_checking"), /を実装後レビュー確認にしました（実装後レビュー 1 回目を終えました）。/);
  // どの状態へも聞かずに移せる（流れを戻す・完了確認・取消も）
  assert.match(await move("implementing"), /を実装中にしました。/);
  // 仕様作成へ戻しても確定の記録は消さない
  assert.match(await move("spec_writing"), /を仕様作成にしました。ステップ・チェック・直す指摘の ☑ はそのままです/);
  assert.notEqual((await detail(n)).step_lists.at(0)?.confirmed_at ?? null, null);
  assert.match(await move("done_checking"), /を完了確認にしました。/);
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
      "ai:spec_writing→done_checking",
      "ai:done_checking→cancelled",
    ],
  );
});

test("作業の終わりの通知: ステップ作成でステップを書いてそのまま終えたら「ステップを書きました」、完了確認・取消へ移したら「〇〇にしました」と添える（紫でのステップ・青へ進めたら添えない）", async () => {
  const { create, chatWithTools, notifications, notifyFake } = setupTools();
  const n = await create("設計");
  const { chatId, call } = await chatWithTools();
  /** 作業を終え、この Mac の完了の通知の本文に添えた行（なければ空） */
  const noteAtEnd = () => {
    notifications.turnEnded(chatId, "completed");
    return notifyFake.notified.at(-1)?.body.split("\n").slice(1).join("\n");
  };
  const move = (state: TaskState) => call("edit_task", { kind: "state", number: n, state });
  await call("edit_task", { kind: "add_step", number: n, text: "調べる" });
  assert.equal(noteAtEnd(), "");
  await move("impl_step_writing");
  await call("edit_task", { kind: "add_step", number: n, text: "作る" });
  assert.equal(noteAtEnd(), "タスク 0001 のステップを書きました");
  await call("edit_task", { kind: "add_step", number: n, text: "確かめる" });
  await move("implementing");
  assert.equal(noteAtEnd(), "");
  await move("done_checking");
  assert.equal(noteAtEnd(), "タスク 0001 を完了確認にしました");
  await call("edit_task", { kind: "state", number: n, state: "cancelled", reason: "要らなくなった" });
  assert.equal(noteAtEnd(), "タスク 0001 を取消にしました");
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
  assert.match(await call("check_step", { number: n, step_id: s2 }), /（2\/2）。ステップが全部済みました。作業を終えたら、edit_task の state で実装後レビュー待ち（impl_review_waiting）にしてください（聞かずに移す）。$/);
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

test("open_note の探し直し: 外で名前を変える前の場所・`_tasks/` へ移す前の場所でも、同じ番号のタスクのいまのフォルダ（同じ名前のファイルは新しい名前）で開く", async () => {
  const { root, create, chatWithTools } = setupTools();
  const n = await create("設計");
  // Finder で名前を変えた（中の同じ名前のファイルも）。置き場を読み直す前に AI が古い場所で開こうとする
  fs.renameSync(path.join(root, "0001_設計", "_spec", "設計.md"), path.join(root, "0001_設計", "_spec", "仕様.md"));
  fs.renameSync(path.join(root, "0001_設計"), path.join(root, "0001_仕様"));
  const { call } = await chatWithTools();
  assert.match(await call("open_note", { path: "_tasks/0001_設計/_spec/設計.md" }), /「_tasks\/0001_設計\/_spec\/設計\.md」は見つからなかったため、同じ番号のタスクのフォルダのノート「_tasks\/0001_仕様\/_spec\/仕様\.md」を/);
  assert.match(await call("open_note", { path: "開発履歴/0001_【仕様済】設計/_spec/【仕様済】設計.md" }), /ノート「_tasks\/0001_仕様\/_spec\/仕様\.md」を/);
  // 前の名前のフォルダとファイル（過去の会話のリンク）は、番号のあるもの・ないもの（候補）とも、いまの名前で探す
  fs.mkdirSync(path.join(root, "0001_仕様", "_design"));
  fs.writeFileSync(path.join(root, "0001_仕様", "_design", "design.md"), "");
  fs.mkdirSync(path.join(root, "_candidates"), { recursive: true });
  fs.writeFileSync(path.join(root, "_candidates", "案.md"), "");
  assert.match(await call("open_note", { path: "タスク/0001_設計/設計/設計.md" }), /ノート「_tasks\/0001_仕様\/_design\/design\.md」を/);
  assert.match(await call("open_note", { path: "タスク/タスク候補/案.md" }), /ノート「_tasks\/_candidates\/案\.md」を/);
  // 番号のタスクがない・中にないものは見つからないまま
  await assert.rejects(call("open_note", { path: "開発履歴/0009_ない/ない.md" }), /見つかりません/);
  await assert.rejects(call("open_note", { path: "_tasks/0001_設計/ない.md" }), /見つかりません/);
  assert.equal(n, 1);
});

test("レビューの観点: AI は ☐ だけを書き直す・直す・消す・足す（☑ は直せない・消せない・外せない）。チェックは check_step の viewpoint_id", async () => {
  const { create, detail, toWaiting, chatWithTools } = setupTools();
  const n = await create("設計");
  const { call } = await chatWithTools();
  const idOf = (text: string) => Number(/（ID (\d+)）/.exec(text)![1]);
  const run = idOf(await call("edit_task", { kind: "add_step", number: n, text: "作る" }));
  await toWaiting(n);
  const move = (state: TaskState) => call("edit_task", { kind: "state", number: n, state });
  await move("implementing");
  await call("check_step", { number: n, step_id: run });
  // レビュー中でなければ観点は書けない
  await assert.rejects(call("edit_task", { kind: "write_viewpoints", number: n, viewpoints: [{ text: "x" }] }), /実装中なので、観点を書けません/);
  await move("impl_review_waiting");
  // AI がレビュー中へ移すと、そのとき回を始める
  assert.match(await move("impl_reviewing"), /（実装後レビュー 1 回目を始めました）/);
  assert.match(await call("read_task", { number: n }), /- いまのレビュー「実装後レビュー 1 回目」の観点: まだありません（edit_task の write_viewpoints/);
  assert.match(
    await call("edit_task", { kind: "write_viewpoints", number: n, viewpoints: [{ text: "仕様どおりか" }, { text: "受け入れ", part: "spec" }] }),
    /の実装後レビュー 1 回目の観点を書き直しました（観点 ID \d+・\d+）/,
  );
  const viewpoints = async () => (await detail(n)).viewpoints;
  const [first, second] = await viewpoints();
  assert.ok(first && second);
  assert.match(await call("check_step", { number: n, viewpoint_id: first.id }), /の観点 ID \d+「仕様どおりか」のチェックを入れました（1\/2）。$/);
  // ☑ は直せない・消せない・外せない（どこまで見たかの記録を残す）
  const blocked = /観点 ID \d+ はチェック済みなので、AI は変えられません/;
  await assert.rejects(call("edit_task", { kind: "edit_viewpoint", number: n, viewpoint_id: first.id, text: "別" }), blocked);
  await assert.rejects(call("edit_task", { kind: "remove_viewpoint", number: n, viewpoint_id: first.id }), blocked);
  await assert.rejects(call("check_step", { number: n, viewpoint_id: first.id, checked: false }), blocked);
  // ☐ は直す・消す・足す（after の後ろへ）
  assert.match(await call("edit_task", { kind: "edit_viewpoint", number: n, viewpoint_id: second.id, text: "受け入れの条件" }), /を「受け入れの条件」に直しました。$/);
  const added = Number(/観点 ID (\d+)/.exec(await call("edit_task", { kind: "add_viewpoint", number: n, text: "文書", part: "spec", after: first.id }))![1]);
  assert.deepEqual((await viewpoints()).map((v) => v.text), ["仕様どおりか", "文書", "受け入れの条件"]);
  assert.match(await call("edit_task", { kind: "remove_viewpoint", number: n, viewpoint_id: added }), /「文書」を消しました。$/);
  // 書き直すのは ☐ だけ（☑ は並びのまま残す）
  assert.match(await call("edit_task", { kind: "write_viewpoints", number: n, viewpoints: [{ text: "テスト" }, { text: "名前", part: "spec" }] }), /チェック済みの 1 個はそのまま/);
  assert.deepEqual(
    (await viewpoints()).map((v) => [v.text, v.part, v.checked_by]),
    [
      ["仕様どおりか", "code", "ai"],
      ["テスト", "code", null],
      ["名前", "spec", null],
    ],
  );
  const [, test2, name] = await viewpoints();
  await call("check_step", { number: n, viewpoint_id: test2!.id });
  assert.match(await call("check_step", { number: n, viewpoint_id: name!.id }), /観点を全部見ました。.*add_finding \/ update_finding.*実装後レビュー確認（impl_review_checking）/);
  assert.deepEqual([(await detail(n)).task.steps_checked, (await detail(n)).task.steps_total], [3, 3]);
  assert.deepEqual(
    (await detail(n)).events.flatMap((e) => (e.detail.kind === "review_steps_written" ? [`${e.actor}:${e.detail.count}`] : [])),
    ["ai:2", "ai:3"],
  );

  // 確認へ移すと回を終える。仕様作成へ戻してもリストを作らない（確定も消さない）
  assert.match(await move("impl_review_checking"), /実装後レビュー 1 回目を終えました/);
  assert.equal((await detail(n)).reviews[0]?.status, "completed");
  assert.match(await move("spec_writing"), /ステップ・チェック・直す指摘の ☑ はそのままです/);
  const back = await detail(n);
  assert.deepEqual([back.step_lists.length, back.steps.find((s) => s.id === run)?.checked_by], [1, "ai"]);
  assert.match(await call("read_task", { number: n }), /- 仕様作成のタスクです（レビューを終えたあと）。/);
});
