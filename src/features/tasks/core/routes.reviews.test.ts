// API・AI ツールのテスト: レビューの回・指摘・修正対象の選択・レビュー指摘修正中・再レビュー必須・作業場所記録・再試行と同時完了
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
    await t.api("POST /api/projects/:projectId/tasks/:number/confirm", { params: { projectId, number: n } });
    await patch(n, { state: "running" });
    await t.api("PATCH /api/projects/:projectId/tasks/:number/steps/:stepId", { params: { projectId, number: n, stepId }, body: { checked: true } });
    await patch(n, { state: "review_waiting" });
    return { n, stepId };
  };
  const openTools = async () => {
    await sendAndWait(t, { projectId, text: "x" });
    const servers = tools.lastTools();
    return (name: string, input: Record<string, unknown>) => tools.call(name, input, servers);
  };
  return { ...t, projectId, create, detail, patch, prepareToReviewWaiting, openTools };
}

test("初回レビュー待ちは直接完了でき、指摘修正後のレビュー待ちは再レビュー完了まで直接完了を拒否する", async () => {
  const { api, projectId, detail, patch, prepareToReviewWaiting, openTools } = setupReviews();
  const tool = await openTools();

  // 初回レビュー待ちからはそのまま完了できる
  const first = await prepareToReviewWaiting("初回完了");
  assert.equal((await patch(first.n, { state: "done" })).status, 200);
  assert.equal((await detail(first.n)).task.state, "done");

  // レビュー → 指摘 2 件 → 確認待ち → 1 件選択して修正 → レビュー待ち（再レビュー必須）→ 再レビュー → 再指摘 → 0 件レビュー
  const { n, stepId } = await prepareToReviewWaiting("指摘修正の流れ");
  await patch(n, { state: "reviewing", review_workplace: { kind: "main", worktree_path: null } });
  await tool("edit_task", { kind: "add_finding", number: n, title: "境界値漏れ", body: "0 件で落ちる", evidence: "src/a.ts:10" });
  await tool("edit_task", { kind: "add_finding", number: n, title: "表現の揺れ", body: "統一する" });
  await tool("edit_task", { kind: "state", number: n, state: "confirming" });

  const afterReview1 = await detail(n);
  assert.equal(afterReview1.task.review_completed_count, 1);
  assert.equal(afterReview1.task.open_findings_count, 2);
  assert.equal(afterReview1.reviews[0]?.finding_count, 2);
  assert.equal(afterReview1.reviews[0]?.workplace_kind, "main");
  const [f1, f2] = afterReview1.findings;
  assert.ok(f1 && f2);

  // 未対応の指摘が残っている間は完了できない
  const blockedDone = await patch(n, { state: "done" });
  assert.equal(blockedDone.status, 409);
  assert.match(errorOf(blockedDone), /未対応のレビュー指摘が 2 件/);

  // 指摘を選ばずにはレビュー指摘修正中へ移せない
  const noTargets = await patch(n, { state: "review_fixing" });
  assert.equal(noTargets.status, 400);

  // 指摘 1 だけを選んで修正開始（実装の回とチェック済みステップは変わらない）
  assert.equal((await patch(n, { state: "review_fixing", fix_finding_ids: [f1.id] })).status, 200);
  const fixing = await detail(n);
  assert.equal(fixing.task.round, 1);
  assert.equal(fixing.steps.find((s) => s.id === stepId)?.checked_at !== null, true);
  assert.deepEqual([fixing.task.steps_total, fixing.task.steps_checked], [1, 0]);

  // AI は見送りできず、修正内容を添えて修正済みにする
  await assert.rejects(tool("edit_task", { kind: "update_finding", number: n, finding_id: f1.id, finding_status: "wont_fix", note: "省略" }), /利用者だけ/);
  await assert.rejects(tool("edit_task", { kind: "update_finding", number: n, finding_id: f1.id, finding_status: "fixed" }), /修正内容を note/);
  await tool("edit_task", { kind: "update_finding", number: n, finding_id: f1.id, finding_status: "fixed", note: "0 件ガードを追加" });
  assert.deepEqual([(await detail(n)).task.steps_total, (await detail(n)).task.steps_checked], [1, 1]);

  // AI が修正完了してレビュー待ちへ戻す → 再レビュー必須になり直接完了は拒否される
  await tool("edit_task", { kind: "state", number: n, state: "review_waiting" });
  const waiting = await detail(n);
  assert.equal(waiting.task.needs_re_review, true);
  const blockedAfterFix = await patch(n, { state: "done" });
  assert.equal(blockedAfterFix.status, 409);
  assert.match(errorOf(blockedAfterFix), /再レビューを済ませてから完了/);

  // 再レビュー（2 回目）: 同じ実装回のまま f1 を再指摘し、履歴に修正記録と再指摘の両方が残る
  await tool("edit_task", { kind: "state", number: n, state: "reviewing" });
  await tool("edit_task", { kind: "update_finding", number: n, finding_id: f1.id, finding_status: "open", note: "負数ケースが残る" });
  await tool("edit_task", { kind: "state", number: n, state: "confirming" });
  const afterReview2 = await detail(n);
  assert.equal(afterReview2.task.review_completed_count, 2);
  assert.equal(afterReview2.task.needs_re_review, false);
  assert.deepEqual(afterReview2.reviews.map((r) => [r.review_number, r.finding_count]), [[1, 2], [2, 1]]);
  assert.deepEqual(
    afterReview2.findings.find((f) => f.id === f1.id)?.entries.map((e) => [e.kind, e.review_number, e.note]),
    [
      ["reported", 1, null],
      ["fixed", null, "0 件ガードを追加"],
      ["reopened", 2, "負数ケースが残る"],
    ],
  );

  // 残りの指摘を修正・見送り（理由必須）すると完了できる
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
  assert.equal((await patch(n, { state: "done" })).status, 200);
});

test("修正開始の検証失敗ではチャットを作らず、0 件レビュー・完了再試行・同時操作でもレビュー回数が重複しない", async () => {
  const { api, call, projectId, detail, patch, prepareToReviewWaiting, store } = setupReviews();
  const { n } = await prepareToReviewWaiting("並行と再試行");
  const other = await prepareToReviewWaiting("別タスク");

  // 1 回目: 指摘 0 件で完了 → 回数が 1 に増え、finding_count = 0。同じ完了操作を並行・再試行しても 1 回のまま
  await patch(n, { state: "reviewing" });
  const [r1, r2] = await Promise.all([patch(n, { state: "confirming" }), patch(n, { state: "confirming" })]);
  assert.deepEqual([r1.status, r2.status], [200, 200]);
  await patch(n, { state: "confirming" });
  assert.equal((await detail(n)).task.review_completed_count, 1);
  assert.equal((await detail(n)).reviews[0]?.finding_count, 0);

  // 別タスクの指摘や空配列で new-chat による修正開始を呼んでも失敗し、チャットは作られない
  const otherFinding = (
    await api("POST /api/projects/:projectId/tasks/:number/findings", {
      params: { projectId, number: other.n },
      body: { title: "別タスクの指摘" },
    })
  ).body.findings[0]!;
  const beforeChats = store.chats.list({ projectId, includeArchived: true }).length;
  const bad1 = await api("POST /api/projects/:projectId/tasks/:number/new-chat", {
    params: { projectId, number: n },
    body: { text: "直して", fix_finding_ids: [] },
  });
  const bad2 = await api("POST /api/projects/:projectId/tasks/:number/new-chat", {
    params: { projectId, number: n },
    body: { text: "直して", fix_finding_ids: [otherFinding.id] },
  });
  assert.deepEqual([bad1.status, bad2.status], [400, 400]);
  assert.equal(store.chats.list({ projectId, includeArchived: true }).length, beforeChats);
  assert.equal((await detail(n)).task.state, "confirming");

  // 正しい未対応指摘を登録して new-chat で修正開始 → 先に状態と対象が保存されてチャットが起動する
  const ownFinding = (
    await api("POST /api/projects/:projectId/tasks/:number/findings", {
      params: { projectId, number: n },
      body: { title: "このタスクの指摘" },
    })
  ).body.findings[0]!;
  const started = await api("POST /api/projects/:projectId/tasks/:number/new-chat", {
    params: { projectId, number: n },
    body: { text: "直して", fix_finding_ids: [ownFinding.id] },
  });
  assert.equal(started.status, 201);
  assert.equal(started.body.detail.task.state, "review_fixing");
  assert.equal(started.body.detail.findings[0]?.selected_for_fix, true);
  await untilIdle({ call }, started.body.chat.id);
});

test("修正中の未対応戻しでは選択対象を保持し、取消時は選択解除・new-chat失敗時は履歴と控えも元に戻す", async () => {
  const t = setup({ features: ["tasks", "worktrees"] });
  gitRepo({ dir: t.project.repo_path, files: { "a.txt": "a\n" } });
  const projectId = t.project.id;
  const root = path.join(t.noteFake.defaultDir, t.project.name, "タスク");
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body as TaskDetail;
  const patch = (number: number, body: Parameters<typeof t.api<"PATCH /api/projects/:projectId/tasks/:number">>[1]["body"]) =>
    t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body });

  const n = (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "ロールバック検証" } })).body.task.number as number;
  await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number: n }, body: { text: "実装" } });
  await t.api("POST /api/projects/:projectId/tasks/:number/confirm", { params: { projectId, number: n } });
  await patch(n, { state: "running" });
  await patch(n, { state: "review_waiting" });
  await patch(n, { state: "reviewing" });
  const added = await t.api("POST /api/projects/:projectId/tasks/:number/findings", { params: { projectId, number: n }, body: { title: "指摘 A" } });
  const fId = added.body.findings[0]!.id;
  await patch(n, { state: "confirming" });

  // 存在しないワークツリーで new-chat 修正開始が失敗すると confirming に戻り、events・控えにも不発の修正イベントを残さない
  const beforeEvents = (await detail(n)).events.map((e) => e.id);
  const failed = await t.api("POST /api/projects/:projectId/tasks/:number/new-chat", {
    params: { projectId, number: n },
    body: { text: "直して", worktree_path: tempDir(), fix_finding_ids: [fId] },
  });
  assert.equal(failed.status, 400);
  const afterRollback = await detail(n);
  assert.equal(afterRollback.task.state, "confirming");
  assert.equal(afterRollback.findings[0]?.selected_for_fix, false);
  assert.deepEqual(
    afterRollback.events.map((e) => e.id),
    beforeEvents,
  );
  const backup = JSON.parse(fs.readFileSync(path.join(root, "0001_ロールバック検証", ".kickoff-task.json"), "utf8"));
  assert.equal(backup.state, "confirming");
  assert.equal(
    backup.history.some((h: { to: string }) => h.to === "review_fixing"),
    false,
  );

  // review_fixing 中に fixed → open へ戻しても selected_for_fix は保持され、cancelled で解除される
  await patch(n, { state: "review_fixing", fix_finding_ids: [fId] });
  await t.api("PATCH /api/projects/:projectId/tasks/:number/findings/:findingId", {
    params: { projectId, number: n, findingId: fId },
    body: { status: "fixed", note: "一旦修正" },
  });
  const reopenedInFix = await t.api("PATCH /api/projects/:projectId/tasks/:number/findings/:findingId", {
    params: { projectId, number: n, findingId: fId },
    body: { status: "open", note: "訂正" },
  });
  assert.equal(reopenedInFix.body.findings[0]?.selected_for_fix, true);
  assert.deepEqual([reopenedInFix.body.task.fix_selected_total, reopenedInFix.body.task.fix_selected_done], [1, 0]);

  const cancelled = await patch(n, { state: "cancelled", cancel_reason: "中止" });
  assert.equal(cancelled.body.findings[0]?.selected_for_fix, false);
});

test("fix-chat: 確認待ちから既存チャットで修正を始められ、待機中は即時・作業中は送信待ちに入り、異常入力では状態を変えない", async () => {
  const t = setup({ features: ["tasks"] });
  const { api, call, project, provider } = t;
  const projectId = project.id;
  const detail = async (number: number) => (await api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body as TaskDetail;
  const patch = (number: number, body: Parameters<typeof api<"PATCH /api/projects/:projectId/tasks/:number">>[1]["body"]) =>
    api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body });

  const n = (await api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "既存チャット修正" } })).body.task.number as number;
  await api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number: n }, body: { text: "実装" } });
  await api("POST /api/projects/:projectId/tasks/:number/confirm", { params: { projectId, number: n } });
  await patch(n, { state: "running" });
  await patch(n, { state: "review_waiting" });
  await patch(n, { state: "reviewing" });
  const added = await api("POST /api/projects/:projectId/tasks/:number/findings", { params: { projectId, number: n }, body: { title: "指摘 1" } });
  const fId = added.body.findings[0]!.id;
  await patch(n, { state: "confirming" });

  const c1 = await sendAndWait(t, { projectId, text: "下準備" });
  await api("POST /api/projects/:projectId/tasks/:number/chats", { params: { projectId, number: n }, body: { chat_id: c1 } });

  // 別プロジェクトのチャット・アーカイブ済み・存在しないチャット・空指摘は拒否され、確認待ちのまま
  const otherProj = t.store.projects.create({ name: "別", repo_path: tempDir(), provider: "claude" });
  const otherChat = t.store.chats.create({ project_id: otherProj.id, provider: "claude", title: "別", status: "completed" });
  const archivedChat = t.store.chats.create({ project_id: projectId, provider: "claude", title: "旧", status: "completed" });
  t.store.chats.archive(archivedChat.id, true);
  assert.equal((await api("POST /api/projects/:projectId/tasks/:number/fix-chat", { params: { projectId, number: n }, body: { chat_id: 99999, text: "直す", fix_finding_ids: [fId] } })).status, 404);
  assert.equal((await api("POST /api/projects/:projectId/tasks/:number/fix-chat", { params: { projectId, number: n }, body: { chat_id: otherChat.id, text: "直す", fix_finding_ids: [fId] } })).status, 400);
  assert.equal((await api("POST /api/projects/:projectId/tasks/:number/fix-chat", { params: { projectId, number: n }, body: { chat_id: archivedChat.id, text: "直す", fix_finding_ids: [fId] } })).status, 409);
  assert.equal((await api("POST /api/projects/:projectId/tasks/:number/fix-chat", { params: { projectId, number: n }, body: { chat_id: c1, text: "直す", fix_finding_ids: [] } })).status, 400);
  assert.equal((await detail(n)).task.state, "confirming");

  // 正常系 1: 待機中チャット → result: "sent" で即時開始し、AI 文脈に修正対象が入る
  const sent = await api("POST /api/projects/:projectId/tasks/:number/fix-chat", {
    params: { projectId, number: n },
    body: { chat_id: c1, text: "指摘 1 を修正してください", fix_finding_ids: [fId] },
  });
  assert.equal(sent.status, 200);
  assert.equal(sent.body.result, "sent");
  assert.equal(sent.body.detail.task.state, "review_fixing");
  assert.equal(sent.body.detail.findings[0]?.selected_for_fix, true);
  // 確認待ち以外の状態（review_fixing）からの fix-chat は 409 で拒否される
  assert.equal((await api("POST /api/projects/:projectId/tasks/:number/fix-chat", { params: { projectId, number: n }, body: { chat_id: c1, text: "再送", fix_finding_ids: [fId] } })).status, 409);
  await untilIdle({ call }, c1);
  assert.match(provider.lastTurnContext ?? "", /状態: レビュー指摘修正中/);
  assert.match(provider.lastTurnContext ?? "", /今回修正対象のレビュー指摘/);

  // 正常系 2: 作業中チャット → result: "queued" で送信待ちに入り、状態も review_fixing になる
  await patch(n, { state: "review_waiting" });
  await patch(n, { state: "reviewing" });
  await patch(n, { state: "confirming" });
  const release = provider.hold();
  const c2 = (await api("POST /api/projects/:projectId/chats", { params: { projectId }, body: { text: "作業中" } })).body.id as number;
  await until(() => t.runner.isBusy(c2));
  const queued = await api("POST /api/projects/:projectId/tasks/:number/fix-chat", {
    params: { projectId, number: n },
    body: { chat_id: c2, text: "続けて指摘修正", fix_finding_ids: [fId] },
  });
  assert.equal(queued.status, 200);
  assert.equal(queued.body.result, "queued");
  assert.equal(queued.body.detail.task.state, "review_fixing");
  release();
  await untilIdle({ call }, c2);
});
