import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v27: 指摘に側（レビューの側・手動登録は実装側）と部分（実装側はコード）を持たせ、チップは AI に任せてよい。修正の状態のタスクは修正の記録を作ってから、☑ を未対応だけに残す", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v26 = openDb(file, MIGRATIONS.slice(0, 26));
  const project = Number(v26.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  const insertTask = v26.prepare("INSERT INTO tasks (project_id, number, folder, state) VALUES (?, ?, ?, ?) RETURNING id");
  const insertReview = v26.prepare("INSERT INTO task_reviews (task_id, side, review_number, status, completed_at) VALUES (?, ?, 1, 'completed', '2026-11-01T00:00:00.000Z') RETURNING id");
  const insertFinding = v26.prepare(
    "INSERT INTO task_review_findings (task_id, first_review_id, title, status, selected_for_fix, created_by, updated_by) VALUES (?, ?, ?, ?, ?, 'ai', 'ai') RETURNING id",
  );
  const finding = (taskId: number, reviewId: number | null, title: string, status: string, selected: boolean) =>
    Number(insertFinding.get(taskId, reviewId, title, status, selected ? 1 : 0)!.id);

  // 仕様レビュー修正中: 仕様側の記録の対象は仕様側の ☑ だけ（手動登録は実装側なので入らない）
  const spec = Number(insertTask.get(project, 1, "0001_仕様", "spec_review_fixing")!.id);
  const specReview = Number(insertReview.get(spec, "spec")!.id);
  const s1 = finding(spec, specReview, "仕様 未対応", "open", true);
  const s2 = finding(spec, specReview, "仕様 修正済み", "fixed", true);
  const s3 = finding(spec, null, "手動 未対応", "open", true);
  // 実装後レビュー修正中: 両方の側の ☑ が対象（直し終えた ☑ も分子に数えるため対象に入れる）
  const impl = Number(insertTask.get(project, 2, "0002_実装", "impl_review_fixing")!.id);
  const implReview = Number(insertReview.get(impl, "impl")!.id);
  const specOfImpl = Number(insertReview.get(impl, "spec")!.id);
  const i1 = finding(impl, implReview, "実装 未対応", "open", true);
  const i2 = finding(impl, implReview, "実装 修正済み", "fixed", true);
  const i3 = finding(impl, null, "手動 見送り", "wont_fix", false);
  const i4 = finding(impl, specOfImpl, "仕様の残り", "open", true);
  const i5 = finding(impl, implReview, "実装 ☑ なし", "open", false);
  // 修正の状態でないタスク: 記録は作らず、修正済みの ☑ は外す
  const checking = Number(insertTask.get(project, 3, "0003_確認", "impl_review_checking")!.id);
  const c1 = finding(checking, null, "確認 修正済み", "fixed", true);
  v26.close();

  const db = openDb(file, MIGRATIONS.slice(0, 27));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 27);
    const rows = db
      .prepare("SELECT id, side, part, selected_for_fix, needs_human, question, options, skip_reason, answer_kind FROM task_review_findings ORDER BY id")
      .all()
      .map((f) => [f.id, f.side, f.part, f.selected_for_fix, f.needs_human, f.question, f.options, f.skip_reason, f.answer_kind]);
    assert.deepEqual(rows, [
      [s1, "spec", null, 1, 0, null, null, null, null],
      [s2, "spec", null, 0, 0, null, null, null, null],
      [s3, "impl", "code", 1, 0, null, null, null, null],
      [i1, "impl", "code", 1, 0, null, null, null, null],
      [i2, "impl", "code", 0, 0, null, null, null, null],
      [i3, "impl", "code", 0, 0, null, null, null, null],
      [i4, "spec", null, 1, 0, null, null, null, null],
      [i5, "impl", "code", 0, 0, null, null, null, null],
      [c1, "impl", "code", 0, 0, null, null, null, null],
    ]);

    const records = db
      .prepare("SELECT r.task_id, r.side, group_concat(rf.finding_id) AS targets FROM task_fix_records r LEFT JOIN task_fix_record_findings rf ON rf.record_id = r.id GROUP BY r.id ORDER BY r.id")
      .all()
      .map((r) => [r.task_id, r.side, String(r.targets).split(",").map(Number).sort((a, b) => a - b)]);
    assert.deepEqual(records, [
      [spec, "spec", [s1, s2]],
      [impl, "impl", [i1, i2, i4]],
    ]);

    // ☑ は未対応にだけ付く・部分は実装側だけ・選択肢は JSON の配列・答えの列は種類と組で入る
    const set = (sql: string, id: number) => db.prepare(`UPDATE task_review_findings SET ${sql} WHERE id = ?`).run(id);
    assert.throws(() => set("selected_for_fix = 1", s2), /CHECK/);
    assert.throws(() => set("part = 'code'", s1), /CHECK/);
    assert.throws(() => set("options = '{\"text\":\"a\"}'", i1), /CHECK/);
    assert.throws(() => set("answer_kind = 'option', answer_via = 'screen', answered_at = 'x'", i1), /CHECK/);
    assert.throws(() => set("answer_kind = 'other', answer_option = 0, answer_via = 'screen', answered_at = 'x'", i1), /CHECK/);
    set("options = '[{\"text\":\"a\",\"recommended\":true}]', needs_human = 1, question = '問い'", i1);
    set("answer_kind = 'option', answer_option = 0, answer_via = 'chat', answered_at = 'x'", i1);
    set("answer_kind = 'skip', answer_option = NULL, answer_via = 'screen', answered_at = 'x'", i5);
    // 指摘を消すと記録の対象からも消える
    db.prepare("DELETE FROM task_review_findings WHERE id = ?").run(i2);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM task_fix_record_findings WHERE finding_id = ?").get(i2)?.n, 0);
  } finally {
    db.close();
  }
});
