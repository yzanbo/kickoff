import assert from "node:assert/strict";
import { ChangeSet } from "@codemirror/state";
import { test } from "vitest";
import { PendingPaste } from "./pendingPaste";

test("保存中に前へ入力した分だけ追跡し、後から挿入位置に打った文字を残す", () => {
  const paste = new PendingPaste({ from: 3, to: 3 });
  paste.map(ChangeSet.of({ from: 0, insert: "前" }, 4));
  paste.map(ChangeSet.of({ from: 4, insert: "後" }, 5));
  assert.deepEqual(paste.range, { from: 4, to: 4 });
});

test("選択範囲を上書きしたりタブを閉じたりしたら、保存した場所を知らせて挿入を中止", async () => {
  for (const edit of [true, false]) {
    const paste = new PendingPaste({ from: 1, to: 3 });
    let open = true;
    const errors = await paste.run(Promise.resolve([new File([], "a.png")]), {
      active: () => open,
      save: async () => {
        if (edit) paste.map(ChangeSet.of({ from: 2, insert: "後" }, 4));
        else open = false;
        return "図/a.png";
      },
      insert: () => assert.fail("変更した本文に挿入された"),
    });
    assert.ok(errors.includes("図/a.png"));
  }
});

test("途中の画像の保存が失敗しても、成功分だけを順番どおりに挿入する", async () => {
  const paste = new PendingPaste({ from: 1, to: 3 });
  const names = ["甲.png", "乙.png", "丙.png"];
  const inserted: unknown[] = [];
  const errors = await paste.run(Promise.resolve(names.map((name) => new File([], name))), {
    active: () => true,
    save: async (file) => {
      if (file.name === "乙.png") throw new Error("書き込みに失敗しました");
      return file.name;
    },
    insert: (range, value) => inserted.push([range, value]),
  });
  assert.deepEqual(inserted, [[{ from: 1, to: 3 }, ["甲.png", "丙.png"]]]);
  assert.match(errors.join(""), /乙.png.*書き込み/);
});
