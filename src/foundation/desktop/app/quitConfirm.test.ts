import assert from "node:assert/strict";
import { test } from "vitest";
import { deferred } from "@shared/foundation/testing/async";
import { closingChecksOf, collectQuitQuestions, createQuitRequest, mergeQuitQuestions, quitConfirmText, quitReasonOf, runClosing, runningChatsQuestion, type QuitQuestion, type QuitReason } from "./quitConfirm";

test("終了してよいかの文: 件数を見出しに、名前を 5 件まで並べ、残りは数だけ（名前のないチャットの既定の名前はコアが付ける）", () => {
  const one = quitConfirmText([{ title: "調べもの" }]);
  assert.equal(one.message, "作業中のチャットが 1 件あります");
  assert.equal(one.detail, "・調べもの\n\n終了すると作業が止まります。次に起動したときに、続けるかを聞きます。");
  const many = quitConfirmText([{ title: "a" }, { title: "b" }, { title: "c" }, { title: "d" }, { title: "e" }, { title: "f" }, { title: "g" }]);
  assert.equal(many.message, "作業中のチャットが 7 件あります");
  assert.deepEqual(many.detail.split("\n").slice(0, 6), ["・a", "・b", "・c", "・d", "・e", "ほか 2 件"]);
});

/** 聞くもの 1 つ（見出しで見分ける） */
const question = (message: string, quitLabel = "終了する"): QuitQuestion => ({ message, detail: `${message}の本文`, quitLabel });

test("終わり方: 印がなければ ⌘Q など、重なったら Mac の終了 → 更新 → シグナルの順", () => {
  const none = { system: false, update: false, signal: false };
  assert.equal(quitReasonOf(none), "user");
  assert.equal(quitReasonOf({ ...none, signal: true }), "signal");
  assert.equal(quitReasonOf({ ...none, update: true, signal: true }), "update");
  assert.equal(quitReasonOf({ system: true, update: true, signal: true }), "system");
});

test("聞くものを 1 つのダイアログにまとめる: なければ聞かず、1 つはそのまま、重なれば文をつなぎ、ボタンは後ろのもの", () => {
  assert.equal(mergeQuitQuestions([]), null);
  const chats = question("作業中のチャットが 1 件あります");
  assert.equal(mergeQuitQuestions([chats]), chats);
  assert.deepEqual(mergeQuitQuestions([chats, question("書き出し中です（1:05）", "書き出しを止めて終了")]), {
    message: "作業中のチャットが 1 件あります\n書き出し中です（1:05）",
    detail: "作業中のチャットが 1 件ありますの本文\n\n書き出し中です（1:05）の本文",
    quitLabel: "書き出しを止めて終了",
  });
});

test("作業中のチャットのダイアログ: なければ聞かず、あれば件数の文と［終了する］", () => {
  assert.equal(runningChatsQuestion([]), null);
  assert.deepEqual(runningChatsQuestion([{ title: "調べもの" }]), { ...quitConfirmText([{ title: "調べもの" }]), quitLabel: "終了する" });
});

test("終える前に聞くもの: 登録がなければ何も聞かない。登録の順に集め、聞かないもの・投げたものは除く", async () => {
  assert.deepEqual(await collectQuitQuestions("core", []), []);
  const asked = await collectQuitQuestions("core", [
    { name: "a", ask: async (core) => question(`${core}:a`) },
    { name: "none", ask: async () => null },
    { name: "broken", ask: () => Promise.reject(new Error("詰まった")) },
    { name: "b", ask: async () => question("b") },
  ]);
  assert.deepEqual(asked.map((q) => q.message), ["core:a", "b"]);
});

test("終える前の処理: 持つものだけを選び、終わり方を渡して全部待ち、1 つが失敗してもほかは待つ", async () => {
  const done: string[] = [];
  const ask = async () => null;
  const checks = closingChecksOf<null>([
    { name: "a", ask, closing: async (reason) => void done.push(`a:${reason}`) },
    { name: "none", ask },
    { name: "b", ask, closing: () => Promise.reject(new Error("x")) },
    { name: "c", ask, closing: async (reason) => void done.push(`c:${reason}`) },
  ]);
  assert.deepEqual(checks.map((c) => c.name), ["a", "b", "c"]);
  const results = await runClosing(checks, "signal");
  assert.deepEqual(done, ["a:signal", "c:signal"]);
  assert.deepEqual(results.map((r) => r.status), ["fulfilled", "rejected", "fulfilled"]);
});

test("⌘Q などは聞くものを 1 つのダイアログで聞いてから片付け、Mac の終了・更新・シグナルは聞かずに終わり方を渡す", async () => {
  const shown: string[] = [];
  const closed: QuitReason[] = [];
  const make = () =>
    createQuitRequest({
      begin: () => null,
      questions: async () => [question("チャット"), question("書き出し")],
      confirm: async (q) => (shown.push(q.message), true),
      close: (_core: string, _attempt, reason) => void closed.push(reason),
    });
  for (const reason of ["user", "system", "update", "signal"] as const) await make()("core", reason);
  assert.deepEqual(shown, ["チャット\n書き出し"]);
  assert.deepEqual(closed, ["user", "system", "update", "signal"]);
});

test("聞くものがなければ確かめずに終える", async () => {
  let confirmations = 0;
  const closed: string[] = [];
  const quit = createQuitRequest({
    begin: () => null,
    questions: async () => [],
    confirm: async () => (++confirmations, false),
    close: (core: string) => void closed.push(core),
  });
  await quit("core", "user");
  assert.equal(confirmations, 0);
  assert.deepEqual(closed, ["core"]);
});

test("終了をやめたときは片付けず、次に了承したときだけ片付ける", async () => {
  const answer = deferred<boolean>();
  const closed: string[] = [];
  let confirmations = 0;
  const quit = createQuitRequest({
    begin: () => null,
    questions: async (core: string) => [question(core)],
    confirm: async () => ++confirmations === 1 ? answer.promise : true,
    close: (core) => void closed.push(core),
  });
  const cancelled = quit("最初", "user");
  assert.deepEqual(closed, []);
  answer.resolve(false);
  await cancelled;
  assert.deepEqual(closed, []);
  await quit("了承", "user");
  await quit("もう一度", "signal");
  assert.deepEqual(closed, ["了承"]);
});

test("確認中の再度の終了では先に片付け、遅れて確認が戻っても二度は片付けない", async () => {
  const answer = deferred<boolean>();
  const asked = deferred<void>();
  const closed: string[] = [];
  const quit = createQuitRequest({
    begin: () => null,
    questions: async (core: string) => [question(core)],
    confirm: () => {
      asked.resolve();
      return answer.promise;
    },
    close: (core) => void closed.push(core),
  });
  const first = quit("最初", "user");
  await asked.promise;
  await quit("再度", "user");
  answer.resolve(true);
  await first;
  assert.deepEqual(closed, ["再度"]);
});

test("終了の頼みごとに持ち物を作り、確認中の再度の終了は確認中の持ち物のまま片付ける", async () => {
  const answer = deferred<boolean>();
  const asked = deferred<void>();
  let made = 0;
  const seen: { stage: string; attempt: number }[] = [];
  const quit = createQuitRequest({
    begin: () => ++made,
    questions: async (_core: string, attempt) => (seen.push({ stage: "running", attempt }), [question("a")]),
    confirm: (_questions, attempt) => {
      seen.push({ stage: "confirm", attempt });
      if (attempt === 1) return Promise.resolve(false);
      asked.resolve();
      return answer.promise;
    },
    close: (_core, attempt) => void seen.push({ stage: "close", attempt }),
  });
  // 1 回目はやめる → 2 回目は新しい持ち物で聞き、確認中の再度の終了は 2 回目の持ち物で片付ける
  await quit("core", "user");
  const second = quit("core", "user");
  await asked.promise;
  await quit("core", "user");
  answer.resolve(true);
  await second;
  assert.equal(made, 2);
  assert.deepEqual(seen, [
    { stage: "running", attempt: 1 },
    { stage: "confirm", attempt: 1 },
    { stage: "running", attempt: 2 },
    { stage: "confirm", attempt: 2 },
    { stage: "close", attempt: 2 },
  ]);
});
