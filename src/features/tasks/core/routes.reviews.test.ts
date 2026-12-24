// API・AI ツールのテスト: レビューの回・指摘・直す指摘の ☑・直すボタン（new-chat・fix-chat の review_fix。☑ が 0 件なら断る）・実装後レビュー修正中・
// 修正済みからの再レビュー・作業場所記録・再試行と同時完了
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { TaskDetail } from "@shared/tasks/types";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { sendAndWait, untilIdle } from "@/features/chat/core/testing";
import { until } from "@/foundation/core/testing/until";
import { errorOf, setup, watchTools } from "@/app/core/testing/testServer";

function setupReviews() {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const tools = watchTools(t, t.mcpTools);
  const create = async (name: string) => (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).body.task.number as number;
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body as TaskDetail;
  const patch = (number: number, body: Parameters<typeof t.api<"PATCH /api/projects/:projectId/tasks/:number">>[1]["body"]) =>
    t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body });
  const prepareToReviewWaiting = async (name: string) => {
    const n = await create(name);
    const s = await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number: n }, body: { text: "実装する" } });
    const stepId = s.body.steps[0]!.id;
    await t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "impl_waiting", via: "menu" } });
    await patch(n, { state: "implementing", via: "start" });
    await t.api("PATCH /api/projects/:projectId/tasks/:number/steps/:stepId", { params: { projectId, number: n, stepId }, body: { checked: true } });
    await patch(n, { state: "impl_review_waiting", via: "menu" });
    return { n, stepId };
  };
  const openTools = async () => {
    await sendAndWait(t, { projectId, text: "x" });
    const servers = tools.lastTools();
    return (name: string, input: Record<string, unknown>) => tools.call(name, input, servers);
  };
  return { ...t, projectId, create, detail, patch, prepareToReviewWaiting, openTools };
}

test("完了確認へは制限しない（未対応の指摘があっても・再レビューの前でも）。指摘を直したら実装後レビュー修正済みへ、そこから再レビューする", async () => {
  const { api, projectId, detail, patch, prepareToReviewWaiting, openTools } = setupReviews();
  const tool = await openTools();

  // 実装後レビュー待ちからは、そのまま完了確認へ進める
  const first = await prepareToReviewWaiting("初回完了");
  assert.equal((await patch(first.n, { state: "done_checking", via: "menu" })).status, 200);
  assert.equal((await detail(first.n)).task.state, "done_checking");

  // レビュー → 指摘 2 件 → 実装後レビュー確認 → 1 件選択して修正 → 実装後レビュー修正済み → 再レビュー → 再指摘
  const { n, stepId } = await prepareToReviewWaiting("指摘修正の流れ");
  // ボタンで頼んだときはレビュー中へ入っても回を始めず、AI の作業の書き込み（ここでは指摘）で、AI のチャットの作業場所を記録して始める
  await patch(n, { state: "impl_reviewing", via: "start" });
  assert.deepEqual([(await detail(n)).task.review_started, (await detail(n)).reviews.length], [false, 0]);
  await tool("edit_task", { kind: "add_finding", number: n, title: "境界値漏れ", body: "0 件で落ちる", evidence: "src/a.ts:10" });
  assert.equal((await detail(n)).task.review_started, true);
  await tool("edit_task", { kind: "add_finding", number: n, title: "表現の揺れ", body: "統一する" });
  await tool("edit_task", { kind: "state", number: n, state: "impl_review_checking" });

  const afterReview1 = await detail(n);
  assert.equal(afterReview1.task.review_completed_count, 1);
  assert.equal(afterReview1.task.open_findings_count, 2);
  assert.equal(afterReview1.reviews[0]?.finding_count, 2);
  assert.equal(afterReview1.reviews[0]?.workplace_kind, "main");
  const [f1, f2] = afterReview1.findings;
  assert.ok(f1 && f2);

  // 未対応の指摘が残っていても完了確認にでき、そこから戻せる
  assert.equal((await patch(n, { state: "done_checking", via: "menu" })).status, 200);
  assert.equal((await patch(n, { state: "impl_review_checking", via: "menu" })).status, 200);

  // AI が「AI に任せてよい」で書いた指摘には ☑ が付く（［完了にしない］（元に戻す）で修正中へ戻しても ☑ を付けないのは routes.findings.test.ts）
  assert.deepEqual(afterReview1.findings.map((f) => [f.needs_human, f.selected_for_fix]), [[false, true], [false, true]]);
  await api("PATCH /api/projects/:projectId/tasks/:number/findings/:findingId", { params: { projectId, number: n, findingId: f2.id }, body: { selected_for_fix: false } });
  assert.deepEqual((await detail(n)).findings.map((f) => f.selected_for_fix), [true, false]);

  // ☑ の付いた指摘 1 だけを直す（チェック済みステップは変わらない）。進みは、いまの「修正 1」のステップで数える（直す指摘の進みは fix_selected_*）
  assert.equal((await patch(n, { state: "impl_review_fixing", via: "start" })).status, 200);
  const fixing = await detail(n);
  assert.equal(fixing.steps.find((s) => s.id === stepId)?.checked_at !== null, true);
  assert.deepEqual([fixing.task.steps_total, fixing.task.fix_selected_total, fixing.task.fix_selected_done], [0, 1, 0]);
  await api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number: n }, body: { text: "0 件ガード" } });
  assert.deepEqual([(await detail(n)).task.steps_total, (await detail(n)).task.steps_checked, (await detail(n)).task.steps_list], [1, 0, { kind: "fix", number: 1 }]);

  // AI の見送りには理由が要る（頼まれたときだけ。案内で守る）。直したら修正内容を添えて修正済みにする
  await assert.rejects(tool("edit_task", { kind: "update_finding", number: n, finding_id: f1.id, finding_status: "wont_fix" }), /見送りの理由/);
  await assert.rejects(tool("edit_task", { kind: "update_finding", number: n, finding_id: f1.id, finding_status: "fixed" }), /修正内容を note/);
  await tool("edit_task", { kind: "update_finding", number: n, finding_id: f1.id, finding_status: "fixed", note: "0 件ガードを追加" });
  assert.deepEqual([(await detail(n)).task.fix_selected_total, (await detail(n)).task.fix_selected_done], [1, 1]);

  // AI が修正を終えて実装後レビュー修正済みへ移す。再レビューの前でも完了確認にでき、戻せる
  await tool("edit_task", { kind: "state", number: n, state: "impl_review_fixed" });
  assert.equal((await detail(n)).task.state, "impl_review_fixed");
  assert.equal((await patch(n, { state: "done_checking", via: "menu" })).status, 200);
  assert.equal((await patch(n, { state: "impl_review_fixed", via: "menu" })).status, 200);

  // 再レビュー（2 回目）: AI がレビュー中へ移すと、そのとき回を始める。f1 を再指摘し、履歴に修正記録と再指摘の両方が残る
  await tool("edit_task", { kind: "state", number: n, state: "impl_reviewing" });
  assert.equal((await detail(n)).task.review_started, true);
  await tool("edit_task", { kind: "update_finding", number: n, finding_id: f1.id, finding_status: "open", note: "負数ケースが残る" });
  await tool("edit_task", { kind: "state", number: n, state: "impl_review_checking" });
  const afterReview2 = await detail(n);
  assert.equal(afterReview2.task.review_completed_count, 2);
  assert.deepEqual(afterReview2.reviews.map((r) => [r.review_number, r.finding_count]), [[1, 2], [2, 1]]);
  assert.deepEqual(
    afterReview2.findings.find((f) => f.id === f1.id)?.entries.map((e) => [e.kind, e.review_number, e.note]),
    [
      ["reported", 1, null],
      ["fixed", null, "0 件ガードを追加"],
      ["reopened", 2, "負数ケースが残る"],
    ],
  );

  // 残りの指摘を修正・見送り（理由必須）すると完了確認へ進める
  const missingReason = await api("PATCH /api/projects/:projectId/tasks/:number/findings/:findingId", {
    params: { projectId, number: n, findingId: f2.id },
    body: { status: "wont_fix", note: "  " },
  });
  assert.equal(missingReason.status, 400);
  await api("PATCH /api/projects/:projectId/tasks/:number/findings/:findingId", {
    params: { projectId, number: n, findingId: f2.id },
    body: { status: "wont_fix", note: "別タスクで対応" },
  });
  await api("PATCH /api/projects/:projectId/tasks/:number/findings/:findingId", {
    params: { projectId, number: n, findingId: f1.id },
    body: { status: "fixed", note: "負数も対応" },
  });
  assert.equal((await patch(n, { state: "done_checking", via: "menu" })).status, 200);
});

test("直す ☑ が 0 件なら直すボタンはチャットを作らずに断り、0 件レビュー・完了再試行・同時操作でもレビュー回数が重複しない", async () => {
  const { api, call, projectId, detail, patch, prepareToReviewWaiting, store, openTools } = setupReviews();
  const { n } = await prepareToReviewWaiting("並行と再試行");
  const other = await prepareToReviewWaiting("別タスク");
  const tool = await openTools();

  // 1 回目: 指摘 0 件で完了 → 回数が 1 に増え、finding_count = 0。同じ完了操作を並行・再試行しても 1 回のまま
  await patch(n, { state: "impl_reviewing", via: "start" });
  await tool("edit_task", { kind: "write_viewpoints", number: n, viewpoints: [{ text: "境界値" }] });
  const [r1, r2] = await Promise.all([patch(n, { state: "impl_review_checking", via: "menu" }), patch(n, { state: "impl_review_checking", via: "menu" })]);
  assert.deepEqual([r1.status, r2.status], [200, 200]);
  await patch(n, { state: "impl_review_checking", via: "menu" });
  assert.equal((await detail(n)).task.review_completed_count, 1);
  assert.equal((await detail(n)).reviews[0]?.finding_count, 0);

  // 直す範囲に ☑ の付いた指摘がない（別のタスクの ☑ は数えない）と、直すボタン（new-chat の review_fix）は 409 で断り、チャットを作らない
  await api("POST /api/projects/:projectId/tasks/:number/findings", { params: { projectId, number: other.n }, body: { title: "別タスクの指摘" } });
  const beforeChats = store.chats.list({ projectId, includeArchived: true }).length;
  const none = await api("POST /api/projects/:projectId/tasks/:number/new-chat", { params: { projectId, number: n }, body: { text: "直して", kind: "review_fix" } });
  assert.equal(none.status, 409);
  assert.match(errorOf(none), /直す指摘に ☑ を付けてください/);
  assert.equal(store.chats.list({ projectId, includeArchived: true }).length, beforeChats);
  assert.equal((await detail(n)).task.state, "impl_review_checking");

  // 人が足した指摘には ☑ が付くので直せる。先に実装後レビュー修正ステップ作成へ移してからチャットを始める（☑ は変えない）
  await api("POST /api/projects/:projectId/tasks/:number/findings", { params: { projectId, number: n }, body: { title: "このタスクの指摘" } });
  const started = await api("POST /api/projects/:projectId/tasks/:number/new-chat", { params: { projectId, number: n }, body: { text: "直して", kind: "review_fix" } });
  assert.equal(started.status, 201);
  assert.deepEqual([started.body.detail.task.state, started.body.detail.findings[0]?.selected_for_fix], ["impl_review_fix_step_writing", true]);
  await untilIdle({ call }, started.body.chat.id);
});

test("修正中の未対応戻し・取消でも ☑ を保ち、new-chat で始められなかったときは状態・履歴・控えを戻す（☑ は変えない）", async () => {
  const t = setup({ features: ["tasks", "worktrees"] });
  gitRepo({ dir: t.project.repo_path, files: { "a.txt": "a\n" } });
  const projectId = t.project.id;
  const root = path.join(t.noteFake.defaultDir, t.project.name, "_tasks");
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body as TaskDetail;
  const patch = (number: number, body: Parameters<typeof t.api<"PATCH /api/projects/:projectId/tasks/:number">>[1]["body"]) =>
    t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body });

  const n = (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "ロールバック検証" } })).body.task.number as number;
  await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number: n }, body: { text: "実装" } });
  await t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "impl_waiting", via: "menu" } });
  await patch(n, { state: "implementing", via: "start" });
  await patch(n, { state: "impl_review_waiting", via: "menu" });
  // レビューの回は要らないので、人が指摘を足して確認へ移す（人の指摘はレビューの外のもの）
  const added = await t.api("POST /api/projects/:projectId/tasks/:number/findings", { params: { projectId, number: n }, body: { title: "指摘 A" } });
  const fId = added.body.findings[0]!.id;
  // 人が足した指摘には ☑ が付く（直すボタンは ☑ の付いた指摘を直す）
  assert.equal(added.body.findings[0]?.selected_for_fix, true);
  await patch(n, { state: "impl_review_checking", via: "menu" });

  // 存在しないワークツリーで new-chat 修正開始が失敗すると 実装後レビュー確認に戻り、events・控えにも不発の修正イベントを残さない
  const beforeEvents = (await detail(n)).events.map((e) => e.id);
  const failed = await t.api("POST /api/projects/:projectId/tasks/:number/new-chat", {
    params: { projectId, number: n },
    body: { text: "直して", worktree_path: tempDir(), kind: "review_fix" },
  });
  assert.equal(failed.status, 400);
  const afterRollback = await detail(n);
  assert.equal(afterRollback.task.state, "impl_review_checking");
  assert.equal(afterRollback.findings[0]?.selected_for_fix, true);
  assert.deepEqual(
    afterRollback.events.map((e) => e.id),
    beforeEvents,
  );
  const backup = JSON.parse(fs.readFileSync(path.join(root, "0001_ロールバック検証", ".kickoff-task.json"), "utf8"));
  assert.equal(backup.state, "impl_review_checking");
  assert.equal(
    backup.history.some((h: { to: string }) => h.to === "impl_review_fix_step_writing"),
    false,
  );

  // 修正済みにすると ☑ は外れ、人が未対応へ戻すと付く。取消にしても外れない（状態を移しただけでは外さない）
  await patch(n, { state: "impl_review_fixing", via: "start" });
  const fixedInFix = await t.api("PATCH /api/projects/:projectId/tasks/:number/findings/:findingId", {
    params: { projectId, number: n, findingId: fId },
    body: { status: "fixed", note: "一旦修正" },
  });
  assert.equal(fixedInFix.body.findings[0]?.selected_for_fix, false);
  assert.deepEqual([fixedInFix.body.task.fix_selected_total, fixedInFix.body.task.fix_selected_done], [1, 1]);
  const reopenedInFix = await t.api("PATCH /api/projects/:projectId/tasks/:number/findings/:findingId", {
    params: { projectId, number: n, findingId: fId },
    body: { status: "open", note: "訂正" },
  });
  assert.equal(reopenedInFix.body.findings[0]?.selected_for_fix, true);
  assert.deepEqual([reopenedInFix.body.task.fix_selected_total, reopenedInFix.body.task.fix_selected_done], [1, 0]);

  const cancelled = await patch(n, { state: "cancelled", via: "menu", cancel_reason: "中止" });
  assert.equal(cancelled.body.findings[0]?.selected_for_fix, true);

  // ☑ をすべて外すと、直すボタンは移さずに断る（直すのは ☑ の付いた指摘だけ。自動で ☑ を付けるのはチャットで頼まれたときだけ）
  await patch(n, { state: "impl_review_checking", via: "menu" });
  const addedB = await t.api("POST /api/projects/:projectId/tasks/:number/findings", { params: { projectId, number: n }, body: { title: "指摘 B" } });
  const fB = addedB.body.findings.find((f) => f.title === "指摘 B")!.id;
  for (const findingId of [fId, fB]) {
    await t.api("PATCH /api/projects/:projectId/tasks/:number/findings/:findingId", { params: { projectId, number: n, findingId }, body: { selected_for_fix: false } });
  }
  const refused = await t.api("POST /api/projects/:projectId/tasks/:number/new-chat", { params: { projectId, number: n }, body: { text: "直して", kind: "review_fix" } });
  assert.equal(refused.status, 409);
  const afterRefused = await detail(n);
  assert.equal(afterRefused.task.state, "impl_review_checking");
  assert.deepEqual(
    [fId, fB].map((id) => afterRefused.findings.find((f) => f.id === id)?.selected_for_fix),
    [false, false],
  );
});

test("fix-chat: 実装後レビュー確認から既存チャットで直しを始められ（実装後レビュー修正ステップ作成へ）、待機中は即時・作業中は送信待ちに入り、異常入力では状態を変えない", async () => {
  const t = setup({ features: ["tasks"] });
  const { api, call, project, provider } = t;
  const projectId = project.id;
  const detail = async (number: number) => (await api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body as TaskDetail;
  const patch = (number: number, body: Parameters<typeof api<"PATCH /api/projects/:projectId/tasks/:number">>[1]["body"]) =>
    api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body });

  const n = (await api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "既存チャット修正" } })).body.task.number as number;
  await api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number: n }, body: { text: "実装" } });
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "impl_waiting", via: "menu" } });
  await patch(n, { state: "implementing", via: "start" });
  await patch(n, { state: "impl_review_waiting", via: "menu" });
  await api("POST /api/projects/:projectId/tasks/:number/findings", { params: { projectId, number: n }, body: { title: "指摘 1" } });
  await patch(n, { state: "impl_review_checking", via: "menu" });

  const c1 = await sendAndWait(t, { projectId, text: "下準備" });
  await api("POST /api/projects/:projectId/tasks/:number/chats", { params: { projectId, number: n }, body: { chat_id: c1 } });

  // 別プロジェクトのチャット・アーカイブ済み・存在しないチャット・この状態の直すボタンでない種類は拒否され、実装後レビュー確認のまま
  const otherProj = t.store.projects.create({ name: "別", repo_path: tempDir(), provider: "claude" });
  const otherChat = t.store.chats.create({ project_id: otherProj.id, provider: "claude", title: "別", status: "completed" });
  const archivedChat = t.store.chats.create({ project_id: projectId, provider: "claude", title: "旧", status: "completed" });
  t.store.chats.archive(archivedChat.id, true);
  const fixChat = (body: { chat_id: number; text: string; kind: "review_fix" | "spec_fix" }) => api("POST /api/projects/:projectId/tasks/:number/fix-chat", { params: { projectId, number: n }, body });
  assert.equal((await fixChat({ chat_id: 99999, text: "直す", kind: "review_fix" })).status, 404);
  assert.equal((await fixChat({ chat_id: otherChat.id, text: "直す", kind: "review_fix" })).status, 400);
  assert.equal((await fixChat({ chat_id: archivedChat.id, text: "直す", kind: "review_fix" })).status, 409);
  assert.match(errorOf(await fixChat({ chat_id: c1, text: "直す", kind: "spec_fix" })), /実装後レビュー確認のタスクには「仕様修正開始」で頼めません/);
  assert.equal((await detail(n)).task.state, "impl_review_checking");

  // 正常系 1: 待機中チャット → result: "sent" で即時開始し、AI 文脈に直す指摘（☑）が入る
  const sent = await fixChat({ chat_id: c1, text: "指摘 1 を修正してください", kind: "review_fix" });
  assert.equal(sent.status, 200);
  assert.equal(sent.body.result, "sent");
  assert.equal(sent.body.detail.task.state, "impl_review_fix_step_writing");
  assert.equal(sent.body.detail.findings[0]?.selected_for_fix, true);
  // 実装後レビュー確認のほかの状態（実装後レビュー修正ステップ作成）からの fix-chat は 409 で拒否される
  assert.equal((await fixChat({ chat_id: c1, text: "再送", kind: "review_fix" })).status, 409);
  await untilIdle({ call }, c1);
  assert.match(provider.lastTurnContext ?? "", /状態: 実装後レビュー修正ステップ作成/);
  assert.match(provider.lastTurnContext ?? "", /今回直すレビュー指摘/);

  // 正常系 2: 作業中チャット → result: "queued" で送信待ちに入り、状態も押したときに実装後レビュー修正ステップ作成になる
  await patch(n, { state: "impl_review_checking", via: "menu" });
  const release = provider.hold();
  const c2 = (await api("POST /api/projects/:projectId/chats", { params: { projectId }, body: { text: "作業中" } })).body.id as number;
  await until(() => t.runner.isBusy(c2));
  const queued = await fixChat({ chat_id: c2, text: "続けて指摘修正", kind: "review_fix" });
  assert.equal(queued.status, 200);
  assert.equal(queued.body.result, "queued");
  assert.equal(queued.body.detail.task.state, "impl_review_fix_step_writing");
  release();
  await untilIdle({ call }, c2);
});
