import assert from "node:assert/strict";
import { test } from "vitest";
import type { ChatTask } from "@shared/chat/chatTask";
import type { ChatDisplaySelection } from "@/features/chat/ui";
import { createStepDrafts, type StepDraftTarget } from "./detail/stepDrafts";
import {
  cancelPendingFollow,
  evaluateTaskFollow,
  followConfirmCopy,
  initialTaskFollowState,
  isFollowIntentValid,
  resolveInitialSettledSeq,
  runTaskFollowIntent,
  type FollowConfirmChoice,
  type TaskFollowContext,
  type TaskFollowIntent,
} from "./taskFollowModel";

/** 外から解決できる Promise */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const taskRef = (number: number, link: ChatTask["link"] = "direct"): ChatTask => ({
  number,
  name: `タスク ${number}`,
  state: "implementing",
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

test("followConfirmCopy: 編集中と切り替え先のタスク番号を 4 桁で示す", () => {
  const copy = followConfirmCopy({ fromTask: 42, toTask: 71 });
  assert.match(copy.message, /0042/);
  assert.match(copy.message, /0071/);
});

test("書きかけありの確認 3 択: 保存成功で切替・保存失敗で残留・破棄で切替・キャンセルで維持", async () => {
  const intent: TaskFollowIntent = { seq: 1, chatId: 100, projectId: 1, fromTask: 42, toTask: 71 };

  // 1. 保存して切り替える（成功）
  const d1 = createStepDrafts();
  d1.setDraft("current", "保存するステップ");
  const switched1: number[] = [];
  const res1 = await runTaskFollowIntent(intent, new AbortController().signal, {
    isValid: () => true,
    hasUnsavedDrafts: () => d1.hasUnsavedDrafts(),
    hasInFlight: () => d1.hasInFlight(),
    confirm: async () => "save",
    saveDrafts: () => d1.saveAll(async () => true),
    waitInFlight: () => d1.waitInFlight(),
    discardDrafts: () => d1.discardAll(),
    switchTo: (n) => switched1.push(n),
  });
  assert.equal(res1, "switched");
  assert.deepEqual(switched1, [71]);
  assert.equal(d1.getDraft("current"), "");

  // 2. 保存して切り替える（失敗 → 切り替えず入力を残す）
  const d2 = createStepDrafts();
  d2.setDraft("list:2", "失敗するステップ");
  const switched2: number[] = [];
  const res2 = await runTaskFollowIntent(intent, new AbortController().signal, {
    isValid: () => true,
    hasUnsavedDrafts: () => d2.hasUnsavedDrafts(),
    hasInFlight: () => d2.hasInFlight(),
    confirm: async () => "save",
    saveDrafts: () => d2.saveAll(async () => false),
    waitInFlight: () => d2.waitInFlight(),
    discardDrafts: () => d2.discardAll(),
    switchTo: (n) => switched2.push(n),
  });
  assert.equal(res2, "failed");
  assert.deepEqual(switched2, []);
  assert.equal(d2.getDraft("list:2"), "失敗するステップ");

  // 3. 保存せずに切り替える（破棄して切替）
  const d3 = createStepDrafts();
  d3.setDraft("current", "捨てるステップ");
  const switched3: number[] = [];
  const res3 = await runTaskFollowIntent(intent, new AbortController().signal, {
    isValid: () => true,
    hasUnsavedDrafts: () => d3.hasUnsavedDrafts(),
    hasInFlight: () => d3.hasInFlight(),
    confirm: async () => "discard",
    saveDrafts: () => d3.saveAll(async () => true),
    waitInFlight: () => d3.waitInFlight(),
    discardDrafts: () => d3.discardAll(),
    switchTo: (n) => switched3.push(n),
  });
  assert.equal(res3, "switched");
  assert.deepEqual(switched3, [71]);
  assert.equal(d3.getDraft("current"), "");

  // 4. キャンセル（入力もタスクもそのまま）
  const d4 = createStepDrafts();
  d4.setDraft("current", "残すステップ");
  const switched4: number[] = [];
  const res4 = await runTaskFollowIntent(intent, new AbortController().signal, {
    isValid: () => true,
    hasUnsavedDrafts: () => d4.hasUnsavedDrafts(),
    hasInFlight: () => d4.hasInFlight(),
    confirm: async () => null,
    saveDrafts: () => d4.saveAll(async () => true),
    waitInFlight: () => d4.waitInFlight(),
    discardDrafts: () => d4.discardAll(),
    switchTo: (n) => switched4.push(n),
  });
  assert.equal(res4, "cancelled");
  assert.deepEqual(switched4, []);
  assert.equal(d4.getDraft("current"), "残すステップ");
});

test("確認中にチャットが再移動したとき: 古い回答が届いても保存・破棄・切り替えを行わない", async () => {
  const intent: TaskFollowIntent = { seq: 1, chatId: 100, projectId: 1, fromTask: 42, toTask: 71 };
  const drafts = createStepDrafts();
  drafts.setDraft("current", "書きかけ");

  const confirmGate = deferred<FollowConfirmChoice>();
  const controller = new AbortController();
  let saved = 0;
  let discarded = 0;
  const switched: number[] = [];

  const running = runTaskFollowIntent(intent, controller.signal, {
    isValid: () => !controller.signal.aborted,
    hasUnsavedDrafts: () => drafts.hasUnsavedDrafts(),
    hasInFlight: () => drafts.hasInFlight(),
    confirm: () => confirmGate.promise,
    saveDrafts: async () => {
      saved++;
      return true;
    },
    waitInFlight: () => drafts.waitInFlight(),
    discardDrafts: () => {
      discarded++;
      drafts.discardAll();
    },
    switchTo: (n) => switched.push(n),
  });

  // 確認中にチャットが変わり古い確認を中断 → そのあとに古い "discard" / "save" 回答が遅れて届いても適用しない
  controller.abort();
  confirmGate.resolve("discard");
  assert.equal(await running, "stale");
  assert.equal(saved, 0);
  assert.equal(discarded, 0);
  assert.deepEqual(switched, []);
  assert.equal(drafts.getDraft("current"), "書きかけ");
});

test("保存を開始したあと応答より先にチャットが変わったとき: 二重追加せず古い行き先へ切り替わらず新しい行き先へ移る", async () => {
  const drafts = createStepDrafts();
  drafts.setDraft("current", "保存中ステップ");

  const postGate = deferred<boolean>();
  const sent: { target: StepDraftTarget; text: string }[] = [];
  const switched: number[] = [];

  // 1 回目: チャット A（タスク 71）で確認に「保存して切り替える」を押して POST 送信開始
  const c1 = new AbortController();
  let currentSeq = 1;
  const intent1: TaskFollowIntent = { seq: 1, chatId: 100, projectId: 1, fromTask: 42, toTask: 71 };
  const run1 = runTaskFollowIntent(intent1, c1.signal, {
    isValid: () => !c1.signal.aborted && currentSeq === 1,
    hasUnsavedDrafts: () => drafts.hasUnsavedDrafts(),
    hasInFlight: () => drafts.hasInFlight(),
    confirm: async () => "save",
    saveDrafts: () =>
      drafts.saveAll((target, text) => {
        sent.push({ target, text });
        return postGate.promise;
      }),
    waitInFlight: () => drafts.waitInFlight(),
    discardDrafts: () => drafts.discardAll(),
    switchTo: (n) => switched.push(n),
  });

  // POST が開始されるまでマイクロタスクを進める
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(sent, [{ target: "current", text: "保存中ステップ" }]);

  // 応答が届く前にチャット B（タスク 88）へ移動: 1 回目を中断し、2 回目を開始
  currentSeq = 2;
  c1.abort();
  const c2 = new AbortController();
  let confirmed2 = 0;
  const intent2: TaskFollowIntent = { seq: 2, chatId: 200, projectId: 1, fromTask: 42, toTask: 88 };
  const run2 = runTaskFollowIntent(intent2, c2.signal, {
    isValid: () => !c2.signal.aborted && currentSeq === 2,
    hasUnsavedDrafts: () => drafts.hasUnsavedDrafts(),
    hasInFlight: () => drafts.hasInFlight(),
    confirm: async () => {
      confirmed2++;
      return "save";
    },
    saveDrafts: () =>
      drafts.saveAll((target, text) => {
        sent.push({ target, text });
        return Promise.resolve(true);
      }),
    waitInFlight: () => drafts.waitInFlight(),
    discardDrafts: () => drafts.discardAll(),
    switchTo: (n) => switched.push(n),
  });

  // POST が成功して応答が返る
  postGate.resolve(true);
  assert.equal(await run1, "stale");
  assert.equal(await run2, "switched");
  // 二重追加されず、再確認も出ず、古い 71 には切り替わらず新しい 88 だけへ切り替わる
  assert.equal(sent.length, 1);
  assert.equal(confirmed2, 0);
  assert.deepEqual(switched, [88]);
});

test("確認中に元のチャットへ戻ると evaluateTaskFollow が abortConfirm: true を返して確認を閉じ、表示を保つ", () => {
  const s0 = initialTaskFollowState(0);
  const openOther = evaluateTaskFollow(s0, ctxOf({ open: 42 }), sel(1, 100), chatOf(100, 1, taskRef(71)));
  assert.equal(openOther.intent?.toTask, 71);

  // 元のチャット（タスク 42）に戻る → 確認を閉じ、切り替えなし
  const backToOrigin = evaluateTaskFollow(openOther.state, ctxOf({ open: 42 }), sel(2, 50), chatOf(50, 1, taskRef(42)));
  assert.equal(backToOrigin.abortConfirm, true);
  assert.equal(backToOrigin.intent, null);

  // チャット以外の画面へ移る（selection = null）→ 確認を閉じ、切り替えなし
  const leaveChat = evaluateTaskFollow(openOther.state, ctxOf({ open: 42 }), null, undefined);
  assert.equal(leaveChat.abortConfirm, true);
  assert.equal(leaveChat.intent, null);
});

test("実行・レビュー両方の書きかけ保存中に別チャットへ再移動すると 2 件目を裏保存せず stale で止まる", async () => {
  const drafts = createStepDrafts();
  drafts.setDraft("current", "1 件目の実行");
  drafts.setDraft("list:2", "2 件目のステップ");

  const postGate = deferred<boolean>();
  const sent: { target: StepDraftTarget; text: string }[] = [];
  const switched: number[] = [];

  const c1 = new AbortController();
  let currentSeq = 1;
  const isValid1 = () => !c1.signal.aborted && currentSeq === 1;
  const run1 = runTaskFollowIntent({ seq: 1, chatId: 100, projectId: 1, fromTask: 42, toTask: 71 }, c1.signal, {
    isValid: isValid1,
    hasUnsavedDrafts: () => drafts.hasUnsavedDrafts(),
    hasInFlight: () => drafts.hasInFlight(),
    confirm: async () => "save",
    saveDrafts: () => drafts.saveAll((target, text) => (sent.push({ target, text }), postGate.promise), { shouldContinue: isValid1 }),
    waitInFlight: () => drafts.waitInFlight(),
    discardDrafts: () => drafts.discardAll(),
    switchTo: (n) => switched.push(n),
  });

  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(sent, [{ target: "current", text: "1 件目の実行" }]);

  // 1 件目送信中に別チャット B（タスク 88）へ再移動し、チャット B の確認はキャンセルする
  currentSeq = 2;
  c1.abort();
  const c2 = new AbortController();
  const isValid2 = () => !c2.signal.aborted && currentSeq === 2;
  const run2 = runTaskFollowIntent({ seq: 2, chatId: 200, projectId: 1, fromTask: 42, toTask: 88 }, c2.signal, {
    isValid: isValid2,
    hasUnsavedDrafts: () => drafts.hasUnsavedDrafts(),
    hasInFlight: () => drafts.hasInFlight(),
    confirm: async () => null,
    saveDrafts: () => drafts.saveAll(async () => true, { shouldContinue: isValid2 }),
    waitInFlight: () => drafts.waitInFlight(),
    discardDrafts: () => drafts.discardAll(),
    switchTo: (n) => switched.push(n),
  });

  postGate.resolve(true);
  assert.equal(await run1, "stale");
  assert.equal(await run2, "cancelled");
  // 2 件目（list:2）は裏保存されず入力欄に残り、タスク詳細も切り替わらない
  assert.deepEqual(sent, [{ target: "current", text: "1 件目の実行" }]);
  assert.equal(drafts.getDraft("list:2"), "2 件目のステップ");
  assert.deepEqual(switched, []);
});

test("別プロジェクトの選択が先着しても ownProjectSettledSeq を保ち、プロジェクト跨ぎ時に取りこぼさず引き継ぐ", () => {
  const p1Initial = initialTaskFollowState(4);
  // プロジェクト 1 を表示中に、プロジェクト 2 のチャット選択（seq: 5）が mainRoute より先に届いた
  const p1AfterOther = evaluateTaskFollow(p1Initial, ctxOf({ projectId: 1, open: 42 }), sel(5, 200, 2), undefined);
  assert.equal(p1AfterOther.intent, null);
  assert.equal(p1AfterOther.state.settledSeq, 5);
  assert.equal(p1AfterOther.state.ownProjectSettledSeq, 4);

  // プロジェクト 2 へ切り替わったときの引き継ぎ（seq: 4 を引き継ぎ、seq: 5 のチャット 200 を処理する）
  const p2Start = resolveInitialSettledSeq({
    handoff: { fromProjectId: 1, settledSeq: p1AfterOther.state.ownProjectSettledSeq },
    projectId: 2,
    currentSeq: 5,
    enabled: true,
    visible: true,
  });
  assert.equal(p2Start, 4);
  const p2Res = evaluateTaskFollow(initialTaskFollowState(p2Start), ctxOf({ projectId: 2, open: 10 }), sel(5, 200, 2), chatOf(200, 2, taskRef(25)));
  assert.deepEqual(p2Res.intent, { seq: 5, chatId: 200, projectId: 2, fromTask: 10, toTask: 25 });

  // 他画面経由（handoff: null）・非表示パネル（visible: false）・右の欄（enabled: false）は引き継がず currentSeq を使う
  assert.equal(resolveInitialSettledSeq({ handoff: null, projectId: 2, currentSeq: 5, enabled: true, visible: true }), 5);
  assert.equal(resolveInitialSettledSeq({ handoff: { fromProjectId: 1, settledSeq: 4 }, projectId: 2, currentSeq: 5, enabled: true, visible: false }), 5);
  assert.equal(resolveInitialSettledSeq({ handoff: { fromProjectId: 1, settledSeq: 4 }, projectId: 2, currentSeq: 5, enabled: false, visible: true }), 5);
});
