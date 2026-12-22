import { test } from "vitest";
import assert from "node:assert/strict";
import { deferred, settle } from "@shared/foundation/testing/async";
import { createCompactMeasure, type ClaudeCompactMeasure } from "./compactMeasure";

/** 答えを順に決められる偽の query（答えは answers の順に、呼ばれた順の読みへ渡す） */
function setup() {
  const answers: ReturnType<typeof deferred<unknown>>[] = [];
  const asked: unknown[] = [];
  const told: ClaudeCompactMeasure[] = [];
  const measure = createCompactMeasure(
    {
      getContextUsage: (opts) => {
        asked.push(opts);
        const answer = deferred<unknown>();
        answers.push(answer);
        return answer.promise as never;
      },
    },
    (m) => told.push(m),
  );
  return { measure, answers, asked, told };
}

const usage = (patch: Record<string, unknown> = {}) => ({ rawMaxTokens: 400_000, autoCompactThreshold: 367_000, isAutoCompactEnabled: true, model: "claude-test", ...patch });

test("枠・始まる位置・有効か・モデルを、数えるための通信をしない読み方（summary）で読んで知らせる", async () => {
  const { measure, answers, asked, told } = setup();
  measure.refresh();
  assert.deepEqual(asked, [{ detail: "summary" }]);
  answers[0]!.resolve(usage());
  await settle();
  measure.refresh();
  answers[1]!.resolve(usage({ autoCompactThreshold: undefined, isAutoCompactEnabled: false, model: "" }));
  await settle();
  assert.deepEqual(told, [
    { window: 400_000, threshold: 367_000, enabled: true, model: "claude-test" },
    { window: 400_000, threshold: null, enabled: false, model: null },
  ]);
});

test("読みが重なったら最後に始めた読みだけを使い、終わったあとの答えは捨てる", async () => {
  const { measure, answers, told } = setup();
  measure.refresh();
  measure.refresh();
  answers[1]!.resolve(usage());
  await settle();
  answers[0]!.resolve(usage({ rawMaxTokens: 967_000 }));
  await settle();
  assert.deepEqual(told.map((m) => m.window), [400_000]);
  measure.refresh();
  measure.stop();
  answers[2]!.resolve(usage());
  await settle();
  assert.equal(told.length, 1);
});

test("読めない・形が違うときは知らせない", async () => {
  const { measure, answers, told } = setup();
  for (const wrong of [usage({ rawMaxTokens: 0 }), usage({ rawMaxTokens: "400k" }), usage({ isAutoCompactEnabled: undefined })]) {
    measure.refresh();
    answers.at(-1)!.resolve(wrong);
    await settle();
  }
  measure.refresh();
  answers.at(-1)!.reject(new Error("closed"));
  await settle();
  assert.deepEqual(told, []);
  // 関数を持たない Claude Code でも、呼んだ所へ投げない
  const none = createCompactMeasure({} as never, () => assert.fail("知らせない"));
  none.refresh();
  await settle();
});
