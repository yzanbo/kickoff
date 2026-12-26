import assert from "node:assert/strict";
import { test } from "vitest";
import { proposalIdOf } from "@shared/tasks/tools";
import { makeCandidateItem, makeTaskProposal, makeTaskReview, makeTaskReviewFinding, makeTaskReviewViewpoint, makeTaskStep, makeTaskStepList, makeTaskSummary } from "@shared/tasks/testing";
import type { TaskStep, TaskSummary } from "@shared/tasks/types";
import { answeredProposals, candidateListLine, proposalResultsContext, proposalText, taskBodyLines, taskDetailText, taskListLine, taskListText, taskContext, type AiTaskView } from "./aiText";

const step = (id: number, text: string, checkedBy: TaskStep["checked_by"] = null, patch: Partial<TaskStep> = {}): TaskStep =>
  makeTaskStep(id, text, { checked_at: checkedBy ? "2026-12-02T00:00:00Z" : null, checked_by: checkedBy, ...patch });

/** 実装中で、「実装 1」のステップ 2 つのうち 1 つを AI がチェックしたタスク（下の行が完了条件） */
const running = (patch: Partial<AiTaskView> = {}): AiTaskView => ({
  summary: makeTaskSummary(63, { name: "設計", state: "implementing", steps_total: 2, steps_checked: 1 }),
  folder: "/notes/_tasks/0063_設計",
  stepLists: [makeTaskStepList(1, { confirmed_at: "2026-12-01T00:00:00Z" })],
  steps: [step(1, "調べる", "ai"), step(2, "作る\n動くこと", null, { is_goal: true })],
  refs: [{ id: 5, where: "URL https://example.com/", memo: "仕様", missing: false }],
  pending: [],
  ...patch,
});

test("一覧の行: 番号・名前・状態・ステップの進み・押されていない確かめ・見つからないフォルダ。取消は理由も、候補は完了・取消の印", () => {
  assert.equal(taskListLine(makeTaskSummary(63, { name: "設計", state: "implementing", steps_total: 12, steps_checked: 3, pending_proposals: 1 })), "- 0063 設計［実装中・ステップ 3/12・押されていない確かめ 1］");
  // レビュー中の進みは、その側のいまの回の観点
  assert.equal(taskListLine(makeTaskSummary(7, { name: "見る", state: "impl_reviewing", steps_total: 3, steps_checked: 1 })), "- 0007 見る［実装後レビュー中・観点 1/3］");
  assert.equal(taskListLine(makeTaskSummary(2, { name: "古い案", state: "cancelled", cancel_reason: "やめた\n別の案で", folder_missing: true })), "- 0002 古い案［取消・フォルダが見つからない］ 取消の理由: やめた 別の案で");
  assert.equal(candidateListLine(makeCandidateItem("アイデア/案.md", { pending_proposals: 2 })), "- アイデア/案.md［押されていない確かめ 2］");
  assert.equal(candidateListLine(makeCandidateItem("案.md", { state: "cancelled", cancel_reason: "重複" })), "- 案.md［取消 理由: 重複］");
  // AI が入れた候補だけ印を添える（人が入れた・ファイルを直に置いたものには付けない）
  assert.equal(candidateListLine(makeCandidateItem("案.md", { added_by: "ai", pending_proposals: 1 })), "- 案.md［押されていない確かめ 1］［AI が入れた］");
  assert.equal(candidateListLine(makeCandidateItem("案.md", { added_by: "user" })), "- 案.md");
});

test("確かめ: 対象と種類と印（印から ID を読める）。押した結果は重なりを除いて押された新しい順", () => {
  const text = proposalText(makeTaskProposal(12));
  assert.equal(text, "タスク 0001 の「つなぎ替える」（確かめ ID: 12）");
  assert.equal(proposalIdOf(text), 12);
  assert.equal(proposalIdOf("何も出していない"), null);
  assert.equal(proposalText(makeTaskProposal(3, { task_number: null, candidate_path: "案.md", payload: { kind: "candidate_cancel", reason: "重複" } })), "タスク候補「案.md」の「候補を取消にする」（確かめ ID: 3）");
  // 共通のチャットがほかのプロジェクトに出した確かめは、番号・タスク候補の前にプロジェクトの名前
  assert.equal(proposalText(makeTaskProposal(12), "kickoff"), "タスク kickoff 0001 の「つなぎ替える」（確かめ ID: 12）");
  assert.equal(proposalText(makeTaskProposal(3, { task_number: null, candidate_path: "案.md", payload: { kind: "candidate_done" } }), "kickoff"), "kickoff のタスク候補「案.md」の「候補を完了にする」（確かめ ID: 3）");
  const older = makeTaskProposal(1, { status: "accepted", resolved_at: "2026-12-02T00:00:00Z" });
  const newer = makeTaskProposal(2, { status: "rejected", resolved_at: "2026-12-03T00:00:00Z" });
  const list = [older, makeTaskProposal(3), newer, makeTaskProposal(4, { status: "replaced", resolved_at: "2026-12-04T00:00:00Z" }), older];
  assert.deepEqual(
    answeredProposals(list).map((p) => p.id),
    [2, 1],
  );
});

test("実装した作業場所の行: フォルダの行のすぐ下に、ワークツリー（ブランチの名前）・本体・見つからないを出す。記録がなければ出さない", () => {
  const lineOf = (implWorkplace: AiTaskView["implWorkplace"]) => taskBodyLines(running({ implWorkplace }))[2];
  assert.equal(lineOf({ kind: "worktree", worktree_path: "/wt/a", branch: "task/0063-a", recorded: true }), "- 実装した作業場所: `/wt/a`（ブランチ task/0063-a）");
  assert.equal(lineOf({ kind: "worktree", worktree_path: "/wt/a", branch: null, recorded: true }), "- 実装した作業場所: `/wt/a`");
  assert.equal(lineOf({ kind: "main", recorded: true }), "- 実装した作業場所: 本体");
  assert.equal(lineOf({ kind: "unavailable", reason: "missing_worktree", worktree_path: "/wt/a", recorded: true }), "- 実装した作業場所: 見つかりません（`/wt/a`）");
  for (const none of [undefined, { kind: "main", recorded: false } as const]) assert.ok(!taskBodyLines(running({ implWorkplace: none })).some((l) => l.includes("実装した作業場所")));
});

test("タスクの中身: 状態・取消の理由・フォルダ・いまのリストのステップ（ID とチェックした人と完了条件）・前のリストの要約・参考資料", () => {
  assert.deepEqual(taskBodyLines(running()), [
    "- 状態: 実装中",
    "- フォルダ（資料の置き場。中の資料は要るときに読む。「_spec」が仕様書・「_design」が設計・「_spec-reviews」が仕様レビュー・「_impl-reviews」が実装後レビュー。ほかは利用者の資料）: `/notes/_tasks/0063_設計`",
    "- いまのリスト「実装 1」（[x] はチェック済み）:",
    "  - [x] ID 1: 調べる（AI がチェック）",
    "  - [ ] ID 2: 作る 動くこと（完了条件）",
    "- 参考資料:",
    "  - ID 5 URL https://example.com/ — 仕様",
  ]);
  // いまのリストは、最後に使い始めたもの（同じ時刻なら後に作ったもの）。前のリストは数だけ、完了条件の行がなければ付けるよう添える
  const fixing = running({
    summary: makeTaskSummary(63, { state: "impl_review_fixing" }),
    stepLists: [makeTaskStepList(1), makeTaskStepList(2, { kind: "fix", number: 1, finding_count: 2 })],
    steps: [step(1, "調べる", "ai"), step(2, "作る", "user", { is_goal: true }), step(3, "直す", null, { list_id: 2 })],
    refs: [],
  });
  assert.deepEqual(taskBodyLines(fixing).slice(2, 5), [
    "- いまのリスト「修正 1（指摘 2 件）」（[x] はチェック済み。完了条件の行がまだありません（add_step の goal: true か set_goal で付ける））:",
    "  - [ ] ID 3: 直す",
    "- 前のリスト: 実装 1（2/2）",
  ]);
  // ノート・ファイルの先がなければ見つからないと添える
  assert.equal(taskBodyLines(running({ refs: [{ id: 6, where: "ノート `/notes/a.md`", memo: "下書き", missing: true }] })).at(-1), "  - ID 6 ノート `/notes/a.md`（見つかりません。名前を変えた・動かした・消したなど） — 下書き");
  // 戻したあとの仕様作成は前の理由を残す・フォルダが見つからない・ステップなし
  const restored = taskBodyLines({ ...running(), summary: makeTaskSummary(2, { cancel_reason: "保留" }), folder: null, stepLists: [], steps: [], refs: [] });
  assert.deepEqual(restored, [
    "- 状態: 仕様作成",
    "- 前に取消にしたときの理由: 保留",
    "- フォルダ: 見つかりません（名前を変えた・動かした・ゴミ箱に入れたなど。利用者に確かめてください）",
    "- ステップのリスト: まだありません（edit_task の add_step で足すと「実装 1」ができます）",
  ]);
});

test("指示に添える文脈: タスクのチャットは中身・押されていない確かめ・次にすること・使い方（押した結果は入れない）。つながっていなければ自分の確かめだけ、何もなければ出さない", () => {
  const pending = makeTaskProposal(7, { task_number: 63 });
  const text = taskContext({ task: { view: running({ pending: [pending] }), link: "inherited" }, otherPending: [] }) ?? "";
  assert.match(
    text,
    /^Kickoff からのタスクの文脈（利用者の発言ではありません。変わったときだけ Kickoff が添え直します。添えていない回は、最後に添えたものがいまの中身です）:\nこのチャットは、Kickoff のタスク「0063 設計」（ツールパネルの「タスク」の 1 件）の子チャット（親のチャットのつながりを引き継いだ）です。/,
  );
  assert.match(text, /- まだ押されていない確かめ（押すのは利用者）:\n {2}- タスク 0063 の「つなぎ替える」（確かめ ID: 7）/);
  // 押した結果は一度だけの知らせ（proposalResultsContext）で添える（中に入れると、結果が載る回と消える回で文が 2 回変わる）
  assert.ok(!text.includes("確かめの結果"));
  assert.match(text, /check_step/);
  assert.match(text, /確かめを出さずに当たる状態へ移す。実装待ち・完了確認・取消・取消から戻すも.*完了にするよう頼まれたら、edit_task の state で完了確認（done_checking）にしてください/);
  // 実装中は終えたら実装後レビュー待ちへ、仕様作成は仕様レビューを頼まれたら仕様レビュー中へ（ほかへも頼まれたら聞かずに移す）、実装待ち・仕様レビュー修正済みは
  // 頼まれたらステップ作成を通って実装する、実装後レビュー中はレビューのファイルと実装後レビュー確認へ、修正済みは再レビューへ、完了・取消は当たる状態へ戻すよう添える
  // （状態の名前に edit_task の state に渡す id を添える）
  const contextOf = (summary: Partial<TaskSummary>) => taskContext({ task: { view: running({ summary: { ...running().summary, ...summary } }), link: "direct" }, otherPending: [] }) ?? "";
  assert.match(contextOf({ steps_checked: 2 }), /- ステップが全部済みました。作業を終えたら、edit_task の state で実装後レビュー待ち（impl_review_waiting）にしてください（聞かずに移す）/);
  assert.match(contextOf({}), /作業を終えたら.*実装後レビュー待ち（impl_review_waiting）/);
  assert.match(contextOf({ state: "spec_writing" }), /仕様作成のタスクです（利用者と仕様を考えます）。仕様書は、タスクのフォルダの「_spec」の中の「タスクの名前.md」に書きます（ほかの名前の仕様書がもうあれば、それを直します）。仕様レビューを頼まれたら edit_task の state で仕様レビュー中（spec_reviewing）にしてから始め、実装待ちなどほかの状態へも、チャットで頼まれたら聞かずに移して/);
  assert.match(contextOf({ state: "spec_writing", review_completed_count: 1 }), /の指摘をもとに、利用者と仕様を考えてください。仕様書は、タスクのフォルダの「_spec」の中の.*仕様レビューを頼まれたら.*仕様レビュー中（spec_reviewing）/);
  assert.doesNotMatch(contextOf({ state: "spec_writing" }), /confirm_steps/);
  // 「実装して」はボタンと同じくステップ作成を通る（直に実装中へ入ると、新しい「実装 N」を作らず作業場所の記録も残すため）
  assert.match(contextOf({ state: "impl_waiting" }), /実装待ちのタスクです（設計を頼むか、実装を始めるかは利用者が決めます）。設計を頼まれたら edit_task の state で設計中（design_writing）にしてから始めてください。実装を頼まれたら実装ステップ作成（impl_step_writing）/);
  assert.doesNotMatch(contextOf({ state: "impl_waiting" }), /implementing/);
  assert.match(contextOf({ state: "spec_review_fixed" }), /再レビューを頼まれたら edit_task の state で仕様レビュー中（spec_reviewing）に、設計を頼まれたら設計中（design_writing）に、実装を頼まれたら実装ステップ作成（impl_step_writing）/);
  // 設計中は、続きを頼まれたチャットが同じ状態を指定し直してから始める。設計確認は、直す・戻すなら設計中へ（質問に答えるだけなら移さない）
  assert.match(contextOf({ state: "design_writing" }), /もう設計中でも、始める前に edit_task の state で設計中（design_writing）を指定してください.*長期運用を考慮して設計.*設計確認（design_checking）/s);
  assert.match(contextOf({ state: "design_checking" }), /設計を直す・変更を戻すよう頼まれたら、edit_task の state で設計中（design_writing）.*質問や相談に答えるだけなら、状態は移しません。実行を頼まれたら実装ステップ作成（impl_step_writing）に、仕様の再レビューを頼まれたら仕様レビュー中（spec_reviewing）に/);
  assert.match(contextOf({ state: "impl_review_waiting" }), /実装後レビュー待ちです.*実装後レビュー中（impl_reviewing）/);
  assert.match(contextOf({ state: "impl_reviewing" }), /write_viewpoints。part で.*viewpoint_id.*add_finding.*new_review.*「_impl-reviews\/impl-review-1\.md」.*「_impl-reviews\/impl-review-2\.md」.*実装後レビュー確認（impl_review_checking）/);
  // 実装後レビューは、コードの部分と仕様の部分で見ることと、直す先を指摘に書くことを添える（仕様レビューには添えない）
  assert.match(
    contextOf({ state: "impl_reviewing" }),
    /コードの部分では不具合・テスト・書き方の決まりなどを、仕様の部分では実装が仕様書どおりかと、仕様書そのものに抜けや誤りがないかの両方.*どちらを直すか.*決めかねるものは「人の判断が要る」/,
  );
  assert.doesNotMatch(contextOf({ state: "spec_reviewing" }), /コードの部分では/);
  // やめるよう頼まれたときの移す先は、入る前の状態（分からなければ流れの 1 つ前）。確認から入り直したレビューは、確認へ移すと終えるので添えない
  assert.match(contextOf({ state: "impl_reviewing" }), /やめるよう頼まれたら、入る前の実装後レビュー待ち（impl_review_waiting）にします（レビューを中断して戻し/);
  assert.match(contextOf({ state: "impl_reviewing", review_back_state: "impl_review_fixed" }), /入る前の実装後レビュー修正済み（impl_review_fixed）にします/);
  assert.doesNotMatch(contextOf({ state: "impl_reviewing", review_back_state: "impl_review_checking" }), /やめるよう頼まれたら/);
  // 確認の状態は、直す範囲に未対応が残っていれば利用者が選ぶのを待ち（直すよう頼まれたら直すボタンと同じ状態へ）、なければ「指摘なし」で止まる（自分では先へ進めない）
  assert.match(contextOf({ state: "impl_review_checking", fix_scope_open_count: 2 }), /実装後レビュー確認です（利用者がレビュー指摘を読み.*直すよう頼まれたら edit_task の state で実装後レビュー修正ステップ作成（impl_review_fix_step_writing）.*select_findings/);
  assert.match(contextOf({ state: "impl_review_checking" }), /直す範囲に未対応の指摘はありません（指摘なし）。自分では先へ進めず.*完了確認（done_checking）/);
  assert.match(contextOf({ state: "done_checking" }), /完了確認です（利用者が結果を確かめて.*AI は完了にできません.*当たる状態へ戻して/);
  assert.match(contextOf({ state: "impl_review_fixing", fix_selected_total: 2, fix_selected_done: 1 }), /実装後レビュー修正中です.*update_finding.*実装後レビュー修正済み（impl_review_fixed）/);
  // 「そのほか」の答えが直さない意味なら、note を付けずに見送る（その答えの文が理由になり、画面では「見送り理由（そのほかの答え）」と出る）
  assert.match(contextOf({ state: "impl_review_fixing", fix_selected_total: 2, fix_selected_done: 1 }), /「そのほか」の答えが直さない意味なら、note を付けずに update_finding の wont_fix/);
  // 実装後レビュー修正中が全部済んだのは、「修正 N」のステップと ☑ の付いた指摘の両方が済んだときだけ（「次にやること」の枠と同じ決まり）
  assert.match(
    contextOf({ state: "impl_review_fixing", steps_checked: 2, fix_selected_total: 2, fix_selected_done: 2 }),
    /- ☑ の付いた指摘とステップが全部済みました。作業を終えたら、edit_task の state で実装後レビュー修正済み（impl_review_fixed）/,
  );
  assert.match(contextOf({ state: "impl_review_fixing", fix_selected_total: 2, fix_selected_done: 2 }), /実装後レビュー修正中です。.*修正 N のステップに全部チェックを入れ、☑ の付いた指摘の対応も全部済んだら/);
  assert.match(contextOf({ state: "impl_review_fixing", steps_checked: 2, fix_selected_total: 2, fix_selected_done: 1 }), /実装後レビュー修正中です。/);
  assert.match(contextOf({ state: "impl_review_fixed" }), /実装後レビュー修正済みです.*再レビューを頼まれたら.*実装後レビュー中（impl_reviewing）/);
  assert.match(contextOf({ state: "spec_reviewing" }), /仕様レビュー中です。始めにレビューの観点を書き（edit_task の write_viewpoints。書くと.*「_spec-reviews\/spec-review-1\.md」.*仕様レビュー確認（spec_review_checking）.*入る前の仕様作成（spec_writing）/);
  // ステップ作成は、書けたら聞かずに次へ進める（止まるのは頼まれたときだけで、そのときは確かめを頼み、「進めて」で移す）
  assert.match(
    contextOf({ state: "impl_step_writing" }),
    /実装ステップ作成です。設計書（.*進めてよいか聞きます。.*いまのリスト（実装 N）.*add_step に goal: true.*書けたら、聞かずに edit_task の state で実装中（implementing）にして、そのまま進めてください（止まるよう頼まれたときだけ.*「ステップを書いたので確かめてください」.*「進めて」と言われたら移す）/,
  );
  assert.match(contextOf({ state: "impl_review_fix_step_writing" }), /いまのリスト（修正 N）.*書けたら、聞かずに edit_task の state で実装後レビュー修正中（impl_review_fixing）にして、そのまま進めて/);
  assert.match(contextOf({ state: "spec_review_checking", fix_scope_open_count: 1 }), /仕様レビュー確認です（利用者がレビュー指摘を読み.*直すよう頼まれたら edit_task の state で仕様レビュー修正中（spec_review_fixing）/);
  assert.match(contextOf({ state: "spec_review_checking" }), /指摘なし.*実装待ち（impl_waiting）/);
  assert.match(contextOf({ state: "spec_review_fixing", fix_selected_total: 1 }), /仕様レビュー修正中です。.*コードは触らない.*answer_finding.*仕様レビュー修正済み（spec_review_fixed）/);
  assert.match(contextOf({ state: "done" }), /このタスクは完了です。.*edit_task の state で当たる状態へ戻して/);
  assert.match(contextOf({ state: "cancelled" }), /このタスクは取消です。.*edit_task の state で当たる状態へ戻して/);

  const candidate = makeTaskProposal(9, { task_number: null, candidate_path: "案.md", payload: { kind: "candidate_done" } });
  const own = taskContext({ task: null, otherPending: [candidate] });
  assert.deepEqual(own?.split("\n"), [
    "Kickoff からのタスクの文脈（利用者の発言ではありません。変わったときだけ Kickoff が添え直します。添えていない回は、最後に添えたものがいまの中身です）:",
    "このチャットはどのタスクにもつながっていません。このチャットが出した Kickoff のタスクの確かめ:",
    "- まだ押されていない確かめ（押すのは利用者）:",
    "  - タスク候補「案.md」の「候補を完了にする」（確かめ ID: 9）",
  ]);
  assert.equal(taskContext({ task: null, otherPending: [] }), null);
  // projectOf: 共通のチャットがほかのプロジェクトに出した確かめだけ、番号の前にプロジェクトの名前を付ける
  const mixed = taskContext({ task: null, otherPending: [makeTaskProposal(5, { project_id: 2 }), makeTaskProposal(6)], projectOf: (p) => (p.project_id === 2 ? "kickoff" : null) }) ?? "";
  assert.match(mixed, /  - タスク kickoff 0001 の「つなぎ替える」（確かめ ID: 5）\n  - タスク 0001 の「つなぎ替える」（確かめ ID: 6）/);
});

test("確かめの結果の知らせ: 前に送ったあとの結果（前が分からなければ最近の結果）を、タスクの文脈と別の文で一度だけ。なければ出さない", () => {
  const accepted = makeTaskProposal(6, { task_number: 63, status: "accepted", resolved_at: "2026-12-03T00:00:00Z" });
  assert.deepEqual(proposalResultsContext({ list: [accepted], recent: false })?.split("\n"), [
    "Kickoff からのタスクの確かめの結果（利用者の発言ではありません）:",
    "- 前に送ったあとの確かめの結果:",
    "  - タスク 0063 の「つなぎ替える」（確かめ ID: 6）→ 利用者が押しました",
  ]);
  const rejected = makeTaskProposal(8, { status: "rejected", resolved_at: "2026-12-03T00:00:00Z", project_id: 2 });
  assert.deepEqual(proposalResultsContext({ list: [rejected], recent: true }, (p) => (p.project_id === 2 ? "kickoff" : null))?.split("\n"), [
    "Kickoff からのタスクの確かめの結果（利用者の発言ではありません）:",
    "- 最近の確かめの結果（前に伝えたものを含むことがあります）:",
    "  - タスク kickoff 0001 の「つなぎ替える」（確かめ ID: 8）→ 利用者は［しない］で閉じました",
  ]);
  assert.equal(proposalResultsContext({ list: [], recent: true }), null);
});

test("レビューの行: 側ごとの完了の回数と終えていない回。レビュー中は、回が始まる前なら始め方を、始まっていればその回の観点（ID・部分・チェックした人）", () => {
  const reviewing = (reviews: AiTaskView["reviews"], viewpoints: AiTaskView["viewpoints"] = []) =>
    taskBodyLines(running({ summary: makeTaskSummary(63, { state: "impl_reviewing" }), stepLists: [], steps: [], refs: [], reviews, viewpoints })).slice(3);
  const done = makeTaskReview(1, { side: "spec", status: "completed" });
  assert.deepEqual(reviewing([done]), [
    "- レビューの記録: 仕様レビュー完了 1 回",
    "- いまのレビューの回: まだ始まっていません（edit_task の write_viewpoints で観点を書くと、実装後レビューの回が始まります）",
    "- レビュー指摘: まだありません（見つけた問題は edit_task の add_finding で登録する）",
  ]);
  // 中断中の回は記録に出すが、いまの回ではない（続けるか新しい回にするかは、始めるときにコアが決める）
  assert.equal(reviewing([done, makeTaskReview(2, { review_number: 1, status: "interrupted" })])[0], "- レビューの記録: 仕様レビュー完了 1 回・実装後レビュー 1 回目は中断中");
  const current = makeTaskReview(3, { review_number: 2, status: "in_progress" });
  const viewpoints = [
    makeTaskReviewViewpoint(5, "型\nを見る", { review_id: 3, checked_at: "2026-12-02T00:00:00Z", checked_by: "ai" }),
    makeTaskReviewViewpoint(6, "受け入れ", { review_id: 3, part: "spec" }),
    makeTaskReviewViewpoint(7, "前の回", { review_id: 2 }),
  ];
  assert.deepEqual(reviewing([current], viewpoints).slice(1, 4), [
    "- いまのレビュー「実装後レビュー 2 回目」の観点（[x] は見たもの）:",
    "  - [x] 観点 ID 5（コード）: 型 を見る（AI がチェック）",
    "  - [ ] 観点 ID 6（仕様）: 受け入れ",
  ]);
  assert.equal(reviewing([current])[1], "- いまのレビュー「実装後レビュー 2 回目」の観点: まだありません（edit_task の write_viewpoints で見る観点を書く）");
});

test("指摘の行: 指示に添える文脈は済んだ指摘（修正済み・見送り）を 1 行にし、未対応と ☑ の未対応は全文。read_task は全部を全文で出す", () => {
  const findings = [
    makeTaskReviewFinding(1, "保存が遅い", { status: "fixed", selected_for_fix: true, evidence: "計測で 3 秒", body: "索引がない", resolution: "索引を足した" }),
    makeTaskReviewFinding(2, "名前が長い", { status: "wont_fix", side: "spec", part: "spec", body: "画面からはみ出す", resolution: "このままでよい" }),
    makeTaskReviewFinding(3, "消えない", { selected_for_fix: true, evidence: "手で試した", body: "ゴミ箱に入らない" }),
    makeTaskReviewFinding(4, "色が薄い", { body: "見えにくい" }),
  ];
  const view = (state: TaskSummary["state"], list = findings): AiTaskView =>
    running({
      summary: makeTaskSummary(63, { state, open_findings_count: 2, total_findings_count: 4, fix_selected_total: 2, fix_selected_done: 1 }),
      stepLists: [],
      steps: [],
      refs: [],
      findings: list,
    });
  const open3 = "  - ID 3: 消えない［未対応・☑・AI に任せてよい・実装後レビュー（コード）・実装後レビュー 1 回目で報告］ / 根拠: 手で試した / 内容: ゴミ箱に入らない";
  const open4 = "  - ID 4: 色が薄い［未対応・AI に任せてよい・実装後レビュー（コード）・実装後レビュー 1 回目で報告］ / 内容: 見えにくい";
  const note = "- 修正済み・見送りの指摘は題だけです（根拠・内容・答え・修正内容は read_task で読む）";
  assert.deepEqual(taskBodyLines(view("impl_review_checking")).slice(3), [
    "- レビュー指摘（未対応 2 / 全 4 件）:",
    "  - ID 1: 保存が遅い［修正済み］",
    "  - ID 2: 名前が長い［見送り］",
    open3,
    open4,
    note,
  ]);
  // 修正中も、今回直す ☑ のうち済んだものは 1 行（済んだかは見出しの数と［修正済み］で分かる）
  assert.deepEqual(taskBodyLines(view("impl_review_fixing")).slice(3), [
    "- 今回直すレビュー指摘（☑。1/2 対応済み。☑ の指摘だけを、答えがあればその答えに従って直す）:",
    "  - ID 1: 保存が遅い［修正済み］",
    open3,
    "- そのほかのレビュー指摘（今回は直さない）:",
    "  - ID 2: 名前が長い［見送り］",
    open4,
    note,
  ]);
  // 済んだ指摘がなければ、1 行にした旨の行も出さない
  assert.deepEqual(taskBodyLines(view("impl_review_checking", findings.slice(2))).slice(4), [open3, open4]);
  // read_task は済んだ指摘も根拠・内容・修正内容（見送りは見送り理由）まで出し、1 行にした旨の行は出さない
  const read = taskBodyLines(view("impl_review_checking"), "read").slice(3);
  assert.deepEqual(read, [
    "- レビュー指摘（未対応 2 / 全 4 件）:",
    "  - ID 1: 保存が遅い［修正済み・☑・実装後レビュー（コード）・実装後レビュー 1 回目で報告］ / 根拠: 計測で 3 秒 / 内容: 索引がない / 修正内容: 索引を足した",
    "  - ID 2: 名前が長い［見送り・仕様レビュー（仕様）・実装後レビュー 1 回目で報告］ / 内容: 画面からはみ出す / 見送り理由: このままでよい",
    open3,
    open4,
  ]);
  const detail = taskDetailText({ project: "p", view: view("impl_review_checking"), chats: [], results: { list: [], recent: true }, self: "" });
  assert.ok(detail.includes(read[1]) && !detail.includes(note));
  assert.ok((taskContext({ task: { view: view("impl_review_checking"), link: "direct" }, otherPending: [] }) ?? "").includes("  - ID 1: 保存が遅い［修正済み］\n"));
});

test("ツールの結果: 一覧は除いた数・探した文・タスク候補・取り込み待ち、1 件はタスクのチャットとこのチャットのつながり", () => {
  const list = taskListText({
    project: "p",
    empty: false,
    query: "設計",
    tasks: [makeTaskSummary(63, { name: "設計" })],
    closedHidden: 2,
    candidates: [],
    candidateDir: "/notes/_tasks/_candidates",
    pendingFolders: 1,
  });
  assert.equal(
    list,
    [
      "プロジェクト「p」のタスク（「設計」で探した結果。完了・取消の 2 件は除いています（include_closed: true で出します））:",
      "- 0063 設計［仕様作成］",
      "タスク候補（タスク化する前の思いつき。フォルダ: `/notes/_tasks/_candidates`。path はここからの相対パス）:",
      "- なし",
      "取り込み待ちのフォルダが 1 つあります（取り込むのは利用者。ツールパネルの「タスク」で）。",
    ].join("\n"),
  );
  assert.match(taskListText({ project: "p", empty: true, query: null, tasks: [], closedHidden: 0, candidates: [], candidateDir: "/x", pendingFolders: 0 }), /まだタスクがありません/);

  const detail = taskDetailText({
    project: "p",
    view: running(),
    chats: [
      { id: 3, title: "調査", link: "direct", archived: false },
      { id: 4, title: "古い", link: "inherited", archived: true },
    ],
    results: { list: [], recent: true },
    self: "- このチャット: このタスクにつながっています（直につないだ）。",
  });
  assert.match(detail, /^タスク「0063 設計」（プロジェクト「p」）\n- 状態: 実装中/);
  assert.match(detail, /- このタスクのチャット:\n {2}- チャット ID 3「調査」（直につないだ）\n {2}- チャット ID 4「古い」（子チャット・アーカイブ済み）\n- このチャット: このタスクにつながっています/);
});
