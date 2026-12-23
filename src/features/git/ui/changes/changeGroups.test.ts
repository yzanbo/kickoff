import assert from "node:assert/strict";
import { test } from "vitest";
import type { GitStatus } from "@shared/git/types";
import { changedFiles, changeOf, changeSelection, editedChange, selectedChange, type ChangeGroups } from "./changeGroups";

const groups: ChangeGroups = {
  staged: [{ path: "a.ts", kind: "M" }, { path: "b.ts", kind: "R", old_path: "old.ts" }],
  unstaged: [{ path: "a.ts", kind: "M" }, { path: "c.ts", kind: "U" }],
};

test("selectedChange: 変更の一覧から選んだときだけ差分。「編集」・エクスプローラー・検索の行からは中身を出す", () => {
  assert.deepEqual(selectedChange({ path: "a.ts", staged: true }, groups), { file: groups.staged[0], staged: true });
  assert.deepEqual(selectedChange({ path: "a.ts", staged: false }, groups), { file: groups.unstaged[0], staged: false });
  assert.equal(selectedChange({ path: "a.ts", staged: true, edit: true }, groups), undefined);
  assert.equal(selectedChange({ path: "a.ts" }, groups), undefined);
  assert.equal(selectedChange({ path: "a.ts", line: 3 }, groups), undefined);
});

test("editedChange: 来た方の差分。なくなっていればもう一方、どちらにもなければ undefined", () => {
  assert.deepEqual(editedChange({ path: "a.ts", staged: true, edit: true }, groups), { file: groups.staged[0], staged: true });
  assert.deepEqual(editedChange({ path: "a.ts", staged: false, edit: true }, groups), { file: groups.unstaged[0], staged: false });
  assert.deepEqual(editedChange({ path: "c.ts", staged: true, edit: true }, groups), { file: groups.unstaged[1], staged: false });
  assert.deepEqual(editedChange({ path: "b.ts", edit: true }, groups)?.file.old_path, "old.ts");
  assert.equal(editedChange({ path: "z.ts", edit: true }, groups), undefined);
  assert.equal(editedChange({ path: "a.ts" }, groups), undefined);
});

test("changeSelection: 一覧で選んだら書ける差分で開く。消したファイルと、まだステージしていない変更もあるステージ済みの差分は読むだけ", () => {
  const g: ChangeGroups = {
    staged: [{ path: "a.ts", kind: "M" }, { path: "s.ts", kind: "A" }, { path: "gone.ts", kind: "D" }],
    unstaged: [{ path: "a.ts", kind: "M" }, { path: "c.ts", kind: "U" }, { path: "d.ts", kind: "D" }],
  };
  assert.deepEqual(changeSelection({ path: "a.ts", staged: false }, g), { path: "a.ts", staged: false, edit: true });
  assert.deepEqual(changeSelection({ path: "c.ts", staged: false }, g), { path: "c.ts", staged: false, edit: true });
  assert.deepEqual(changeSelection({ path: "s.ts", staged: true }, g), { path: "s.ts", staged: true, edit: true });
  assert.deepEqual(changeSelection({ path: "a.ts", staged: true }, g), { path: "a.ts", staged: true });
  assert.deepEqual(changeSelection({ path: "d.ts", staged: false }, g), { path: "d.ts", staged: false });
  assert.deepEqual(changeSelection({ path: "gone.ts", staged: true }, g), { path: "gone.ts", staged: true });
  assert.deepEqual(changeSelection({ path: "z.ts", staged: false }, g), { path: "z.ts", staged: false });
});

const status = (parts: Partial<Extract<GitStatus, { repo: true }>>): GitStatus => ({
  repo: true,
  branch: "main",
  upstream: null,
  publish_remote: null,
  head_remote: null,
  ahead: 0,
  behind: 0,
  staged: [],
  unstaged: [],
  conflicts: [],
  operation: null,
  ...parts,
});

test("changeOf: ステージされていない変更を先に、なければステージされている変更", () => {
  const s = status({ staged: [{ path: "a.ts", kind: "M" }, { path: "b.ts", kind: "A" }], unstaged: [{ path: "a.ts", kind: "M" }] });
  assert.deepEqual(changeOf(s, "a.ts"), { file: { path: "a.ts", kind: "M" }, staged: false });
  assert.deepEqual(changeOf(s, "b.ts"), { file: { path: "b.ts", kind: "A" }, staged: true });
});

test("changeOf: 競合しているファイルはステージされていない差分として出す", () => {
  assert.deepEqual(changeOf(status({ conflicts: [{ path: "c.ts", kind: "U" }] }), "c.ts"), { file: { path: "c.ts", kind: "U" }, staged: false });
});

test("changeOf: 変更がない・Git でない・まだ読んでいないときは undefined", () => {
  assert.equal(changeOf(status({}), "a.ts"), undefined);
  assert.equal(changeOf({ repo: false }, "a.ts"), undefined);
  assert.equal(changeOf(undefined, "a.ts"), undefined);
});

test("changedFiles: 同じファイルは 1 つにまとめ、パスの順に並べる", () => {
  const s = status({ staged: [{ path: "b.ts", kind: "A" }, { path: "a.ts", kind: "M" }], unstaged: [{ path: "a.ts", kind: "M" }, { path: "c.ts", kind: "U" }] });
  assert.deepEqual(
    changedFiles(s).map((c) => [c.file.path, c.staged]),
    [
      ["a.ts", false],
      ["b.ts", true],
      ["c.ts", false],
    ],
  );
  assert.deepEqual(changedFiles({ repo: false }), []);
});
