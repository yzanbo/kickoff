import assert from "node:assert/strict";
import { test } from "vitest";
import { restoredSummary } from "./rewind";

const file = (name: string) => ({ path: `/w/${name}`, name, change: "modified" as const });

test("戻したファイルのお知らせ: ファイルの名前だけを頭の 5 個まで並べ、戻すものがなければそう書く", () => {
  assert.equal(restoredSummary({ files: [] }), "変わったファイルはありませんでした");
  assert.equal(restoredSummary({ files: [file("README.md"), file("src/a.ts")] }), "2 個のファイル: README.md、a.ts");
  assert.equal(restoredSummary({ files: ["1", "2", "3", "4", "5", "6"].map((n) => file(`d/${n}.ts`)) }), "6 個のファイル: 1.ts、2.ts、3.ts、4.ts、5.ts ほか");
});
