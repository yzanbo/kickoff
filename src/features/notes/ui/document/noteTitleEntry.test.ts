import assert from "node:assert/strict";
import { test } from "vitest";
import { noteTitleEntry } from "./noteTitleEntry";

/** 題名の欄（描き直しは redraw を呼ぶまで起きない） */
function titleField(title: string, renames = true) {
  const settled = { current: null as string | null };
  let drawn = title;
  let next = title;
  const calls: string[] = [];
  const saveTitle = async () => {
    calls.push(drawn);
    if (renames) settled.current = drawn;
    return renames;
  };
  const entry = noteTitleEntry(() => ({ title: drawn, savedTitle: "仕様", saveTitle }), settled, {
    show: (t) => void (next = t),
    rewrite: (t) => {
      settled.current = null;
      next = t;
    },
  });
  return { entry, calls, redraw: () => void (drawn = next), shown: () => next };
}

test("noteTitleEntry: 書きかえた題名だけを書きかけに数える（前後の空白・空にした題名は数えない）", () => {
  assert.equal(titleField("設計").entry.dirty(), true);
  assert.equal(titleField(" 仕様 ").entry.dirty(), false);
  assert.equal(titleField(" ").entry.dirty(), false);
});

test("noteTitleEntry: 保存は題名だけを変え、描き直しを待たずに書きかけでなくなる。変えられなければ書きかけのまま", async () => {
  const ok = titleField("設計");
  assert.deepEqual(await ok.entry.save(), { ok: true, hash: null });
  assert.deepEqual(ok.calls, ["設計"]);
  assert.equal(ok.entry.dirty(), false);
  const failed = titleField("設計", false);
  assert.deepEqual(await failed.entry.save(), { ok: false });
  assert.equal(failed.entry.dirty(), true);
});

test("noteTitleEntry: 捨てると元の題名を出し、仕事に失敗したら書いた題名を書きかけのまま戻す", () => {
  const field = titleField("設計");
  const undo = field.entry.discard();
  assert.equal(field.entry.dirty(), false);
  assert.equal(field.shown(), "仕様");
  field.redraw();
  undo?.();
  field.redraw();
  assert.equal(field.shown(), "設計");
  assert.equal(field.entry.dirty(), true);
});
