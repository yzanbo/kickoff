// いまの様子の文脈（家系・タスクの中身）を、前に AI に届けた文と比べて添えるかの決め方と、作業の終わりの覚え直し
import assert from "node:assert/strict";
import { test } from "vitest";
import { planStanding, rememberStanding, standingForTurn, turnContextOf, type ContextPart, type StandingMemory, type StandingPlan } from "./standing";

/** 家系とタスクの様子（text が null なら様子がない） */
const parts = (family: string | null, task: string | null, once: { move?: string; results?: string } = {}): ContextPart[] => [
  { name: "family", standing: { text: family, gone: "家系はもうない" }, once: null },
  { name: "move", standing: null, once: once.move ?? null },
  { name: "tasks", standing: { text: task, gone: "タスクはもうない" }, once: once.results ?? null },
];

/** セッション s1・圧縮と消去の位置 0 で、家系「親 A」とタスク「状態: 実行中」を届けた覚え */
const delivered: StandingMemory = { sessionId: "s1", cutId: 0, texts: new Map([["family", "親 A"], ["tasks", "状態: 実行中"]]) };

/** この回に添える欄と文 */
const addedOf = (plan: StandingPlan | null) => Object.fromEntries(plan?.added ?? []);

const at = (sessionId: string | null, cutId = 0) => ({ sessionId, cutId, compact: false });

test("同じセッションで文が同じ欄は添えず、変わった欄だけを添える（一度だけの知らせは毎回）", () => {
  assert.deepEqual(addedOf(planStanding(delivered, at("s1"), parts("親 A", "状態: 実行中"))), {});
  const changed = planStanding(delivered, at("s1"), parts("親 A", "状態: レビュー待ち", { results: "押しました" }));
  assert.deepEqual(addedOf(changed), { tasks: "状態: レビュー待ち" });
  assert.equal(turnContextOf(parts("親 A", "状態: レビュー待ち", { move: "移した", results: "押しました" }), changed, "引き継ぎ"), "移した\n\n状態: レビュー待ち\n\n押しました\n\n引き継ぎ");
});

test("覚えがない・新しいセッション・別のセッション・届けたあとの圧縮か消去のあとは、全部の欄を添え直す", () => {
  const all = { family: "親 A", tasks: "状態: 実行中" };
  // 起動し直した・チャットを初めて動かす
  assert.deepEqual(addedOf(planStanding(null, at("s1"), parts("親 A", "状態: 実行中"))), all);
  // 新しいセッション（再開するセッションがない）
  assert.deepEqual(addedOf(planStanding(delivered, at(null), parts("親 A", "状態: 実行中"))), all);
  // 届けたときと違うセッション（巻き戻し・作業場所の移動・圧縮のあとの乗り換えなど）
  assert.deepEqual(addedOf(planStanding(delivered, at("s2"), parts("親 A", "状態: 実行中"))), all);
  // 届けたあとに圧縮・消去の記録がある
  assert.deepEqual(addedOf(planStanding(delivered, at("s1", 7), parts("親 A", "状態: 実行中"))), all);
  // 様子がない欄は、添え直すときも添えない
  assert.deepEqual(addedOf(planStanding(null, at("s1"), parts(null, "状態: 実行中"))), { tasks: "状態: 実行中" });
});

test("同じセッションで様子が無くなった欄には、無くなったときの 1 行を 1 回だけ添える（圧縮のあとも。別のセッション・覚えがなければ添えない）", () => {
  const gone = planStanding(delivered, at("s1"), parts("親 A", null));
  assert.deepEqual(addedOf(gone), { tasks: "タスクはもうない" });
  // 届けた覚えから外れるので、次からは添えない
  const after = rememberStanding(delivered, gone, { status: "completed", sessionId: "s1" });
  assert.deepEqual([...(after?.texts ?? [])], [["family", "親 A"]]);
  assert.deepEqual(addedOf(planStanding(after, at("s1"), parts("親 A", null))), {});
  // 圧縮の要約に前の様子が残るので、圧縮のあとも添える（ほかの欄は添え直す）
  assert.deepEqual(addedOf(planStanding(delivered, at("s1", 7), parts("親 A", null))), { family: "親 A", tasks: "タスクはもうない" });
  assert.deepEqual(addedOf(planStanding(delivered, at("s2"), parts("親 A", null))), { family: "親 A" });
  assert.deepEqual(addedOf(planStanding(null, at("s1"), parts("親 A", null))), { family: "親 A" });
});

test("最後まで終わった作業だけ覚え直す。止めた・失敗した作業のあとは前の覚えのままで、その回に添えた文を次にもう一度添える", () => {
  const plan = planStanding(delivered, at("s1"), parts("親 A", "状態: レビュー待ち"));
  assert.equal(rememberStanding(delivered, plan, { status: "failed", sessionId: "s1" }), delivered);
  assert.equal(rememberStanding(delivered, plan, { status: "cancelled", sessionId: "s1" }), delivered);
  assert.deepEqual(addedOf(planStanding(delivered, at("s1"), parts("親 A", "状態: レビュー待ち"))), { tasks: "状態: レビュー待ち" });

  const done = rememberStanding(delivered, plan, { status: "completed", sessionId: "s1" });
  assert.deepEqual(done, { sessionId: "s1", cutId: 0, texts: new Map([["family", "親 A"], ["tasks", "状態: レビュー待ち"]]) });
  assert.deepEqual(addedOf(planStanding(done, at("s1"), parts("親 A", "状態: レビュー待ち"))), {});
});

test("実際に動いたセッションが予定と違えば、その回に添えた欄だけを覚える（セッションが分からなければ覚えを捨てる）", () => {
  // 新しいセッションの予定で全部添えた: 動いたセッションで全部を覚える
  const fresh = planStanding(null, at(null), parts("親 A", "状態: 実行中"));
  assert.deepEqual(rememberStanding(null, fresh, { status: "completed", sessionId: "s1" }), { sessionId: "s1", cutId: 0, texts: new Map([["family", "親 A"], ["tasks", "状態: 実行中"]]) });
  // 続きのセッションの予定で、変わったタスクだけ添えたのに、AI が別のセッションで動いた: 家系はそのセッションにないとみなす
  const resumed = planStanding(delivered, at("s1"), parts("親 A", "状態: レビュー待ち"));
  const moved = rememberStanding(delivered, resumed, { status: "completed", sessionId: "s9" });
  assert.deepEqual(moved, { sessionId: "s9", cutId: 0, texts: new Map([["tasks", "状態: レビュー待ち"]]) });
  assert.deepEqual(addedOf(planStanding(moved, at("s9"), parts("親 A", "状態: レビュー待ち"))), { family: "親 A" });
  assert.equal(rememberStanding(delivered, resumed, { status: "completed", sessionId: null }), null);
});

test("1 回の作業で包みが動かし直したら、そのセッションで選び直し、最後に動かした回の選び方で覚え直す", () => {
  const turn = standingForTurn(delivered, parts("親 A", "状態: レビュー待ち"));
  // 続きのセッションでは、変わったタスクだけを添える
  assert.equal(turn.contextFor(at("s1"), null), "状態: レビュー待ち");
  // 前のセッションが消えていて、新しいセッションで動かし直す: 全部を添え直し、包みが足す文は最後に
  assert.equal(turn.contextFor(at(null), "引き継ぎ"), "親 A\n\n状態: レビュー待ち\n\n引き継ぎ");
  assert.deepEqual(turn.remember({ status: "completed", sessionId: "s2" }), { sessionId: "s2", cutId: 0, texts: new Map([["family", "親 A"], ["tasks", "状態: レビュー待ち"]]) });
});

test("手で圧縮する実行には添えず、覚えも変えない", () => {
  const plan = planStanding(delivered, { sessionId: "s1", cutId: 0, compact: true }, parts("親 B", "状態: 実行中", { results: "押しました" }));
  assert.equal(plan, null);
  assert.equal(turnContextOf(parts("親 B", "状態: 実行中"), plan, null), null);
  assert.equal(rememberStanding(delivered, plan, { status: "completed", sessionId: "s1" }), delivered);
});
