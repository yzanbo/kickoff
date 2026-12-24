// AI のツール（edit_task）のレビュー指摘: 書くときのチップと問いと ☑・チャットの答えを書く（「直さない」ですぐ見送り）・見送り・
// 未対応へ戻す（見送りから・再指摘・訂正）・「この指摘だけ直して」の ☑ の付け直し・修正中の作業の済み具合の案内。画面からの操作は routes.findings.test.ts
import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import { resolutionHeadOf } from "@shared/tasks/findings";
import type { TaskReviewFinding } from "@shared/tasks/reviews";
import type { TaskDetail, TaskMoveVia } from "@shared/tasks/types";
import { sendAndWait } from "@/features/chat/core/testing";
import { setup, watchTools } from "@/app/core/testing/testServer";

const QUESTION = { needs_human: true, question: "どう直しますか", options: [{ text: "コードを直す", recommended: true }, { text: ".md を直す" }] };

async function setupTools() {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const tools = watchTools(t, t.mcpTools);
  await sendAndWait(t, { projectId, text: "x" });
  const tool = (input: Record<string, unknown>) => tools.call("edit_task", input);
  const create = async (name: string) => (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).body.task.number as number;
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body as TaskDetail;
  const move = (number: number, state: TaskState, via: TaskMoveVia = "menu") => t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body: { state, via } });
  /** AI が書いて、書いた指摘を返す */
  const add = async (number: number, title: string, extra: Record<string, unknown> = {}): Promise<TaskReviewFinding> => {
    await tool({ kind: "add_finding", number, title, ...extra });
    return (await detail(number)).findings.find((f) => f.title === title)!;
  };
  const get = async (number: number, id: number) => (await detail(number)).findings.find((f) => f.id === id)!;
  return { ...t, projectId, tools, tool, create, detail, move, add, get };
}

test("add_finding: AI に任せてよいものは ☑ 付き、人の判断が要るものは問いと選択肢が要り ☑ なし。「直さない」は選択肢に書かせず、おすすめは 1 つまで", async () => {
  const { tool, create, move, add } = await setupTools();
  const n = await create("書く");
  await move(n, "impl_review_checking");
  const plain = await add(n, "名前の揺れ");
  assert.deepEqual([plain.side, plain.part, plain.needs_human, plain.selected_for_fix], ["impl", "code", false, true]);
  const spec = await add(n, "受け入れ漏れ", { part: "spec" });
  assert.equal(spec.part, "spec");

  const asked = await add(n, "直し方", { ...QUESTION, skip_reason: "いまは困らない" });
  assert.deepEqual(
    [asked.needs_human, asked.selected_for_fix, asked.question, asked.options, asked.skip_reason],
    [true, false, "どう直しますか", [{ text: "コードを直す", recommended: true }, { text: ".md を直す", recommended: false }], "いまは困らない"],
  );
  await assert.rejects(tool({ kind: "add_finding", number: n, title: "問いなし", needs_human: true }), /問い（question）と選択肢（options）/);
  await assert.rejects(tool({ kind: "add_finding", number: n, title: "直さない入り", ...QUESTION, options: [{ text: "直す" }, { text: "直さない" }] }), /skip_reason/);
  await assert.rejects(
    tool({ kind: "add_finding", number: n, title: "おすすめ 2 つ", ...QUESTION, options: [{ text: "A", recommended: true }, { text: "B", recommended: true }] }),
    /1 つだけ/,
  );
});

test("answer_finding: 選択肢の番号で答えると ☑ が付き、選択肢の数 + 1 の「直さない」はすぐ見送り（見送り理由（チャットで））。「そのほか」が直さない意味なら、理由なしの見送りでその答えを理由にする", async () => {
  const { tool, create, move, add, get } = await setupTools();
  const n = await create("答え");
  await move(n, "impl_review_checking");
  const a = await add(n, "直し方", QUESTION);
  await tool({ kind: "answer_finding", number: n, finding_id: a.id, answer_option: 1 });
  const answered = await get(n, a.id);
  assert.deepEqual([answered.selected_for_fix, answered.answer?.kind, answered.answer?.option, answered.answer?.via], [true, "option", 0, "chat"]);
  assert.deepEqual([answered.entries.at(-1)?.kind, answered.entries.at(-1)?.note], ["answered", "コードを直す（チャットで）"]);
  await assert.rejects(tool({ kind: "answer_finding", number: n, finding_id: a.id, answer_option: 4 }), /1〜3/);

  const b = await add(n, "速さ", { ...QUESTION, skip_reason: "いまの速さで困らないため" });
  await tool({ kind: "answer_finding", number: n, finding_id: b.id, answer_option: 3 });
  const skipped = await get(n, b.id);
  assert.deepEqual([skipped.status, skipped.resolution, skipped.selected_for_fix], ["wont_fix", "いまの速さで困らないため", false]);
  assert.equal(resolutionHeadOf(skipped), "見送り理由（チャットで）");
  await assert.rejects(tool({ kind: "answer_finding", number: n, finding_id: b.id, answer_option: 1 }), /未対応の指摘だけ/);

  const c = await add(n, "表記", QUESTION);
  await tool({ kind: "answer_finding", number: n, finding_id: c.id, answer_text: "今回は直さない" });
  assert.equal((await get(n, c.id)).selected_for_fix, true);
  await tool({ kind: "update_finding", number: n, finding_id: c.id, finding_status: "wont_fix" });
  const other = await get(n, c.id);
  assert.deepEqual([other.status, other.resolution, other.selected_for_fix], ["wont_fix", "今回は直さない", false]);
  assert.equal(resolutionHeadOf(other), "見送り理由（そのほかの答え）");

  // 頼まれて見送るときは理由が要る
  const d = await add(n, "見送る");
  await assert.rejects(tool({ kind: "update_finding", number: n, finding_id: d.id, finding_status: "wont_fix" }), /見送りの理由/);
  await tool({ kind: "update_finding", number: n, finding_id: d.id, finding_status: "wont_fix", note: "利用者が要らないと言った" });
  assert.equal(resolutionHeadOf(await get(n, d.id)), "見送り理由");
});

test("未対応へ戻す: 修正中の訂正は ☑ を付け直して答えを残し、見送りからは問いと選択肢が要って「人の判断が要る」・☑ なしになり、レビュー中の再指摘はチップを付け直して答えを消す", async () => {
  const { tool, create, move, add, get } = await setupTools();
  const n = await create("戻す");
  await move(n, "spec_review_checking");
  const f = await add(n, "直し方", QUESTION);
  await tool({ kind: "answer_finding", number: n, finding_id: f.id, answer_option: 2 });
  const g = await add(n, "見送り", { ...QUESTION, skip_reason: "急がない" });
  await tool({ kind: "answer_finding", number: n, finding_id: g.id, answer_option: 3 });
  await tool({ kind: "state", number: n, state: "spec_review_fixing" });

  // 修正中の訂正（修正済み → 未対応）: ☑ を付け直し、人の答えは残す
  await tool({ kind: "update_finding", number: n, finding_id: f.id, finding_status: "fixed", note: ".md を直した" });
  assert.equal((await get(n, f.id)).selected_for_fix, false);
  await tool({ kind: "update_finding", number: n, finding_id: f.id, finding_status: "open" });
  const corrected = await get(n, f.id);
  assert.deepEqual([corrected.status, corrected.selected_for_fix, corrected.needs_human, corrected.answer?.option], ["open", true, true, 1]);

  // 見送りは人が直さないと決めたものなので、AI は修正済みにできない（未対応へ戻す道を案内する）
  await assert.rejects(tool({ kind: "update_finding", number: n, finding_id: g.id, finding_status: "fixed", note: "直した" }), /人だけです（直すなら、finding_status: open/);
  assert.equal((await get(n, g.id)).status, "wont_fix");
  // 見送りから: 前に直さないと決めたことに触れた問いが要り、☑ なしの「人の判断が要る」になる
  await assert.rejects(tool({ kind: "update_finding", number: n, finding_id: g.id, finding_status: "open" }), /前に直さないと決めたこと/);
  await tool({ kind: "update_finding", number: n, finding_id: g.id, finding_status: "open", question: "見送ったが、やはり直しますか", options: [{ text: "直す" }] });
  const fromWontFix = await get(n, g.id);
  assert.deepEqual(
    [fromWontFix.status, fromWontFix.needs_human, fromWontFix.selected_for_fix, fromWontFix.answer, fromWontFix.question],
    ["open", true, false, null, "見送ったが、やはり直しますか"],
  );

  // レビュー中の再指摘（修正済み → 未対応）: 新しく書いたのと同じ。チップを付け直し、答えは消して経緯に残す
  await tool({ kind: "update_finding", number: n, finding_id: f.id, finding_status: "fixed", note: ".md を直した" });
  await tool({ kind: "state", number: n, state: "spec_review_fixed" });
  await move(n, "spec_reviewing", "start");
  await tool({ kind: "update_finding", number: n, finding_id: f.id, finding_status: "open", note: "まだ直っていない" });
  const reReported = await get(n, f.id);
  assert.deepEqual([reReported.needs_human, reReported.selected_for_fix, reReported.answer], [false, true, null]);
  assert.ok(reReported.entries.some((e) => e.kind === "answered"));
});

test("select_findings（「この指摘だけ直して」）: 直す範囲の中で選んだものだけに ☑ を付け直し、範囲の外の ☑ は変えない。範囲の外・未対応でない指摘は断る", async () => {
  const { api, projectId, tool, create, move, add, get } = await setupTools();
  const n = await create("選ぶ");
  await move(n, "impl_review_waiting");
  const impl = await add(n, "実装の指摘");
  await move(n, "spec_review_checking");
  const a = await add(n, "仕様の指摘 A");
  const b = await add(n, "仕様の指摘 B");
  await tool({ kind: "select_findings", number: n, finding_ids: [a.id] });
  const checked = async () => Promise.all([impl.id, a.id, b.id].map(async (id) => (await get(n, id)).selected_for_fix));
  assert.deepEqual(await checked(), [true, true, false]);
  await assert.rejects(tool({ kind: "select_findings", number: n, finding_ids: [impl.id] }), /直す範囲/);

  await api("PATCH /api/projects/:projectId/tasks/:number/findings/:findingId", { params: { projectId, number: n, findingId: b.id }, body: { status: "fixed", note: "直した" } });
  await assert.rejects(tool({ kind: "select_findings", number: n, finding_ids: [b.id] }), /未対応ではありません/);
  // 実装後レビューの大グループでは両方の側が範囲
  await move(n, "impl_review_checking");
  await tool({ kind: "select_findings", number: n, finding_ids: [impl.id] });
  assert.deepEqual(await checked(), [true, false, false]);
});

test("修正中の作業の済み具合: 実装後レビュー修正中は「修正 N」のステップと ☑ の付いた指摘の両方が済んだときだけ次へ移すよう案内し、片方だけなら残りを添える", async () => {
  const { tools, tool, create, move, add, detail } = await setupTools();
  const n = await create("済み具合");
  await move(n, "impl_review_checking");
  const f = await add(n, "名前の揺れ");
  const g = await add(n, "抜け");
  await tool({ kind: "state", number: n, state: "impl_review_fix_step_writing" });
  await tool({ kind: "add_step", number: n, text: "直す" });
  await tool({ kind: "add_step", number: n, text: "確かめる" });
  await tool({ kind: "state", number: n, state: "impl_review_fixing" });
  const stepId = async (text: string) => (await detail(n)).steps.find((s) => s.text === text)!.id;
  const check = async (text: string) => tools.call("check_step", { number: n, step_id: await stepId(text) });
  const fix = (id: number) => tool({ kind: "update_finding", number: n, finding_id: id, finding_status: "fixed", note: "直した" });

  assert.match(await check("直す"), /（1\/2）。まだ済んでいないもの: ☑ の付いた指摘（0\/2）。$/);
  assert.match(await fix(f.id), /を修正済みにしました（☑ の付いた指摘 1\/2）。まだ済んでいないもの: ステップ（1\/2）。$/);
  // ☑ が全部済んでも、ステップが残っていれば次へ移すよう案内しない
  assert.match(await fix(g.id), /（☑ の付いた指摘 2\/2）。まだ済んでいないもの: ステップ（1\/2）。$/);
  assert.match(
    await check("確かめる"),
    /（2\/2）。☑ の付いた指摘とステップが全部済みました。作業を終えたら、edit_task の state で実装後レビュー修正済み（impl_review_fixed）にしてください（聞かずに移す）。$/,
  );
});
