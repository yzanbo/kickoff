import assert from "node:assert/strict";
import { test } from "vitest";
import type { StepKind } from "@shared/tasks/steps";
import { createStepDrafts } from "./stepDrafts";

/** 外から解決・失敗させられる Promise */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("実行・レビューの書きかけ検知と破棄: 空白だけは未送信とみなさない", () => {
  const drafts = createStepDrafts();
  assert.equal(drafts.hasUnsavedDrafts(), false);

  drafts.setDraft("run", "   ");
  assert.equal(drafts.hasUnsavedDrafts(), false);

  drafts.setDraft("review", "観点を確認する");
  assert.equal(drafts.hasUnsavedDrafts(), true);

  drafts.discardAll();
  assert.equal(drafts.getDraft("run"), "");
  assert.equal(drafts.getDraft("review"), "");
  assert.equal(drafts.hasUnsavedDrafts(), false);
});

test("saveAll: 実行・レビューを順に保存し、成功した欄はクリアして失敗した欄だけ残す（再実行で二重追加しない）", async () => {
  const drafts = createStepDrafts();
  drafts.setDraft("run", "実装する");
  drafts.setDraft("review", "境界条件を見る");

  const sent: { kind: StepKind; text: string }[] = [];
  const firstOk = await drafts.saveAll(async (kind, text) => {
    sent.push({ kind, text });
    return kind === "run";
  });

  assert.equal(firstOk, false);
  assert.deepEqual(sent, [
    { kind: "run", text: "実装する" },
    { kind: "review", text: "境界条件を見る" },
  ]);
  // 成功した実行の欄はクリアされ、失敗したレビューの欄だけ残る
  assert.equal(drafts.getDraft("run"), "");
  assert.equal(drafts.getDraft("review"), "境界条件を見る");
  assert.equal(drafts.hasUnsavedDrafts(), true);

  // もう一度 saveAll しても、成功済みの run は再送されない
  const secondOk = await drafts.saveAll(async (kind, text) => {
    sent.push({ kind, text });
    return true;
  });
  assert.equal(secondOk, true);
  assert.deepEqual(sent, [
    { kind: "run", text: "実装する" },
    { kind: "review", text: "境界条件を見る" },
    { kind: "review", text: "境界条件を見る" },
  ]);
  assert.equal(drafts.getDraft("review"), "");
  assert.equal(drafts.hasUnsavedDrafts(), false);
});

test("submit: 送信中の二重追加を防ぎ、失敗時は入力欄へ文を戻す", async () => {
  const drafts = createStepDrafts();
  drafts.setDraft("run", "テストを書く");

  const d = deferred<boolean>();
  let calls = 0;
  const p1 = drafts.submit("run", () => {
    calls++;
    return d.promise;
  });
  // 送信中は欄が空になり、isSaving が true、同じ欄へ再送しない
  assert.equal(drafts.getDraft("run"), "");
  assert.equal(drafts.isSaving("run"), true);
  assert.equal(drafts.hasInFlight(), true);

  const p2 = drafts.submit("run", () => {
    calls++;
    return Promise.resolve(true);
  });
  assert.equal(calls, 1);

  // 失敗すると元の文が欄に戻る
  d.resolve(false);
  assert.equal(await p1, false);
  assert.equal(await p2, false);
  assert.equal(drafts.isSaving("run"), false);
  assert.equal(drafts.getDraft("run"), "テストを書く");
});

test("送信中の書きかけは未送信と二重扱いせず、saveAll・waitInFlight は既存の送信を待つ", async () => {
  const drafts = createStepDrafts();
  drafts.setDraft("run", "ステップ 1");

  const d = deferred<boolean>();
  const sent: { kind: StepKind; text: string }[] = [];
  const saving = drafts.saveAll((kind, text) => {
    sent.push({ kind, text });
    return d.promise;
  });

  // 送信中は文字が残っているが、すでに送信中なので未送信の書きかけとしては数えない
  assert.equal(drafts.getDraft("run"), "ステップ 1");
  assert.equal(drafts.hasInFlight(), true);
  assert.equal(drafts.hasUnsavedDrafts(), false);

  // 送信中に clearIdleDraft を呼んでも送信中の文を消さない
  drafts.clearIdleDraft("run");
  assert.equal(drafts.getDraft("run"), "ステップ 1");

  // 送信中に重ねて saveAll・waitInFlight を呼んでも同じ送信を待ち、二重追加しない
  const second = drafts.saveAll((kind, text) => {
    sent.push({ kind, text });
    return Promise.resolve(true);
  });
  const waited = drafts.waitInFlight();
  assert.equal(sent.length, 1);

  d.resolve(true);
  assert.deepEqual(await Promise.all([saving, second, waited]), [true, true, true]);
  assert.equal(drafts.getDraft("run"), "");
  assert.equal(drafts.hasInFlight(), false);
});

test("saveAll: 実行・レビュー両方の書きかけがあり 1 件目送信中に shouldContinue が false になったら 2 件目を送信せず中断する", async () => {
  const drafts = createStepDrafts();
  drafts.setDraft("run", "1 件目の実行ステップ");
  drafts.setDraft("review", "2 件目のレビュー観点");

  const firstGate = deferred<boolean>();
  const sent: { kind: StepKind; text: string }[] = [];
  let keepSaving = true;

  const promise = drafts.saveAll(
    (kind, text) => {
      sent.push({ kind, text });
      return kind === "run" ? firstGate.promise : Promise.resolve(true);
    },
    { shouldContinue: () => keepSaving },
  );

  // 1 件目だけ送信開始された状態で中断フラグを落とす
  assert.deepEqual(sent, [{ kind: "run", text: "1 件目の実行ステップ" }]);
  keepSaving = false;
  firstGate.resolve(true);

  assert.equal(await promise, false);
  // 1 件目は保存成功でクリアされるが、2 件目は送信されず入力のまま残る
  assert.deepEqual(sent, [{ kind: "run", text: "1 件目の実行ステップ" }]);
  assert.equal(drafts.getDraft("run"), "");
  assert.equal(drafts.getDraft("review"), "2 件目のレビュー観点");
  assert.equal(drafts.hasUnsavedDrafts(), true);
});
