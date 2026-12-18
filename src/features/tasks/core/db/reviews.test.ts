import assert from "node:assert/strict";
import { test } from "vitest";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { testStore } from "@/app/core/testing/testStore";
import { createReviewStore, oneOpenPerSide } from "./reviews";
import { deriveLegacyReviews, reviewsFromRounds, type LegacyReview } from "./reviewLegacy";
import { createTaskStore } from "./tasks";

/** 実装側・コードの部分・「AI に任せてよい」で ☑ を付けて書く指摘 */
const AI_OK = { side: "impl", part: "code", chip: { needsHuman: false, question: null, options: null, skipReason: null }, selected: true } as const;

function setupDb() {
  const store = testStore();
  const clock = manualClock(Date.parse("2026-12-01T00:00:00.000Z"));
  const project = store.projects.create({ name: "p", repo_path: "/tmp/p", provider: "claude" });
  const tasks = createTaskStore(store.db, clock);
  const reviews = createReviewStore(store.db, clock);
  const task = tasks.insert({ project_id: project.id, number: 1, folder: "0001_テスト", state: "impl_reviewing" });
  return { store, clock, projectId: project.id, tasks, reviews, task };
}

test("レビューの記録: 番号は側ごと。終えていない回は側ごとに 1 つで、中断・閉じる・続ける・完了（その回で報告・再指摘した数を固める）", () => {
  const { store, clock, reviews, task } = setupDb();
  try {
    const wt = { kind: "worktree" as const, worktree_path: "/tmp/wt-1" };
    const r1 = reviews.createReview(task.id, "impl", { workplace: wt, snapshot: "a", at: clock.iso() });
    const spec = reviews.createReview(task.id, "spec", { workplace: null, snapshot: null, at: clock.iso() });
    assert.deepEqual([r1.review_number, spec.review_number], [1, 1]);
    // 同じ側に、終えていない回は 2 つ作れない（索引で守る）
    assert.throws(() => reviews.createReview(task.id, "impl", { workplace: null, snapshot: null, at: clock.iso() }));

    // 1 回目で指摘を 2 件登録し、完了する（作業場所は始めたときのまま）
    const f1 = reviews.addFinding(task.id, { ...AI_OK, reviewId: r1.id, title: "境界値チェック不足", body: "0 件のとき落ちる", evidence: "src/a.ts:12", actor: "ai" });
    reviews.addFinding(task.id, { ...AI_OK, reviewId: r1.id, title: "エラー文言が曖昧", body: "理由を含める", evidence: null, actor: "ai" });
    // 回の外（回が始まる前の人の指摘）は、どの回の件数にも入らない
    reviews.addFinding(task.id, { ...AI_OK, reviewId: null, title: "人のメモ", body: "", evidence: null, actor: "user" });
    clock.advance(60_000);
    const done1 = reviews.completeReview(r1.id, clock.iso());
    assert.deepEqual([done1.status, done1.finding_count, done1.workplace_kind, done1.worktree_path], ["completed", 2, "worktree", "/tmp/wt-1"]);
    assert.equal(reviews.completedCountOf(task.id), 1);
    assert.equal(reviews.latestCompletedReview(task.id, "impl")?.id, r1.id);
    assert.equal(reviews.latestCompletedReview(task.id, "spec"), undefined);

    // 2 回目: 中断すると始まっていない扱い（startedReview は undefined）で、続けると同じ回に戻る（見ていたものの記録は新しくする）
    const r2 = reviews.createReview(task.id, "impl", { workplace: null, snapshot: "b", at: clock.iso() });
    assert.equal(r2.review_number, 2);
    reviews.setStatus(r2.id, "interrupted");
    assert.equal(reviews.startedReview(task.id, "impl"), undefined);
    assert.equal(reviews.openReview(task.id, "impl")?.snapshot, "b");
    const resumed = reviews.resumeReview(r2.id, { workplace: { kind: "main", worktree_path: null }, snapshot: "c" });
    assert.deepEqual([resumed.status, resumed.snapshot, resumed.workplace_kind], ["in_progress", "c", "main"]);
    assert.equal(reviews.startedReview(task.id, "impl")?.id, r2.id);

    // 再指摘は 2 回目の件数に入る
    reviews.updateFindingStatus(task.id, f1.id, { status: "fixed", note: "直した", reviewId: null, actor: "ai" });
    const reopened = reviews.updateFindingStatus(task.id, f1.id, { status: "open", note: "負数が残る", reviewId: r2.id, actor: "ai" });
    assert.deepEqual(
      reopened.entries.map((e) => [e.kind, e.review_side, e.review_number]),
      [
        ["reported", "impl", 1],
        ["fixed", null, null],
        ["reopened", "impl", 2],
      ],
    );

    // 閉じた回は番号を使ったまま（次の回は 3）。閉じたら、また新しい回を始められる
    reviews.setStatus(r2.id, "closed");
    const r3 = reviews.createReview(task.id, "impl", { workplace: null, snapshot: null, at: clock.iso() });
    assert.equal(r3.review_number, 3);
    assert.equal(reviews.completeReview(r3.id, clock.iso()).finding_count, 0);
    assert.deepEqual(
      reviews.listReviews(task.id).map((r) => [r.side, r.review_number, r.status, r.finding_count]),
      [
        ["impl", 1, "completed", 2],
        ["spec", 1, "in_progress", null],
        ["impl", 2, "closed", null],
        ["impl", 3, "completed", 0],
      ],
    );
    assert.deepEqual(reviews.startedSides(task.project_id), new Map([[task.id, ["spec"]]]));
  } finally {
    store.close();
  }
});

test("観点: レビューごとに並び、☐ だけを書き直すと ☑ は残る。進みに数えるのは、レビュー中の側の終えていない回の観点だけ", () => {
  const { store, clock, reviews, task, tasks } = setupDb();
  try {
    const old = reviews.createReview(task.id, "impl", { workplace: null, snapshot: null, at: clock.iso() });
    reviews.viewpoints.addViewpoint(task.id, old.id, { text: "前の回", part: "code" });
    reviews.completeReview(old.id, clock.iso());
    const r = reviews.createReview(task.id, "impl", { workplace: null, snapshot: null, at: clock.iso() });
    const v = reviews.viewpoints;
    const a = v.addViewpoint(task.id, r.id, { text: "a", part: "code" });
    const b = v.addViewpoint(task.id, r.id, { text: "b", part: "spec" });
    v.addViewpoint(task.id, r.id, { text: "先頭", part: "code" }, null);
    v.addViewpoint(task.id, r.id, { text: "a の後ろ", part: "code" }, a.id);
    v.checkViewpoint(b.id, "ai");
    const inReview = () => v.listViewpoints(task.id).filter((x) => x.review_id === r.id);
    assert.deepEqual(inReview().map((x) => x.text), ["先頭", "a", "a の後ろ", "b"]);
    assert.deepEqual(v.countOf(task.id), { total: 4, checked: 1 });

    const written = v.replaceUnchecked(task.id, r.id, [
      { text: "新 1", part: "code" },
      { text: "新 2", part: "spec" },
    ]);
    assert.deepEqual(
      written.map((x) => [x.text, x.part, x.checked_by]),
      [
        ["b", "spec", "ai"],
        ["新 1", "code", null],
        ["新 2", "spec", null],
      ],
    );
    // 前の回の観点はそのまま
    assert.equal(v.listViewpoints(task.id).filter((x) => x.review_id === old.id).length, 1);
    // レビュー中でなくなれば数えない（確認の状態の進みは観点ではない）
    tasks.update(task.id, { state: "impl_review_checking" });
    assert.equal(v.countOf(task.id), undefined);
  } finally {
    store.close();
  }
});

test("oneOpenPerSide: 控えの終えていない記録は側ごとに最後の 1 つだけ残し、ほかは閉じる", () => {
  const list = [
    { side: "impl", status: "in_progress" },
    { side: "spec", status: "interrupted" },
    { side: "impl", status: "interrupted" },
    { side: "impl", status: "completed" },
  ] as const;
  assert.deepEqual(
    oneOpenPerSide(list).map((r) => r.status),
    ["closed", "interrupted", "interrupted", "completed"],
  );
});

test("deriveLegacyReviews: 旧控えの history（いまの状態へ割り当て済み）から実装後レビュー中 → 実装後レビュー確認の完了回数と進行中の回だけを導く", () => {
  const derived = deriveLegacyReviews(
    [
      { from: "impl_review_waiting", to: "impl_reviewing", reason: null, actor: "user", at: "2026-12-01T00:00:00Z" },
      { from: "impl_reviewing", to: "impl_review_checking", reason: null, actor: "ai", at: "2026-12-01T01:00:00Z" },
      { from: "impl_review_checking", to: "spec_writing", reason: null, actor: "user", at: "2026-12-02T00:00:00Z" },
      { from: "impl_review_waiting", to: "impl_reviewing", reason: null, actor: "user", at: "2026-12-03T00:00:00Z" },
    ],
    2,
    "impl_reviewing",
    "2026-12-03T00:00:00Z",
  );
  assert.deepEqual(
    derived.map((r) => [r.review_number, r.impl_round, r.status, r.finding_count, r.completed_at]),
    [
      [1, 1, "completed", null, "2026-12-01T01:00:00Z"],
      [2, 2, "in_progress", null, null],
    ],
  );
});

test("reviewsFromRounds: 古い控えの回ごとの観点を、移行と同じく、その回の最後の実装後レビューへ（部分はコード）。記録のない回は記録を足す", () => {
  const at = "2026-11-01T00:00:00.000Z";
  const base = { workplace_kind: null, worktree_path: null, finding_count: 1, completed_at: "2026-12-01T00:00:00Z" } as const;
  const legacy: LegacyReview[] = [
    { ...base, review_number: 1, impl_round: 1, status: "completed", started_at: "2026-12-01T00:00:00Z" },
    { ...base, review_number: 2, impl_round: 1, status: "completed", started_at: "2026-12-01T00:00:00Z" },
    // 実装後レビュー中を出たあとに残った進行中の記録は、中断中として読む
    { ...base, review_number: 3, impl_round: 3, status: "in_progress", started_at: "2026-12-03T00:00:00Z", finding_count: null, completed_at: null },
  ];
  const points = [
    { text: "1 回目の観点", round: 1, checked_at: "2026-12-01T00:30:00Z", checked_by: "ai" as const },
    { text: "記録のない回", round: 2, checked_at: "2026-12-02T00:10:00Z", checked_by: "user" as const },
    { text: "記録のない回 2", round: 2, checked_at: null, checked_by: null },
  ];
  const read = reviewsFromRounds(legacy, points, { round: 3, state: "implementing", at, stateChangedAt: "2026-12-04T00:00:00Z" });
  assert.deepEqual(
    read.map((r) => [r.side, r.review_number, r.status, r.finding_count, r.started_at, r.completed_at, r.viewpoints.map((v) => [v.text, v.part])]),
    [
      ["impl", 1, "completed", 1, "2026-12-01T00:00:00Z", "2026-12-01T00:00:00Z", []],
      ["impl", 2, "completed", 1, "2026-12-01T00:00:00Z", "2026-12-01T00:00:00Z", [["1 回目の観点", "code"]]],
      ["impl", 3, "interrupted", null, "2026-12-03T00:00:00Z", null, []],
      // 記録のない回は完了で指摘 0 件。時刻は観点のチェック（なければ at）
      [
        "impl",
        4,
        "completed",
        0,
        "2026-12-02T00:10:00Z",
        "2026-12-02T00:10:00Z",
        [
          ["記録のない回", "code"],
          ["記録のない回 2", "code"],
        ],
      ],
    ],
  );
  // いまの回で実装後レビュー中なら、記録のない回は進行中で、状態を移した時刻から
  const reviewing = reviewsFromRounds([], [{ text: "いま", round: 2, checked_at: null, checked_by: null }], { round: 2, state: "impl_reviewing", at, stateChangedAt: "2026-12-04T00:00:00Z" });
  assert.deepEqual(
    reviewing.map((r) => [r.review_number, r.status, r.started_at, r.finding_count]),
    [[1, "in_progress", "2026-12-04T00:00:00Z", null]],
  );
});
