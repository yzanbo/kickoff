import assert from "node:assert/strict";
import { test } from "vitest";
import { byPercent, reasonLine } from "./cleanup";

test("割合は 1% 刻みに間引き、0〜1 の外は端にそろえる", () => {
  const seen: number[] = [];
  const report = byPercent((ratio) => seen.push(ratio));
  for (const ratio of [-0.5, 0, 0.004, 0.01, 0.015, 0.5, 0.999, 1, 1.2]) report(ratio);
  assert.deepEqual(seen, [0, 0.01, 0.5, 0.99, 1]);
});

test("理由はふつう 1 行目だけ、コロンで終わる行は続く字下げした行（git のファイル名）を 3 つまで添える", () => {
  assert.equal(reasonLine("fatal: リモートにつなげません\nもう一度試してください"), "fatal: リモートにつなげません");
  const pull = "error: Your local changes to the following files would be overwritten by merge:\n\tsrc/util.ts\nPlease commit your changes or stash them before you merge.\nAborting";
  assert.equal(reasonLine(pull), "error: Your local changes to the following files would be overwritten by merge: src/util.ts");
  const many = "error: The following untracked working tree files would be overwritten by merge:\n\ta.ts\n\tb.ts\n\tc.ts\n\td.ts\n\te.ts\nAborting";
  assert.equal(reasonLine(many), "error: The following untracked working tree files would be overwritten by merge: a.ts、b.ts、c.ts ほか 2 件");
  // プッシュの断りは、送り先の URL でなく断りの行を出す
  assert.equal(reasonLine("To github.com:me/app.git\n ! [remote rejected] feat (protected branch hook declined)\nerror: failed to push some refs"), "! [remote rejected] feat (protected branch hook declined)");
  assert.equal(reasonLine("To github.com:me/app.git"), "To github.com:me/app.git");
  // 続く行が字下げしていなければ 1 行目のまま
  assert.equal(reasonLine("次のことができませんでした:\nAborting"), "次のことができませんでした:");
});
