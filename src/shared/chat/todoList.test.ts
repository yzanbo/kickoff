import assert from "node:assert/strict";
import { test } from "vitest";
import type { ChatEvent } from "./chatEvent";
import { eventSequence } from "@shared/chat/testing";
import { collectTodoList, todoSignature, todoVisibility } from "./todoList";

const ev = eventSequence();
let tools = 0;
const use = (name: string, input: object, id = `u${++tools}`) => ev("tool_use", { id, name, input });

test("ToDo: TodoWrite は最後に書いたものが今の一覧", () => {
  const todos = collectTodoList([
    use("TodoWrite", { todos: [{ content: "A", status: "pending" }] }),
    use("TodoWrite", { todos: [{ content: "A", status: "completed" }, { content: "B", activeForm: "B をしています", status: "in_progress" }] }),
  ]);
  assert.deepEqual(
    todos.items.map((t) => [t.content, t.status, t.activeForm]),
    [["A", "completed", undefined], ["B", "in_progress", "B をしています"]],
  );
});

test("ToDo: TaskCreate で足し、TaskUpdate で状態を変え、deleted で消す。サブエージェントの分と失敗した作成は数えない", () => {
  const todos = collectTodoList([
    use("TaskCreate", { subject: "調べる", activeForm: "調べています" }, "c1"),
    ev("tool_result", { tool_use_id: "c1", content: "Task #1 created successfully: 調べる" }),
    use("TaskCreate", { subject: "直す" }, "c2"),
    ev("tool_result", { tool_use_id: "c2", content: "Task #2 created successfully: 直す" }),
    use("TaskCreate", { subject: "消す" }, "c3"),
    ev("tool_result", { tool_use_id: "c3", content: "Task #3 created successfully: 消す" }),
    use("TaskCreate", { subject: "失敗" }, "c4"),
    ev("tool_result", { tool_use_id: "c4", content: "error", is_error: true }),
    ev("tool_use", { id: "s1", name: "TaskUpdate", input: { taskId: "2", status: "completed" }, parent: "sub" }),
    use("TaskUpdate", { taskId: "1", status: "completed" }),
    use("TaskUpdate", { taskId: "2", status: "in_progress" }),
    use("TaskUpdate", { taskId: "3", status: "deleted" }),
  ]);
  assert.deepEqual(
    todos.items.map((t) => [t.content, t.status]),
    [["調べる", "completed"], ["直す", "in_progress"]],
  );
});

test("ToDo: 何もなければ空", () => {
  assert.deepEqual(collectTodoList([use("Bash", { command: "ls" })]).items, []);
});

test("ToDo のピル: すべて完了なら控えめに、そのあと次の指示を送ったら隠す。手で隠した一覧は書き換わるまで隠す", () => {
  const ev2 = eventSequence();
  const start = [ev2("user", { text: "やって", message_uuid: "u0" })];
  const working = [...start, ev2("tool_use", { id: "w1", name: "TodoWrite", input: { todos: [{ content: "A", status: "completed" }, { content: "B", status: "in_progress" }] } })];
  assert.equal(todoVisibility(collectTodoList(working), ""), "full");
  const done = [...working, ev2("tool_use", { id: "w2", name: "TodoWrite", input: { todos: [{ content: "A", status: "completed" }, { content: "B", status: "completed" }] } }), ev2("result", { status: "completed" })];
  assert.equal(todoVisibility(collectTodoList(done), ""), "done");
  // すべて完了したあとに自分が次の指示を送ったら、前の作業の分はこれまでの ToDo に移り、ピルは出さない
  const next = [...done, ev2("user", { text: "次をお願い", message_uuid: "u1" })];
  const nextList = collectTodoList(next);
  assert.equal(todoVisibility(nextList, ""), "hidden");
  assert.deepEqual(nextList.history.map((g) => [g.promptId, g.items.map((t) => t.content)]), [[start[0].id, ["A", "B"]]]);
  // 手で隠した一覧は隠したまま、書き換わったらまた出す
  assert.equal(todoVisibility(collectTodoList(working), todoSignature(collectTodoList(working).items)), "hidden");
  assert.equal(todoVisibility(collectTodoList(done), todoSignature(collectTodoList(working).items)), "done");
  // 一覧がなければ出さない
  assert.equal(todoVisibility(collectTodoList([]), ""), "hidden");
});

let seq = 0;
/** Task を 1 件作る記録（呼び出しと「Task #n」の結果） */
const create = (ev3: ReturnType<typeof eventSequence>, id: string, subject: string) => [
  ev3("tool_use", { id: `c${id}-${subject}`, name: "TaskCreate", input: { subject } }),
  ev3("tool_result", { tool_use_id: `c${id}-${subject}`, content: `Task #${id} created successfully: ${subject}` }),
];
const update = (ev3: ReturnType<typeof eventSequence>, taskId: string, status: string) => ev3("tool_use", { id: `u${taskId}-${status}-${++seq}`, name: "TaskUpdate", input: { taskId, status } });

test("ToDo: Task は作業ごとに分け、前の作業で完了したものは指示ごとのこれまでの ToDo に（新しい指示が先）", () => {
  const e = eventSequence();
  const first = e("user", { text: "1 つ目", message_uuid: "a" });
  const tell = e("user", { text: "途中で伝えた", message_uuid: "t" });
  const events = [
    first,
    ...create(e, "1", "調べる"),
    tell,
    ...create(e, "2", "直す"),
    update(e, "1", "completed"),
    update(e, "2", "completed"),
    e("result", { status: "completed" }),
  ];
  const second = e("user", { text: "2 つ目", message_uuid: "b" });
  events.push(second, ...create(e, "3", "試す"), update(e, "3", "completed"), ...create(e, "4", "書く"), update(e, "4", "in_progress"));
  const list = collectTodoList(events);
  // いまの作業: この作業で完了したものと未完了（作業中に伝えた発言は同じ作業の続き）
  assert.deepEqual(list.items.map((t) => [t.content, t.status]), [["試す", "completed"], ["書く", "in_progress"]]);
  assert.deepEqual(list.history.map((g) => [g.promptId, g.items.map((t) => t.content)]), [[first.id, ["調べる", "直す"]]]);
  assert.deepEqual(list.stale, []);
});

test("ToDo: 未完了のまま、付けた作業のあと 2 回の作業で触られていないものは、前の作業から残っているものにする", () => {
  const e = eventSequence();
  const events = [e("user", { text: "1", message_uuid: "a" }), ...create(e, "1", "忘れられる"), ...create(e, "2", "終わる"), update(e, "2", "completed"), e("result", { status: "completed" })];
  // 付けた作業の終わりは数えない。次の作業が終わっても、まだいまの作業に数える（短い質問を 1 つ挟んだだけで消えないように）
  events.push(e("user", { text: "2", message_uuid: "b" }), ...create(e, "3", "新しい"), e("result", { status: "completed" }));
  assert.deepEqual(collectTodoList(events).items.map((t) => t.content), ["忘れられる", "新しい"]);
  events.push(e("user", { text: "3", message_uuid: "c" }), update(e, "3", "completed"), e("result", { status: "completed" }));
  const list = collectTodoList(events);
  assert.deepEqual(list.stale.map((t) => t.content), ["忘れられる"]);
  assert.deepEqual(list.items.map((t) => t.content), ["新しい"]);
  // 前の作業から残っているものだけでは、ピルを出し続けない
  events.push(e("user", { text: "4", message_uuid: "d" }));
  const later = collectTodoList(events);
  assert.deepEqual(later.items, []);
  assert.equal(todoVisibility(later, ""), "hidden");
});

test("ToDo: セッションが替わる（コンテキストの消去など）と、同じ番号の Task を前のものと混ぜない", () => {
  const e = eventSequence();
  const events = [
    e("user", { text: "1", message_uuid: "a" }),
    e("init", { session_id: "s1" }),
    ...create(e, "1", "前の 1"),
    update(e, "1", "completed"),
    ...create(e, "2", "前の 2"),
    e("result", { status: "completed" }),
    e("context_cleared", {}),
    e("user", { text: "2", message_uuid: "b" }),
    e("init", { session_id: "s2" }),
    ...create(e, "1", "新しい 1"),
  ];
  const list = collectTodoList(events);
  assert.deepEqual(list.items.map((t) => t.content), ["新しい 1"]);
  assert.deepEqual(list.history.flatMap((g) => g.items.map((t) => t.content)), ["前の 1"]);
  // 前のセッションで完了しなかったものは、もう AI が触れないので残っているものに
  assert.deepEqual(list.stale.map((t) => t.content), ["前の 2"]);
  // 消去の記録がなくても、セッションの ID が替われば締める
  const resumed = collectTodoList([e("init", { session_id: "x1" }), ...create(e, "1", "A"), e("init", { session_id: "x2" }), ...create(e, "1", "B")]);
  assert.deepEqual(resumed.items.map((t) => t.content), ["B"]);
  assert.deepEqual(resumed.stale.map((t) => t.content), ["A"]);
});

test("ToDo: TodoWrite の書き直しで消えた完了済みはこれまでの ToDo に残し、同じ文のものは付けた指示を引き継ぐ", () => {
  const e = eventSequence();
  const first = e("user", { text: "1", message_uuid: "a" });
  const write = (todos: object[]) => e("tool_use", { id: `w${++seq}`, name: "TodoWrite", input: { todos } });
  const events = [first, write([{ content: "A", status: "completed" }, { content: "B", status: "pending" }]), e("result", { status: "completed" })];
  const second = e("user", { text: "2", message_uuid: "b" });
  events.push(second, write([{ content: "B", status: "in_progress" }, { content: "C", status: "pending" }]));
  const list = collectTodoList(events);
  assert.deepEqual(list.items.map((t) => [t.content, t.promptId]), [["B", first.id], ["C", second.id]]);
  assert.deepEqual(list.history.map((g) => [g.promptId, g.items.map((t) => t.content)]), [[first.id, ["A"]]]);
});

test("ToDo（todo_snapshot）: id と説明を引き継ぎ、2 回目の頭で新登場の完了・取りやめはこれまでの ToDo に入れる（作業中からの完了は残す）", () => {
  const e = eventSequence();
  const u1 = e("user", { text: "1 つ目", message_uuid: "u1" });
  const snap = (sid: string, items: { id: string | null; content: string; status: "pending" | "in_progress" | "completed" | "failed" | "cancelled"; description?: string }[], explanation?: string) =>
    e("todo_snapshot", { session_id: sid, items, ...(explanation ? { explanation } : {}) });
  const events = [
    u1,
    e("init", { session_id: "cx-1" }),
    snap("cx-1", [{ id: "1", content: "ファイルを読む", status: "completed" }, { id: "2", content: "直す", status: "in_progress", description: "本体を直す" }], "手順1"),
    e("result", { status: "completed" }),
  ];
  const u2 = e("user", { text: "2 つ目", message_uuid: "u2" });
  events.push(
    u2,
    e("init", { session_id: "cx-1" }),
    snap("cx-1", [
      // 前回あった項目は言い換えても id が同じなら前の作業のまま
      { id: null, content: "ファイルの内容を確認した", status: "completed" },
      // 前の回から作業中だったものは id で一致し、この回の完了として残る
      { id: "2", content: "直す", status: "completed" },
      { id: null, content: "不要になった手順", status: "cancelled" },
      { id: "3", content: "テスト", status: "pending" },
    ], "手順2"),
  );
  const list = collectTodoList(events);
  assert.equal(list.explanation, "手順2");
  assert.deepEqual(list.items.map((t) => [t.content, t.status, t.description]), [["直す", "completed", undefined], ["テスト", "pending", undefined]]);
  assert.deepEqual(list.history.map((g) => [g.promptId, g.items.map((t) => [t.content, t.status])]), [
    [u1.id, [["ファイルを読む", "completed"], ["ファイルの内容を確認した", "completed"], ["不要になった手順", "cancelled"]]],
  ]);
  // 会話の最初の一覧から完了で出ても、前の回がないのでいまの作業に入る
  const firstOnly = collectTodoList([e("init", { session_id: "s-first" }), snap("s-first", [{ id: null, content: "即完了", status: "completed" }])]);
  assert.equal(firstOnly.items.length, 1);
  assert.equal(todoVisibility(firstOnly, ""), "done");
});

test("ToDo（取りやめ）: 分子・分母から外し、取りやめだけでいまの作業が終われば 0/0 のピルは出さない", () => {
  const e = eventSequence();
  const onlyCancelled = collectTodoList([
    e("user", { text: "やって", message_uuid: "u1" }),
    e("init", { session_id: "cur-1" }),
    e("todo_snapshot", { session_id: "cur-1", items: [{ id: "1", content: "やめる手順", status: "cancelled" }] }),
  ]);
  assert.equal(onlyCancelled.items.length, 1);
  assert.equal(todoVisibility(onlyCancelled, ""), "hidden");

  // 前の回でできなかったものがあれば、取りやめだけでも持ち越しピルを出す
  const withCarried = collectTodoList([
    e("user", { text: "1", message_uuid: "u1" }),
    e("init", { session_id: "s1" }),
    e("todo_snapshot", { session_id: "s1", items: [{ id: "f1", content: "失敗", status: "failed" }] }),
    e("result", { status: "completed" }),
    e("user", { text: "2", message_uuid: "u2" }),
    e("init", { session_id: "s1" }),
    e("todo_snapshot", { session_id: "s1", items: [{ id: "2", content: "やめる", status: "cancelled" }] }),
  ]);
  assert.equal(todoVisibility(withCarried, ""), "carried");
  assert.deepEqual(withCarried.carriedFailed.map((t) => t.content), ["失敗"]);
});

test("ToDo（AI 切り替え）: 替えたら畳み、同じ AI に戻したら触るまで前の作業から残っているものに出す", () => {
  const e = eventSequence();
  const events = [
    e("user", { text: "1", message_uuid: "u1" }),
    e("init", { session_id: "claude-1" }),
    e("tool_use", { id: "w1", name: "TodoWrite", input: { todos: [{ content: "途中まで", status: "in_progress" }, { content: "済み", status: "completed" }] } }),
    e("result", { status: "completed" }),
    e("provider_switched", { from: "claude", to: "codex" }),
    e("user", { text: "2", message_uuid: "u2" }),
    e("init", { session_id: "codex-1" }),
    e("todo_snapshot", { session_id: "codex-1", items: [{ id: null, content: "Codex 作業", status: "pending" }] }),
    e("result", { status: "completed" }),
  ];
  const switched = collectTodoList(events);
  assert.deepEqual(switched.items.map((t) => t.content), ["Codex 作業"]);
  assert.deepEqual(switched.stale.map((t) => t.content), ["途中まで"]);
  assert.deepEqual(switched.history.flatMap((g) => g.items.map((t) => t.content)), ["済み"]);

  // 元の AI に戻った直後（まだ ToDo を触っていない）は残っているものに出て、触ったらいまの作業に復帰する
  events.push(e("provider_switched", { from: "codex", to: "claude" }), e("user", { text: "3", message_uuid: "u3" }), e("init", { session_id: "claude-1" }));
  const backBeforeTouch = collectTodoList(events);
  assert.deepEqual(backBeforeTouch.items, []);
  assert.deepEqual(backBeforeTouch.stale.map((t) => t.content), ["途中まで", "Codex 作業"]);

  events.push(e("tool_use", { id: "w2", name: "TodoWrite", input: { todos: [{ content: "途中まで", status: "completed" }, { content: "次", status: "in_progress" }] } }));
  const backAfterTouch = collectTodoList(events);
  assert.deepEqual(backAfterTouch.items.map((t) => [t.content, t.status]), [["途中まで", "completed"], ["次", "in_progress"]]);
  assert.deepEqual(backAfterTouch.stale.map((t) => t.content), ["Codex 作業"]);
});

test("ToDo（todo_snapshot 再記録復帰）: AI を戻した直後や stale 後に同じ内容の一覧を再送すると未完了がいまの作業へ戻る", () => {
  // 1) AI を切り替えて戻したあと（restored = true）、元の一覧と同じ内容が再送されたとき
  const e1 = eventSequence();
  const switchBackEvents: ChatEvent[] = [
    e1("user", { text: "1", message_uuid: "u1" }),
    e1("init", { session_id: "cx-1" }),
    e1("todo_snapshot", { session_id: "cx-1", items: [{ id: "1", content: "済み", status: "completed" }, { id: "2", content: "残作業", status: "in_progress" }] }),
    e1("result", { status: "completed" }),
    e1("provider_switched", { from: "codex", to: "gemini" }),
    e1("user", { text: "2", message_uuid: "u2" }),
    e1("init", { session_id: "ag-1" }),
    e1("todo_snapshot", { session_id: "ag-1", items: [{ id: null, content: "別作業", status: "completed" }] }),
    e1("result", { status: "completed" }),
    e1("provider_switched", { from: "gemini", to: "codex" }),
    e1("user", { text: "3", message_uuid: "u3" }),
    e1("init", { session_id: "cx-1" }),
    e1("todo_snapshot", { session_id: "cx-1", items: [{ id: "1", content: "済み", status: "completed" }, { id: "2", content: "残作業", status: "in_progress" }] }),
  ];
  const restored = collectTodoList(switchBackEvents);
  assert.deepEqual(restored.items.map((t) => [t.content, t.status]), [["残作業", "in_progress"]]);
  assert.deepEqual(restored.stale, []);
  assert.equal(restored.history.some((g) => g.items.some((t) => t.content === "済み")), true);

  // 2) 同じ会話で 2 ターン未更新（stale）になったあと、同じ内容の一覧が再送されたとき
  const e2 = eventSequence();
  const staleEvents: ChatEvent[] = [
    e2("user", { text: "1", message_uuid: "u1" }),
    e2("init", { session_id: "cp-1" }),
    e2("todo_snapshot", { session_id: "cp-1", items: [{ id: "1", content: "済み", status: "completed" }, { id: "2", content: "未完了", status: "pending" }] }),
    e2("result", { status: "completed" }),
    e2("user", { text: "2", message_uuid: "u2" }),
    e2("init", { session_id: "cp-1" }),
    e2("result", { status: "completed" }),
    e2("user", { text: "3", message_uuid: "u3" }),
    e2("init", { session_id: "cp-1" }),
    e2("result", { status: "completed" }),
  ];
  assert.deepEqual(collectTodoList(staleEvents).stale.map((t) => t.content), ["未完了"]);
  staleEvents.push(
    e2("user", { text: "4", message_uuid: "u4" }),
    e2("init", { session_id: "cp-1" }),
    e2("todo_snapshot", { session_id: "cp-1", items: [{ id: "1", content: "済み", status: "completed" }, { id: "2", content: "未完了", status: "pending" }] }),
  );
  const refreshed = collectTodoList(staleEvents);
  assert.deepEqual(refreshed.items.map((t) => t.content), ["未完了"]);
  assert.deepEqual(refreshed.stale, []);
});
