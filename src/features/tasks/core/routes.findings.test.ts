// API のテスト: レビュー指摘の側・部分・チップ・☑・答え（人が＋で足す・☑ の付け外し・画面で答える・［未対応に戻す…］・［すべてチェック］）と、
// 修正の状態へ入るときの ☑（自動で付ける・断る・元に戻すでは付けない）・修正の記録で数える進み・「指摘なし」の数。AI のツールは tools.findings.test.ts
import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import type { FindingPatch, NewFindingBody, TaskReviewFinding } from "@shared/tasks/reviews";
import type { TaskDetail, TaskMoveVia } from "@shared/tasks/types";
import { sendAndWait } from "@/features/chat/core/testing";
import { errorOf, setup, watchTools } from "@/app/core/testing/testServer";

function setupFindings() {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const tools = watchTools(t, t.mcpTools);
  const create = async (name: string) => (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).body.task.number as number;
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body as TaskDetail;
  const move = (number: number, state: TaskState, via: TaskMoveVia = "menu") => t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body: { state, via } });
  /** 人が＋で足し、足した指摘を返す */
  const add = async (number: number, body: NewFindingBody) =>
    ((await t.api("POST /api/projects/:projectId/tasks/:number/findings", { params: { projectId, number }, body })).body as TaskDetail).findings.find((f) => f.title === body.title)!;
  const edit = (number: number, findingId: number, body: FindingPatch) => t.api("PATCH /api/projects/:projectId/tasks/:number/findings/:findingId", { params: { projectId, number, findingId }, body });
  const findingOf = (d: TaskDetail, id: number): TaskReviewFinding => d.findings.find((f) => f.id === id)!;
  const selectAll = (number: number, selected: boolean) => t.api("PUT /api/projects/:projectId/tasks/:number/findings/selection", { params: { projectId, number }, body: { selected } });
  /** AI のツール（ツールを開くチャットは初めの 1 回だけ送る） */
  let opened: Promise<unknown> | null = null;
  const tool = async (name: string, input: Record<string, unknown>) => {
    opened ??= sendAndWait(t, { projectId, text: "x" });
    await opened;
    return tools.call(name, input);
  };
  /** AI が「人の判断が要る」で書いた指摘を返す */
  const ask = async (number: number, title: string, extra: Record<string, unknown> = {}) => {
    await tool("edit_task", { kind: "add_finding", number, title, needs_human: true, question: "どう直しますか", options: [{ text: "コードを直す", recommended: true }, { text: ".md を直す" }], ...extra });
    return (await detail(number)).findings.find((f) => f.title === title)!;
  };
  return { ...t, projectId, create, detail, move, add, edit, findingOf, selectAll, tool, ask };
}

test("＋で足した指摘: 側は大グループで決まり（仕様のあいだは仕様側で部分なし）、実装側は部分を選べる（省けばコード）。AI に任せてよい・☑ 付きで、☑ は未対応にだけ付く", async () => {
  const { create, detail, move, add, edit, findingOf } = setupFindings();
  const n = await create("足す");
  const spec = await add(n, { title: "仕様の穴", part: "code" });
  assert.deepEqual([spec.side, spec.part, spec.needs_human, spec.selected_for_fix], ["spec", null, false, true]);
  await move(n, "impl_review_waiting");
  const code = await add(n, { title: "名前" });
  const specPart = await add(n, { title: "受け入れ漏れ", part: "spec" });
  assert.deepEqual([code.side, code.part, specPart.side, specPart.part], ["impl", "code", "impl", "spec"]);

  // 人は ☑ をいつでも付け外しでき、チップを付け替えても ☑ はそのまま
  assert.equal(findingOf((await edit(n, code.id, { selected_for_fix: false })).body, code.id).selected_for_fix, false);
  const chipped = findingOf((await edit(n, code.id, { needs_human: true })).body, code.id);
  assert.deepEqual([chipped.needs_human, chipped.selected_for_fix], [true, false]);
  // 直し終えると ☑ は外れ、未対応でない指摘には付けられない
  const fixed = findingOf((await edit(n, spec.id, { status: "fixed", note: "直した" })).body, spec.id);
  assert.deepEqual([fixed.status, fixed.selected_for_fix], ["fixed", false]);
  const refused = await edit(n, spec.id, { selected_for_fix: true });
  assert.equal(refused.status, 400);
  assert.match(errorOf(refused), /未対応の指摘にだけ/);
  assert.deepEqual(
    (await detail(n)).events.slice(-3).map((e) => e.detail.kind),
    ["finding_edit", "finding_edit", "finding_status"],
  );
});

test("画面で答える: 選択肢・「そのほか」は ☑ を付け、「直さない」はすぐ見送り（理由は AI の理由、なければ書いた理由）。［未対応に戻す…］は ☑ を付けて答えを消す（経緯には残る）", async () => {
  const { create, move, edit, findingOf, ask } = setupFindings();
  const n = await create("答える");
  await move(n, "impl_review_checking");
  const a = await ask(n, "直し方");
  assert.deepEqual([a.needs_human, a.selected_for_fix, a.answer], [true, false, null]);
  const answered = findingOf((await edit(n, a.id, { answer: { kind: "option", option: 0 } })).body, a.id);
  assert.deepEqual([answered.selected_for_fix, answered.answer?.kind, answered.answer?.option, answered.answer?.via], [true, "option", 0, "screen"]);
  assert.deepEqual([answered.entries.at(-1)?.kind, answered.entries.at(-1)?.note], ["answered", "コードを直す"]);
  assert.equal((await edit(n, a.id, { answer: { kind: "option", option: 5 } })).status, 400);

  const b = await ask(n, "その他で答える");
  await edit(n, b.id, { selected_for_fix: false });
  const other = findingOf((await edit(n, b.id, { answer: { kind: "other", text: "両方直す" } })).body, b.id);
  assert.deepEqual([other.selected_for_fix, other.answer?.text], [true, "両方直す"]);

  // 「直さない」: AI が理由を書いていればそれ、なければ書いた理由で見送り。理由がなければ断る
  const c = await ask(n, "速さ", { skip_reason: "いまの速さで困らないため" });
  const skipped = findingOf((await edit(n, c.id, { answer: { kind: "skip" } })).body, c.id);
  assert.deepEqual([skipped.status, skipped.resolution, skipped.selected_for_fix, skipped.answer?.kind], ["wont_fix", "いまの速さで困らないため", false, "skip"]);
  const d = await ask(n, "理由のない問い");
  assert.equal((await edit(n, d.id, { answer: { kind: "skip" } })).status, 400);
  assert.equal(findingOf((await edit(n, d.id, { answer: { kind: "skip" }, note: "要らない" })).body, d.id).resolution, "要らない");
  assert.equal((await edit(n, d.id, { answer: { kind: "skip" }, status: "open" })).status, 400);
  // 見送り → 修正済みは人だけができる（AI は断る。tools.findings.test.ts）
  assert.equal(findingOf((await edit(n, d.id, { status: "fixed", note: "自分で直した" })).body, d.id).status, "fixed");

  // ［未対応に戻す…］: ☑ を付け、答えを消す。チップはそのまま（人の判断が要るなら、直す前に AI が聞く）。答えは経緯に残る
  const reopened = findingOf((await edit(n, c.id, { status: "open", note: "やはり直す" })).body, c.id);
  assert.deepEqual([reopened.status, reopened.selected_for_fix, reopened.answer, reopened.needs_human], ["open", true, null, true]);
  assert.deepEqual(
    reopened.entries.map((e) => [e.kind, e.note]),
    [
      ["reported", null],
      ["answered", "直さない: いまの速さで困らないため"],
      ["wont_fix", "いまの速さで困らないため"],
      ["reopened", "やはり直す"],
    ],
  );
});

test("［すべてチェック］: 直す範囲（仕様の大グループは仕様側だけ・ほかは両方の側）の未対応をまとめて付け外しし、範囲の外の ☑ は変えない。「指摘なし」は範囲の未対応で数える", async () => {
  const { create, detail, move, add, selectAll } = setupFindings();
  const n = await create("まとめて");
  await move(n, "impl_review_waiting");
  const impl = await add(n, { title: "実装の指摘" });
  await move(n, "spec_review_checking");
  const spec = await add(n, { title: "仕様の指摘" });
  const checked = (d: TaskDetail) => [impl.id, spec.id].map((id) => d.findings.find((f) => f.id === id)?.selected_for_fix);
  assert.deepEqual(checked((await selectAll(n, false)).body), [true, false]);
  assert.deepEqual(checked((await selectAll(n, true)).body), [true, true]);
  assert.equal((await detail(n)).events.at(-1)?.detail.kind, "findings_checked");
  // 仕様レビュー確認は仕様側だけを数え、実装後レビュー確認は両方の側を数える（見送りは数えない）
  assert.equal((await detail(n)).task.fix_scope_open_count, 1);
  await move(n, "impl_review_checking");
  assert.equal((await detail(n)).task.fix_scope_open_count, 2);
  await selectAll(n, false);
  assert.deepEqual(checked(await detail(n)), [false, false]);
});

test("修正の状態へ入るとき: 範囲の ☑ が 0 件なら範囲の未対応（答えのない人の判断が要るは除く）に付け、付けるものがなければ断る。元に戻すでは付けない。進みは修正の記録で数える", async () => {
  const { create, detail, move, add, edit, tool, ask } = setupFindings();
  // 範囲に未対応がなければ断る
  const empty = await create("指摘なし");
  await move(empty, "spec_review_checking");
  await assert.rejects(tool("edit_task", { kind: "state", number: empty, state: "spec_review_fixing" }), /直す指摘がありません/);

  const n = await create("自動の ☑");
  await move(n, "spec_review_checking");
  const human = await ask(n, "人に聞く");
  // 範囲の未対応が答えのない「人の判断が要る」だけなら、チャットで聞くよう断る
  await assert.rejects(tool("edit_task", { kind: "state", number: n, state: "spec_review_fixing" }), /まだ答えていない「人の判断が要る」指摘だけです/);
  const typo = await add(n, { title: "誤字" });
  await edit(n, typo.id, { selected_for_fix: false });
  await tool("edit_task", { kind: "state", number: n, state: "spec_review_fixing" });
  const fixing = await detail(n);
  assert.equal(fixing.task.state, "spec_review_fixing");
  assert.deepEqual(
    [typo.id, human.id].map((id) => fixing.findings.find((f) => f.id === id)?.selected_for_fix),
    [true, false],
  );
  assert.deepEqual([fixing.task.fix_selected_total, fixing.task.fix_selected_done], [1, 0]);
  // 一覧の行の進みも直す指摘を数える（ステップのリストは数えない）
  assert.deepEqual([fixing.task.steps_total, fixing.task.steps_checked, fixing.task.steps_list], [1, 0, null]);

  // 途中で付けた ☑ は分母に入り、直し終える前に外したものは除く。直し終えたものは ☑ が外れても数える
  await tool("edit_task", { kind: "update_finding", number: n, finding_id: typo.id, finding_status: "fixed", note: "直した" });
  const progress = async () => {
    const d = await detail(n);
    return [d.task.fix_selected_total, d.task.fix_selected_done];
  };
  assert.deepEqual(await progress(), [1, 1]);
  await edit(n, human.id, { selected_for_fix: true });
  assert.deepEqual(await progress(), [2, 1]);
  await edit(n, human.id, { selected_for_fix: false });
  assert.deepEqual(await progress(), [1, 1]);

  // AI が完了確認にしたのを元に戻すボタン（［完了にしない］）で修正中へ戻すときは、範囲の ☑ が 0 件でも付けず、断らない。修正済みへ移しても進みは残る
  await tool("edit_task", { kind: "state", number: n, state: "done_checking" });
  assert.equal((await move(n, "spec_review_fixing", "undo")).status, 200);
  assert.equal((await detail(n)).findings.find((f) => f.id === human.id)?.selected_for_fix, false);
  await tool("edit_task", { kind: "state", number: n, state: "spec_review_fixed" });
  assert.deepEqual(await progress(), [1, 1]);

  // 修正を始め直すと新しい記録になり、前の修正で済んだ指摘は今回の進みに数えない（レビューを挟まずに確認へ戻し、☑ を付けて始め直す）
  await move(n, "spec_review_checking");
  await edit(n, human.id, { selected_for_fix: true });
  await tool("edit_task", { kind: "state", number: n, state: "spec_review_fixing" });
  assert.deepEqual(await progress(), [1, 0]);
});
