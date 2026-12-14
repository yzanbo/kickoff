import assert from "node:assert/strict";
import { ChangeSet } from "@codemirror/state";
import { test } from "vitest";
import { deferred } from "@shared/foundation/testing/async";
import { PasteQueue, PendingPaste } from "./pendingPaste";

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

for (const order of [[0, 1], [1, 0]]) {
  test(`連続添付は保存完了が ${order.join("→")} でも操作順で、あとから打った文字を保つ`, async () => {
    const queue = new PasteQueue();
    let text = "本文";
    const change = (from: number, to: number, insert: string) => {
      queue.map(ChangeSet.of({ from, to, insert }, text.length));
      text = text.slice(0, from) + insert + text.slice(to);
    };
    const gates = [deferred<string>(), deferred<string>()];
    const saved: string[] = [];
    const runs = gates.map((gate, i) => queue.run({ from: 0, to: 0 }, Promise.resolve([new File([], `${i}.png`)]), {
      active: () => true,
      save: async () => {
        const path = await gate.promise;
        saved.push(path);
        return path;
      },
      insert: ({ from, to }, content) => change(from, to, Array.isArray(content) ? content.join("") : content),
    }));
    change(0, 0, "追記");
    gates[order[0]].resolve(`${order[0]}.png`);
    await gates[order[0]].promise;
    gates[order[1]].resolve(`${order[1]}.png`);
    assert.deepEqual(await Promise.all(runs), [[], []]);
    assert.deepEqual(saved, order.map((i) => `${i}.png`));
    assert.equal(text, "0.png1.png追記本文");
  });
}

test("同じ選択範囲に連続で添付すると後続の画像は先行する画像の後ろに入る", async () => {
  const queue = new PasteQueue();
  let text = "前選択後";
  const run = (name: string) => queue.run({ from: 1, to: 3 }, Promise.resolve([new File([], name)]), {
    active: () => true,
    save: async () => name,
    insert: ({ from, to }, content) => {
      const insert = Array.isArray(content) ? content.join("") : content;
      queue.map(ChangeSet.of({ from, to, insert }, text.length));
      text = text.slice(0, from) + insert + text.slice(to);
    },
  });
  assert.deepEqual(await Promise.all([run("1.png"), run("2.png")]), [[], []]);
  assert.equal(text, "前1.png2.png後");
});
