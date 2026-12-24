// API のテスト: タスクのレビュー送信経路（review-chat）・頼むときと送る直前の照らし合わせ（合わなければ保留せずに送信待ちから外して知らせる）・
// 頼んだとき（送信待ちでも）に実装後レビュー中へ移し回は送るとき（onStart）に始める・予約・結合除外・AI 切替。依頼の番号は routes.requests.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { TaskDetail } from "@shared/tasks/types";
import type { FeatureName } from "@/foundation/core/feature";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { until } from "@/foundation/core/testing/until";
import { chatOf, eventsOf, isBusy, liveOf, noticesOf, untilIdle } from "@/features/chat/core/testing";
import { errorOf, setup } from "@/app/core/testing/testServer";

function setupReview(features: readonly FeatureName[] = ["tasks", "queue", "worktrees", "workplaceMove", "projectTrust", "providerSwitch"]) {
  const t = setup({ features });
  const projectId = t.project.id;
  const create = async (name: string) =>
    (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).body.task.number as number;
  const detail = async (number: number) =>
    (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body as TaskDetail;
  const toReviewWaiting = async (number: number, implWorkplace: { kind: "main" | "worktree"; worktree_path: string | null } = { kind: "main", worktree_path: null }) => {
    assert.equal((await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number }, body: { text: "作る" } })).status, 201);
    assert.equal((await t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body: { state: "impl_waiting", via: "menu" } })).status, 200);
    assert.equal((await t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body: { state: "implementing", via: "start", impl_workplace: implWorkplace } })).status, 200);
    assert.equal((await t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body: { state: "impl_review_waiting", via: "menu" } })).status, 200);
  };
  const reviewChat = (number: number, body: { chat_id: number; text: string; options?: { model?: string | null; effort?: "low" | "medium" | "high" | "max" | null; fast_mode?: boolean } }) =>
    t.api("POST /api/projects/:projectId/tasks/:number/review-chat", { params: { projectId, number }, body });
  return { ...t, projectId, create, detail, toReviewWaiting, reviewChat };
}

test("投入時照合: アーカイブ・別タスク・file 由来と子孫・状態不一致・作業場所不一致を 409 で拒否し、直結と直結由来子孫を受け付ける", async () => {
  const t = setupReview();
  const { api, call, store, project, projectId, create, detail, toReviewWaiting, reviewChat } = t;
  gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const n = await create("照合対象");
  const otherTask = await create("別タスク");

  // 実装中（wtPath）の間は状態不一致で 409、実装後レビュー待ちへ移したあとは作業場所不一致（実装 WT に対して本体チャット）で 409
  assert.equal((await api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number: n }, body: { text: "作る" } })).status, 201);
  assert.equal((await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "impl_waiting", via: "menu" } })).status, 200);
  const wtList = (await api("POST /api/projects/:projectId/git/worktrees", { params: { projectId }, body: { branch: "task/0001-rev" } })).body;
  const wtPath = wtList.find((w) => w.branch === "task/0001-rev")!.path;
  await toReviewWaiting(otherTask, { kind: "main", worktree_path: null });
  assert.equal(
    (await api("PATCH /api/projects/:projectId/tasks/:number", {
      params: { projectId, number: n },
      body: { state: "implementing", via: "start", impl_workplace: { kind: "worktree", worktree_path: wtPath } },
    })).status,
    200,
  );
  const wtMainChat = store.chats.create({ project_id: projectId, provider: "claude", title: "直結", status: "completed" });
  assert.equal((await api("POST /api/projects/:projectId/tasks/:number/chats", { params: { projectId, number: n }, body: { chat_id: wtMainChat.id } })).status, 201);
  // running 中は状態不一致で拒否
  assert.equal((await reviewChat(n, { chat_id: wtMainChat.id, text: "見て" })).status, 409);

  assert.equal((await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "impl_review_waiting", via: "menu" } })).status, 200);
  // 作業場所不一致（実装 WT に対して本体チャット）は 409
  assert.match(errorOf(await reviewChat(n, { chat_id: wtMainChat.id, text: "見て" })), /作業場所が異なります|作業場所と異なる/);

  // 本体に実装した別タスク（otherTask）でアーカイブ・別タスク・file 由来と子孫 NG・直結由来 inherited 子チャット OK を検証
  const mainChat = store.chats.create({ project_id: projectId, provider: "claude", title: "本体直結", status: "completed" });
  assert.equal((await api("POST /api/projects/:projectId/tasks/:number/chats", { params: { projectId, number: otherTask }, body: { chat_id: mainChat.id } })).status, 201);

  const archived = store.chats.create({ project_id: projectId, provider: "claude", title: "書庫", status: "completed" });
  assert.equal((await api("POST /api/projects/:projectId/tasks/:number/chats", { params: { projectId, number: otherTask }, body: { chat_id: archived.id } })).status, 201);
  assert.equal((await api("PATCH /api/chats/:chatId", { params: { chatId: archived.id }, body: { archived: true } })).status, 200);
  assert.match(errorOf(await reviewChat(otherTask, { chat_id: archived.id, text: "見て" })), /アーカイブ済み/);

  // 別タスク（n）に紐づいたチャットは otherTask には拒否される
  assert.match(errorOf(await reviewChat(otherTask, { chat_id: wtMainChat.id, text: "見て" })), /紐づいていない/);

  const noteFolder = `_tasks/${(await detail(otherTask)).task.folder}/メモ.md`;
  const fileChat = store.chats.create({ project_id: projectId, provider: "claude", title: "ノート", status: "completed", note_path: noteFolder });
  const fileChild = store.chats.create({ project_id: projectId, provider: "claude", title: "ノートの子", status: "completed", parent_chat_id: fileChat.id });
  const fileGrandChild = store.chats.create({ project_id: projectId, provider: "claude", title: "ノートの孫", status: "completed", parent_chat_id: fileChild.id });
  assert.match(errorOf(await reviewChat(otherTask, { chat_id: fileChat.id, text: "見て" })), /ノートのチャット/);
  assert.match(errorOf(await reviewChat(otherTask, { chat_id: fileChild.id, text: "見て" })), /ノートのチャット/);
  assert.match(errorOf(await reviewChat(otherTask, { chat_id: fileGrandChild.id, text: "見て" })), /ノートのチャット/);

  // impl_workplace 未記録かつ直結チャット 0 件（unavailable / unknown）のタスクは 409 で拒否される
  const unlinkedTask = await create("未記録直結なし");
  await toReviewWaiting(unlinkedTask);
  store.db.prepare("UPDATE tasks SET impl_workplace_kind = NULL, impl_worktree_path = NULL WHERE project_id = ? AND number = ?").run(projectId, unlinkedTask);
  assert.equal((await detail(unlinkedTask)).impl_workplace.kind, "unavailable");
  assert.equal((await reviewChat(unlinkedTask, { chat_id: mainChat.id, text: "見て" })).status, 409);

  // 直結由来の inherited 子チャット（本体）なら受け付け、空きなので即時送信＆reviewing 遷移し options も反映される
  const child = store.chats.create({ project_id: projectId, provider: "claude", title: "直結の子", status: "completed", parent_chat_id: mainChat.id });
  const sent = await reviewChat(otherTask, { chat_id: child.id, text: "子からレビューして", options: { model: "sonnet", effort: "high", fast_mode: true } });
  assert.equal(sent.status, 200);
  assert.equal(sent.body.result, "sent");
  assert.equal(sent.body.detail.task.state, "impl_reviewing");
  await untilIdle({ call }, child.id);
  const updatedChild = await chatOf(t, child.id);
  assert.equal(updatedChild.model, "sonnet");
  assert.equal(updatedChild.effort, "high");
  assert.equal(updatedChild.fast_mode, true);
  assert.equal(updatedChild.task?.link, "inherited");
});

test("信頼待ちの新しいチャットで頼んだ実装後レビューは、頼んだときに実装後レビュー中へ移り、回は信頼して送ったとき（onStart）に始まる", async () => {
  const t = setupReview();
  const { api, project, projectId, provider, create, detail, toReviewWaiting } = t;
  fs.writeFileSync(path.join(project.repo_path, ".mcp.json"), JSON.stringify({ mcpServers: { db: { command: "node", args: ["db.mjs"] } } }));
  const n = await create("信頼待ちレビュー");
  await toReviewWaiting(n, { kind: "main", worktree_path: null });

  const started = await api("POST /api/projects/:projectId/tasks/:number/new-chat", {
    params: { projectId, number: n },
    body: { text: "レビューお願いします", kind: "review" },
  });
  assert.equal(started.status, 201);
  // 信頼待ち（送信待ち）のあいだも実装後レビュー中。回はまだ始めない
  const queued = started.body.detail;
  assert.deepEqual([queued.task.state, queued.task.review_started, queued.reviews.length], ["impl_reviewing", false, 0]);
  assert.equal((await liveOf(t, started.body.chat.id)).queue.waiting, "trust");

  // 信頼すると自動で送られ、AI が実際に始めたとき（onStart）に回が始まる
  await api("PUT /api/projects/:projectId/trust", {
    params: { projectId },
    body: { trust: "trusted", mcps: [{ file: ".mcp.json", name: "db" }] },
  });
  await until(async () => (await detail(n)).task.review_started && !(await isBusy(t, started.body.chat.id)));
  const d = await detail(n);
  assert.deepEqual([d.task.state, d.reviews.map((r) => [r.side, r.review_number, r.status])], ["impl_reviewing", [["impl", 1, "in_progress"]]]);
  assert.match(provider.lastTurnContext ?? "", /実装後レビュー中/);
});

test("停止中の待機あり空きチャットでは末尾に積み、送る直前に作業場所が合わなくなった依頼は保留せずに外して知らせ、後ろの指示を送る。頼み直すと送って回を始める", async () => {
  const t = setupReview();
  const { api, call, project, projectId, create, detail, toReviewWaiting, reviewChat } = t;
  gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const wtList1 = (await api("POST /api/projects/:projectId/git/worktrees", { params: { projectId }, body: { branch: "task/0001-gate" } })).body;
  const wtPath = wtList1.find((w) => w.branch === "task/0001-gate")!.path;

  const n = await create("外すテスト");
  await toReviewWaiting(n, { kind: "worktree", worktree_path: wtPath });
  const chat = (await api("POST /api/projects/:projectId/chats", { params: { projectId }, body: { text: "準備", worktree_path: wtPath } })).body;
  await untilIdle({ call }, chat.id);
  await api("POST /api/projects/:projectId/tasks/:number/chats", { params: { projectId, number: n }, body: { chat_id: chat.id } });

  // 停止中（paused + 既存行）の空きチャットに入れると飛び越さず末尾へ積む。状態は頼んだときに実装後レビュー中へ移し、回はまだ始めない
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chat.id }, body: { text: "先の指示", when: "later", hold: true } });
  await api("POST /api/chats/:chatId/queue", { params: { chatId: chat.id }, body: { commands: [{ op: "set_paused", paused: true }] } });
  const rPaused = await reviewChat(n, { chat_id: chat.id, text: "レビュー1" });
  assert.equal(rPaused.body.result, "queued");
  assert.deepEqual([rPaused.body.detail.task.state, rPaused.body.detail.task.review_started], ["impl_reviewing", false]);
  assert.deepEqual((await liveOf(t, chat.id)).queue.messages.map((m) => m.text), ["先の指示", "レビュー1"]);

  // 後ろに通常の指示を足し、チャットだけ別のワークツリーに動かして、送る直前に作業場所が合わないようにする
  const wtList2 = (await api("POST /api/projects/:projectId/git/worktrees", { params: { projectId }, body: { branch: "task/other" } })).body;
  const wtOther = wtList2.find((w) => w.branch === "task/other")!.path;
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chat.id }, body: { text: "後ろの指示", when: "later", hold: true } });
  await api("POST /api/chats/:chatId/workplace", { params: { chatId: chat.id }, body: { worktree_path: wtOther } });

  // 自動送信を再開すると「先の指示」を送り、「レビュー1」は外して知らせを残し、先頭で止まらずに「後ろの指示」も送る。回は始まらない
  await api("POST /api/chats/:chatId/queue", { params: { chatId: chat.id }, body: { commands: [{ op: "set_paused", paused: false }] } });
  const sentTexts = async () => (await eventsOf(t, chat.id, { types: ["user"] })).flatMap((e) => (e.type === "user" ? [e.data.text] : []));
  await until(async () => (await sentTexts()).includes("後ろの指示") && !(await isBusy(t, chat.id)));
  assert.deepEqual((await sentTexts()).slice(-2), ["先の指示", "後ろの指示"]);
  assert.deepEqual((await liveOf(t, chat.id)).queue.messages, []);
  assert.ok((await noticesOf(t, chat.id)).includes("0001 の依頼を、送信待ちから外しました（実装した作業場所と異なるため送信できません）"));
  assert.deepEqual([(await detail(n)).task.state, (await detail(n)).task.review_started], ["impl_reviewing", false]);

  // チャットを実装した作業場所へ戻して［続ける］で頼み直すと、新しい依頼として送り、送ったときに回が始まる
  await api("POST /api/chats/:chatId/workplace", { params: { chatId: chat.id }, body: { worktree_path: wtPath } });
  assert.equal((await reviewChat(n, { chat_id: chat.id, text: "レビュー2" })).body.result, "sent");
  await until(async () => (await detail(n)).task.review_started && !(await isBusy(t, chat.id)));
  assert.equal((await sentTexts()).at(-1), "レビュー2");
});

test("作業中［すぐ送る］の予約（tell 抑止）・edit・merge 除外・AI 切り替え時の gate 保持＋options リセット", async () => {
  const t = setupReview();
  const { api, call, provider, store, projectId, create, detail, toReviewWaiting, reviewChat } = t;
  const n = await create("操作テスト");
  await toReviewWaiting(n, { kind: "main", worktree_path: null });
  const chat = store.chats.create({ project_id: projectId, provider: "claude", title: "主力", status: "completed" });
  await api("POST /api/projects/:projectId/tasks/:number/chats", { params: { projectId, number: n }, body: { chat_id: chat.id } });

  // 1. 作業中に通常行1・通常行2・レビュー行を積み、作業中にレビュー行へ［すぐ送る］を呼ぶ
  const release = provider.hold();
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chat.id }, body: { text: "最初" } });
  await until(() => provider.prompts.length === 1);
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chat.id }, body: { text: "通常A", when: "later" } });
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chat.id }, body: { text: "通常B", when: "later" } });
  await reviewChat(n, { chat_id: chat.id, text: "レビュー優先", options: { model: "sonnet", effort: "low", fast_mode: true } });

  const beforeIds = (await liveOf(t, chat.id)).queue.messages;
  const revMsgId = beforeIds[2]!.id;

  // 作業中［すぐ送る］: tell に入らず、reserved も null のまま先頭へ移動し、書き直しも gate・options を保持する
  const prioritized = await api("POST /api/chats/:chatId/queue/send", { params: { chatId: chat.id }, body: { mode: "now", ids: [revMsgId] } });
  assert.equal(prioritized.status, 200);
  assert.deepEqual(provider.told, []);
  assert.equal(prioritized.body.reserved, null);
  assert.deepEqual(prioritized.body.messages.map((m) => m.id), [revMsgId, beforeIds[0]!.id, beforeIds[1]!.id]);

  // レビュー行を edit しても gate・options が保たれ、通常A・通常B・レビュー行を同時に merge しても通常のみまとまる
  await api("POST /api/chats/:chatId/queue", {
    params: { chatId: chat.id },
    body: {
      commands: [
        { op: "edit", id: revMsgId, text: "レビュー優先（修正）" },
        { op: "merge", ids: [revMsgId, beforeIds[0]!.id, beforeIds[1]!.id] },
      ],
    },
  });
  const afterMerge = await liveOf(t, chat.id);
  assert.deepEqual(afterMerge.queue.messages.map((m) => m.text), ["レビュー優先（修正）", "通常A\n\n通常B"]);
  assert.equal(afterMerge.queue.messages[0]?.gate?.kind, "task_request");

  // 全体［まとめて 1 件で送る］はレビュー行があるため 409 で拒否される
  assert.equal((await api("POST /api/chats/:chatId/queue/send", { params: { chatId: chat.id }, body: { mode: "all" } })).status, 409);

  // 一時停止にしたあと作業を完了し、AI を claude -> codex へ切り替えると gate 保持のまま options だけリセットされる
  await api("POST /api/chats/:chatId/queue", { params: { chatId: chat.id }, body: { commands: [{ op: "set_paused", paused: true }] } });
  release();
  await untilIdle({ call }, chat.id);

  const preview = await api("GET /api/chats/:chatId/provider-switch", { params: { chatId: chat.id }, query: { target: "codex" } });
  assert.equal(preview.status, 200);
  const switched = await api("POST /api/chats/:chatId/provider-switch", {
    params: { chatId: chat.id },
    body: { target: "codex", confirmation: preview.body.confirmation },
  });
  assert.equal(switched.status, 200);
  // 切り替え後は一時停止（paused）が保たれ、レビュー行の gate 保持・options リセット済み。状態は頼んだときに実装後レビュー中へ移してあり、回はまだ
  const afterSwitch = await liveOf(t, chat.id);
  assert.equal(afterSwitch.queue.paused, true);
  assert.equal(afterSwitch.queue.messages[0]?.gate?.kind, "task_request");
  assert.deepEqual(afterSwitch.queue.messages[0]?.options, {});
  const waiting = (await detail(n)).task;
  assert.deepEqual([waiting.state, waiting.review_started], ["impl_reviewing", false]);

  // 自動送信を再開するとレビュー依頼が送られ、回が始まる
  await api("POST /api/chats/:chatId/queue", { params: { chatId: chat.id }, body: { commands: [{ op: "set_paused", paused: false }] } });
  await until(async () => (await detail(n)).task.review_started && !(await isBusy(t, chat.id)));
  assert.equal((await chatOf(t, chat.id)).provider, "codex");
});

test("作業中孫チャットの送信待ち options 反映・実装後レビュー中の続ける・edit 設定保持・人が戻したあとの古い依頼とアーカイブしたチャットへの依頼は外して知らせる", async () => {
  const t = setupReview();
  const { api, call, provider, store, projectId, create, detail, toReviewWaiting, reviewChat } = t;
  const n = await create("境界復帰テスト");
  await toReviewWaiting(n, { kind: "main", worktree_path: null });
  const root = store.chats.create({ project_id: projectId, provider: "claude", title: "親", status: "completed" });
  await api("POST /api/projects/:projectId/tasks/:number/chats", { params: { projectId, number: n }, body: { chat_id: root.id } });
  const child = store.chats.create({ project_id: projectId, provider: "claude", title: "子", status: "completed", parent_chat_id: root.id });
  const grand = store.chats.create({ project_id: projectId, provider: "claude", title: "孫", status: "completed", parent_chat_id: child.id, model: "sonnet", effort: "high", fast_mode: true });

  // 1. 作業中の直結由来孫チャットへ options 付きで積み、edit で gate と options が保たれる
  const hold1 = provider.hold();
  await api("POST /api/chats/:chatId/messages", { params: { chatId: grand.id }, body: { text: "先発" } });
  await until(() => provider.prompts.at(-1) === "先発");
  const q1 = await reviewChat(n, { chat_id: grand.id, text: "孫レビュー", options: { model: "opus", effort: "low", fast_mode: false } });
  assert.equal(q1.body.result, "queued");
  assert.deepEqual([q1.body.detail.task.state, q1.body.detail.task.review_started], ["impl_reviewing", false]);
  assert.equal((await chatOf(t, grand.id)).model, "sonnet");

  const revId1 = (await liveOf(t, grand.id)).queue.messages[0]!.id;
  await api("POST /api/chats/:chatId/queue", { params: { chatId: grand.id }, body: { commands: [{ op: "edit", id: revId1, text: "孫レビュー改" }] } });
  const editedItem = (await liveOf(t, grand.id)).queue.messages[0]!;
  assert.equal(editedItem.gate?.kind, "task_request");
  assert.deepEqual(editedItem.options, { model: "opus", effort: "low", fast_mode: false });

  // 先発終了後に孫チャットで送信開始 → 回が始まり options も反映
  hold1();
  await until(async () => (await detail(n)).task.review_started && !(await isBusy(t, grand.id)));
  const updatedGrand = await chatOf(t, grand.id);
  assert.equal(updatedGrand.model, "opus");
  assert.equal(updatedGrand.effort, "low");
  assert.equal(updatedGrand.fast_mode, false);
  assert.equal((await detail(n)).reviews.length, 1);

  // 既に reviewing の状態で続ける（review-chat）を送ってもレビュー回が増えない
  const cont = await reviewChat(n, { chat_id: grand.id, text: "追加レビュー" });
  assert.equal(cont.body.result, "sent");
  await untilIdle({ call }, grand.id);
  assert.equal((await detail(n)).task.state, "impl_reviewing");
  assert.equal((await detail(n)).reviews.length, 1);

  // 2. 作業中にレビュー行を積むと、そのあいだはロック（送信待ちに入っている）。送信待ちを止めて作業が終わると外れ、人がレビューを中断して実装後レビュー待ちへ
  //    戻すと、いまの依頼の番号が消えるので、送る直前の照らし合わせで古い依頼として外れて知らせが残る（回は始めない。保留もしない）
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "impl_review_checking", via: "menu" } });
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "spec_writing", via: "menu" } });
  await toReviewWaiting(n, { kind: "main", worktree_path: null });
  const hold2 = provider.hold();
  await api("POST /api/chats/:chatId/messages", { params: { chatId: grand.id }, body: { text: "先発2" } });
  await until(() => provider.prompts.at(-1) === "先発2");
  await reviewChat(n, { chat_id: grand.id, text: "状態復帰待ちレビュー" });
  const locked = await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "impl_review_waiting", via: "undo" } });
  assert.equal(locked.status, 409);
  assert.match(errorOf(locked), /^チャット「孫」の送信待ちに入っています。送信待ちから消すと移せます$/);
  await api("POST /api/chats/:chatId/queue", { params: { chatId: grand.id }, body: { commands: [{ op: "set_paused", paused: true }] } });
  hold2();
  await untilIdle({ call }, grand.id);
  // 回が始まる前のレビュー中から人が抜けるのは、中断して戻す（via: undo）だけ
  assert.equal((await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "spec_writing", via: "menu" } })).status, 400);
  assert.equal((await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "impl_review_waiting", via: "undo" } })).status, 200);
  await api("POST /api/chats/:chatId/queue", { params: { chatId: grand.id }, body: { commands: [{ op: "set_paused", paused: false }] } });
  await until(async () => (await liveOf(t, grand.id)).queue.messages.length === 0 && !(await isBusy(t, grand.id)));
  assert.ok((await noticesOf(t, grand.id)).includes("0001 の古い依頼を、送信待ちから外しました"));
  assert.equal(provider.prompts.some((p) => p.includes("状態復帰待ちレビュー")), false);
  assert.deepEqual([(await detail(n)).task.state, (await detail(n)).reviews.length], ["impl_review_waiting", 1]);

  // 3. アーカイブしたチャットへの実装後レビューの依頼は、送る直前のつながりの確かめで外れ、わけを添えて知らせる（回は始めない）
  await api("POST /api/chats/:chatId/queue", { params: { chatId: grand.id }, body: { commands: [{ op: "set_paused", paused: true }] } });
  await api("POST /api/chats/:chatId/messages", { params: { chatId: grand.id }, body: { text: "先頭ダミー", when: "later", hold: true } });
  await reviewChat(n, { chat_id: grand.id, text: "アーカイブ待ちレビュー" });
  const dummyId = (await liveOf(t, grand.id)).queue.messages[0]!.id;
  await api("POST /api/chats/:chatId/queue", { params: { chatId: grand.id }, body: { commands: [{ op: "remove", ids: [dummyId] }] } });
  assert.equal((await api("PATCH /api/chats/:chatId", { params: { chatId: grand.id }, body: { archived: true } })).status, 200);
  await api("POST /api/chats/:chatId/queue", { params: { chatId: grand.id }, body: { commands: [{ op: "set_paused", paused: false }] } });
  await until(async () => (await liveOf(t, grand.id)).queue.messages.length === 0 && !(await isBusy(t, grand.id)));
  assert.ok((await noticesOf(t, grand.id)).includes("0001 の依頼を、送信待ちから外しました（アーカイブ済みのチャットではレビューを頼めません）"));
  assert.equal((await detail(n)).reviews.length, 1);
});
