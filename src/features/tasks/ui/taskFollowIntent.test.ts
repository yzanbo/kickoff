import assert from "node:assert/strict";
import { test } from "vitest";
import { createStepDrafts, type StepDraftTarget } from "./detail/stepDrafts";
import { runTaskFollowIntent, type FollowConfirmChoice, type TaskFollowIntent } from "./taskFollowModel";

// チャットを切り替えたときの、書きかけのステップの確かめと保存の流れ（runTaskFollowIntent）。どれに切り替えるかの判断は taskFollowModel.test.ts

/** 外から解決できる Promise */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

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
