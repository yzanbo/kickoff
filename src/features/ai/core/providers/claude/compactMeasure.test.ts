import { test } from "vitest";
import assert from "node:assert/strict";
import { deferred, settle } from "@shared/foundation/testing/async";
import { createCompactMeasure, type ClaudeCompactMeasure } from "./compactMeasure";

/** 答えを順に決められる偽の query（答えは answers の順に、呼ばれた順の読みへ渡す） */
function setup(picked = false) {
  const answers: ReturnType<typeof deferred<unknown>>[] = [];
  const asked: unknown[] = [];
  const told: ClaudeCompactMeasure[] = [];
  const settled: boolean[] = [];
  const measure = createCompactMeasure(
    {
      getContextUsage: (opts) => {
        asked.push(opts);
        const answer = deferred<unknown>();
        answers.push(answer);
        return answer.promise as never;
      },
    },
    picked,
    (m, ok) => {
      told.push(m);
      settled.push(ok);
    },
  );
  return { measure, answers, asked, told, settled };
}

const usage = (patch: Record<string, unknown> = {}) => ({ rawMaxTokens: 400_000, autoCompactThreshold: 367_000, isAutoCompactEnabled: true, model: "claude-test", ...patch });

test("枠・始まる位置・有効か・モデルを、数えるための通信をしない読み方（summary）で読んで知らせる", async () => {
  const { measure, answers, asked, told } = setup();
  measure.refresh("init");
  assert.deepEqual(asked, [{ detail: "summary" }]);
  answers[0]!.resolve(usage());
  await settle();
  measure.refresh("init");
  answers[1]!.resolve(usage({ autoCompactThreshold: undefined, isAutoCompactEnabled: false, model: "" }));
  await settle();
  assert.deepEqual(told, [
    { window: 400_000, threshold: 367_000, enabled: true, model: "claude-test" },
    { window: 400_000, threshold: null, enabled: false, model: null },
  ]);
});

test("読みが重なったら最後に始めた読みだけを使い、終わったあとの答えは捨てる", async () => {
  const { measure, answers, told } = setup();
  measure.refresh("init");
  measure.refresh("init");
  answers[1]!.resolve(usage());
  await settle();
  answers[0]!.resolve(usage({ rawMaxTokens: 967_000 }));
  await settle();
  assert.deepEqual(told.map((m) => m.window), [400_000]);
  measure.refresh("init");
  measure.stop();
  answers[2]!.resolve(usage());
  await settle();
  assert.equal(told.length, 1);
});

test("読めない・形が違うときは知らせない", async () => {
  const { measure, answers, told } = setup();
  for (const wrong of [usage({ rawMaxTokens: 0 }), usage({ rawMaxTokens: "400k" }), usage({ isAutoCompactEnabled: undefined })]) {
    measure.refresh("init");
    answers.at(-1)!.resolve(wrong);
    await settle();
  }
  measure.refresh("init");
  answers.at(-1)!.reject(new Error("closed"));
  await settle();
  assert.deepEqual(told, []);
  // 関数を持たない Claude Code でも、呼んだ所へ投げない
  const none = createCompactMeasure({} as never, false, () => assert.fail("知らせない"));
  none.refresh("init");
  await settle();
});

test("次のやり取りの枠として見せてよいか: 上限を選んだ作業はいつでも、既定なら返答か自動の圧縮のあとか、次の枠が分かるときだけ", async () => {
  const undecided = usage({ rawMaxTokens: 1_000_000, autoCompactThreshold: 967_000 });
  const ahead = { ...undecided, autoWindowAhead: 400_000 };
  const settledAt = async (moment: Parameters<ReturnType<typeof createCompactMeasure>["refresh"]>[0], answer: object, picked = false) => {
    const { measure, answers, told, settled } = setup(picked);
    measure.refresh(moment);
    answers[0]!.resolve(answer);
    await settle();
    return [told[0]!.window, told[0]!.threshold, settled[0]];
  };
  assert.deepEqual(await settledAt("init", undecided), [1_000_000, 967_000, false]);
  assert.deepEqual(await settledAt("manual_compact", undecided), [1_000_000, 967_000, false]);
  assert.deepEqual(await settledAt("reply", undecided), [1_000_000, 967_000, true]);
  assert.deepEqual(await settledAt("auto_compact", usage()), [400_000, 367_000, true]);
  // 次の枠が分かれば、始まる位置もその枠のものにする
  assert.deepEqual(await settledAt("reply", ahead), [400_000, 367_000, true]);
  assert.deepEqual(await settledAt("manual_compact", ahead), [400_000, 367_000, true]);
  assert.deepEqual(await settledAt("init", usage({ rawMaxTokens: 300_000, autoCompactThreshold: 267_000 }), true), [300_000, 267_000, true]);
});

test("返答のあとは、初めの 2 つの返答の間だけ読む（1 つの返答が何件かに分かれて届いたら、届くたびに読み直す）", () => {
  const { measure, asked } = setup();
  for (const id of ["m1", "m1", "m2", "m3", "m3"]) measure.noteReply(id);
  assert.equal(asked.length, 3);
});
