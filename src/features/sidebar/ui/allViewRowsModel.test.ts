import assert from "node:assert/strict";
import { test } from "vitest";
import { isAllViewShown, shownAllViews, withAllViewShown } from "./allViewRowsModel";

const projects = { id: "projects", defaultShown: true };
const notes = { id: "notes", defaultShown: true };
const changes = { id: "changes", defaultShown: false };
const views = [projects, notes, changes];

test("shownAllViews: 覚えがなければ表の既定（既定で出す行だけ）、表の並びのまま", () => {
  assert.deepEqual(shownAllViews(views, {}).map((v) => v.id), ["projects", "notes"]);
  assert.equal(isAllViewShown(changes, {}), false);
});

test("shownAllViews: 覚えは既定より勝つ（既定で出す行も隠せ、既定で隠す行も出せる）。全部隠すこともできる", () => {
  assert.deepEqual(shownAllViews(views, { notes: false, changes: true }).map((v) => v.id), ["projects", "changes"]);
  assert.deepEqual(shownAllViews(views, { projects: false, notes: false }), []);
});

test("shownAllViews: 表にない画面（このウィンドウで使えない・なくなった）の覚えは出さない", () => {
  assert.deepEqual(shownAllViews([projects], { github: true }).map((v) => v.id), ["projects"]);
});

test("withAllViewShown: 既定と違えば覚え、既定に戻したら覚えを消す（ほかの行の覚えは残す）", () => {
  const hidden = withAllViewShown({ changes: true }, notes, false);
  assert.deepEqual(hidden, { changes: true, notes: false });
  assert.deepEqual(withAllViewShown(hidden, notes, true), { changes: true });
  assert.deepEqual(withAllViewShown({}, changes, true), { changes: true });
  assert.deepEqual(withAllViewShown({ changes: true }, changes, false), {});
});
