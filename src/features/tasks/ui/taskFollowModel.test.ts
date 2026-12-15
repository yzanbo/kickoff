import assert from "node:assert/strict";
import { test } from "vitest";
import type { ChatTask } from "@shared/chat/chatTask";
import type { ChatDisplaySelection } from "@/features/chat/ui";
import { cancelPendingFollow, evaluateTaskFollow, initialTaskFollowState, isFollowIntentValid, type TaskFollowContext } from "./taskFollowModel";

const taskRef = (number: number, link: ChatTask["link"] = "direct"): ChatTask => ({
  number,
  name: `タスク ${number}`,
  state: "running",
  state_changed_at: "2026-12-15T00:00:00Z",
  link,
});
const chatOf = (id: number, projectId: number, task: ChatTask | null) => ({ id, project_id: projectId, task });
const sel = (seq: number, chatId: number, projectId = 1, source: "main" | "side" = "main"): ChatDisplaySelection => ({ seq, chatId, projectId, source });
const ctxOf = (overrides: Partial<TaskFollowContext> = {}): TaskFollowContext => ({ enabled: true, visible: true, projectId: 1, open: 42, ...overrides });

test("表示中のツールパネルにある同一プロジェクトの別タスク詳細だけを切り替える", () => {
  const s0 = initialTaskFollowState(0);
  const r1 = evaluateTaskFollow(s0, ctxOf({ open: 42 }), sel(1, 100), chatOf(100, 1, taskRef(71)));
  assert.deepEqual(r1.intent, { seq: 1, chatId: 100, projectId: 1, fromTask: 42, toTask: 71 });
  assert.equal(r1.state.settledSeq, 1);

  // 同じチャットで紐づけだけが後から変わっても、同じ seq では再発火しない
  const r2 = evaluateTaskFollow(r1.state, ctxOf({ open: 71 }), sel(1, 100), chatOf(100, 1, taskRef(88)));
  assert.equal(r2.intent, null);
  assert.equal(r2.abortConfirm, false);

  // 右の欄で開いた子チャット（親から引き継いだタスクも含む）でも切り替わる
  const r3 = evaluateTaskFollow(r1.state, ctxOf({ open: 42 }), sel(2, 101, 1, "side"), chatOf(101, 1, taskRef(71, "inherited")));
  assert.deepEqual(r3.intent, { seq: 2, chatId: 101, projectId: 1, fromTask: 42, toTask: 71 });
});

test("一覧・閉じたパネル・対象外の置き場所・別プロジェクト・紐づきなし・同じタスクでは表示を保つ", () => {
  const s0 = initialTaskFollowState(0);

  // 右の欄や画面だけの別ウィンドウ（enabled: false）
  assert.equal(evaluateTaskFollow(s0, ctxOf({ enabled: false }), sel(1, 100), chatOf(100, 1, taskRef(71))).intent, null);

  // 一覧表示中（open: 0）: 選択を消費し、あとから詳細を開いても過去の選択で切り替わらない
  const listRes = evaluateTaskFollow(s0, ctxOf({ open: 0 }), sel(1, 100), chatOf(100, 1, taskRef(71)));
  assert.equal(listRes.intent, null);
  assert.equal(listRes.state.settledSeq, 1);
  assert.equal(evaluateTaskFollow(listRes.state, ctxOf({ open: 42 }), sel(1, 100), chatOf(100, 1, taskRef(71))).intent, null);

  // 閉じたパネル（visible: false）: 選択を消費し、あとから開いても過去の選択で切り替わらない
  const closedRes = evaluateTaskFollow(s0, ctxOf({ visible: false }), sel(2, 100), chatOf(100, 1, taskRef(71)));
  assert.equal(closedRes.intent, null);
  assert.equal(closedRes.state.settledSeq, 2);
  assert.equal(evaluateTaskFollow(closedRes.state, ctxOf({ visible: true }), sel(2, 100), chatOf(100, 1, taskRef(71))).intent, null);

  // 別プロジェクトのチャット
  assert.equal(evaluateTaskFollow(s0, ctxOf({ projectId: 1 }), sel(3, 200, 2), chatOf(200, 2, taskRef(71))).intent, null);

  // 紐づきなし・同じタスクを表示中
  assert.equal(evaluateTaskFollow(s0, ctxOf({ open: 42 }), sel(4, 100), chatOf(100, 1, null)).intent, null);
  assert.equal(evaluateTaskFollow(s0, ctxOf({ open: 42 }), sel(5, 100), chatOf(100, 1, taskRef(42))).intent, null);
});

test("紐づくタスクの読み込み完了前に手動で別のタスクを選んだら、読み込み完了後も手動選択を保つ", () => {
  const s0 = initialTaskFollowState(0);

  // チャット 100 を開いた時点ではまだ未読み込み → 保留になる
  const waiting = evaluateTaskFollow(s0, ctxOf({ open: 42 }), sel(1, 100), undefined);
  assert.equal(waiting.intent, null);
  assert.deepEqual(waiting.state.pending, { seq: 1, chatId: 100, projectId: 1, fromTask: 42 });

  // 読み込み完了前に利用者がタスク 56 を手動選択（cancelPendingFollow）
  const cancelled = cancelPendingFollow(waiting.state, 1);
  assert.equal(cancelled.pending, null);
  assert.equal(cancelled.settledSeq, 1);

  // あとからチャット 100 の情報（タスク 71）が届いても切り替えない
  const afterLoad = evaluateTaskFollow(cancelled, ctxOf({ open: 56 }), sel(1, 100), chatOf(100, 1, taskRef(71)));
  assert.equal(afterLoad.intent, null);

  // cancelPendingFollow を通さず外部から open が変わった場合も、fromTask 不一致でキャンセルされる
  const externalChange = evaluateTaskFollow(waiting.state, ctxOf({ open: 56 }), sel(1, 100), chatOf(100, 1, taskRef(71)));
  assert.equal(externalChange.intent, null);
  assert.equal(externalChange.state.settledSeq, 1);
});

test("isFollowIntentValid: チャット・表示中の詳細・行き先がすべて一致するときだけ有効", () => {
  const intent = { seq: 3, chatId: 100, projectId: 1, fromTask: 42, toTask: 71 };
  const base = { selection: sel(3, 100), visible: true, projectId: 1, open: 42, chat: chatOf(100, 1, taskRef(71)) };

  assert.equal(isFollowIntentValid(intent, base), true);
  assert.equal(isFollowIntentValid(intent, { ...base, selection: sel(4, 101) }), false);
  assert.equal(isFollowIntentValid(intent, { ...base, selection: null }), false);
  assert.equal(isFollowIntentValid(intent, { ...base, open: 56 }), false);
  assert.equal(isFollowIntentValid(intent, { ...base, visible: false }), false);
  assert.equal(isFollowIntentValid(intent, { ...base, chat: chatOf(100, 1, taskRef(88)) }), false);
  assert.equal(isFollowIntentValid(intent, { ...base, chat: chatOf(100, 1, null) }), false);
});
