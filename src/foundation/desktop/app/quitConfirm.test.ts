import assert from "node:assert/strict";
import { test } from "vitest";
import { deferred } from "@shared/foundation/testing/async";
import { collectQuitQuestions, createQuitRequest, quitConfirmText, runBeforeClose, runningChatsQuestion, type QuitQuestion } from "./quitConfirm";

test("終了してよいかの文: 件数を見出しに、名前を 5 件まで並べ、残りは数だけ（名前のないチャットの既定の名前はコアが付ける）", () => {
  const one = quitConfirmText([{ title: "調べもの" }]);
  assert.equal(one.message, "作業中のチャットが 1 件あります");
  assert.equal(one.detail, "・調べもの\n\n終了すると作業が止まります。次に起動したときに、続けるかを聞きます。");
  const many = quitConfirmText([{ title: "a" }, { title: "b" }, { title: "c" }, { title: "d" }, { title: "e" }, { title: "f" }, { title: "g" }]);
  assert.equal(many.message, "作業中のチャットが 7 件あります");
  assert.deepEqual(many.detail.split("\n").slice(0, 6), ["・a", "・b", "・c", "・d", "・e", "ほか 2 件"]);
});

/** 聞くもの 1 つ（見出しで見分ける） */
const question = (message: string, beforeClose?: () => Promise<void>): QuitQuestion => ({ message, detail: "", quitLabel: "終了する", ...(beforeClose ? { beforeClose } : {}) });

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

test("終える前の処理: あるものを全部待ち、1 つが失敗してもほかは待つ", async () => {
  const done: string[] = [];
  const results = await runBeforeClose([question("a", async () => void done.push("a")), question("none"), question("b", () => Promise.reject(new Error("x"))), question("c", async () => void done.push("c"))]);
  assert.deepEqual(done, ["a", "c"]);
  assert.deepEqual(results.map((r) => r.status), ["fulfilled", "rejected", "fulfilled"]);
});

test("了承したら聞いたものを片付けに渡し、聞かずに終えるとき（Mac の終了・シグナル）は空で渡す", async () => {
  const closed: string[][] = [];
  const make = () =>
    createQuitRequest({
      begin: () => null,
      questions: async () => [question("チャット"), question("会議の録音")],
      confirm: async () => true,
      close: (_core: string, _attempt, asked) => void closed.push(asked.map((q) => q.message)),
    });
  await make()("core", false);
  await make()("core", true);
  assert.deepEqual(closed, [["チャット", "会議の録音"], []]);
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
  await quit("core", false);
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
  const cancelled = quit("最初", false);
  assert.deepEqual(closed, []);
  answer.resolve(false);
  await cancelled;
  assert.deepEqual(closed, []);
  await quit("了承", false);
  await quit("もう一度", true);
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
  const first = quit("最初", false);
  await asked.promise;
  await quit("再度", false);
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
  await quit("core", false);
  const second = quit("core", false);
  await asked.promise;
  await quit("core", false);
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
