import assert from "node:assert/strict";
import { test } from "vitest";
import { mermaidRenderKey, shouldRenderMermaid } from "./mermaidDiagramModel";

test("mermaidRenderKey: テーマとコードの組み合わせごとに異なるキーを作る", () => {
  assert.notEqual(mermaidRenderKey("graph TD\nA-->B", "dark"), mermaidRenderKey("graph TD\nA-->B", "light"));
  assert.notEqual(mermaidRenderKey("graph TD\nA-->B", "dark"), mermaidRenderKey("graph TD\nA-->C", "dark"));
  assert.equal(mermaidRenderKey("graph TD\nA-->B", "dark"), mermaidRenderKey("graph TD\nA-->B", "dark"));
});

test("shouldRenderMermaid: 手前に来ていて未キャッシュかつ現キーの結果も未反映のときだけ true", () => {
  const key = mermaidRenderKey("graph TD\nA-->B", "dark");
  const otherKey = mermaidRenderKey("graph TD\nA-->B", "light");

  // 画面の手前まで来ていないときは描かない
  assert.equal(shouldRenderMermaid({ near: false, cached: undefined, resultKey: undefined, key }), false);
  assert.equal(shouldRenderMermaid({ near: false, cached: undefined, resultKey: otherKey, key }), false);

  // 未キャッシュかつ未反映（初回描画、または描画中に Activity hidden→裏でキャッシュ後に visible 復帰したケース）
  assert.equal(shouldRenderMermaid({ near: true, cached: undefined, resultKey: undefined, key }), true);

  // レンダー時点でキャッシュ済みなら effect を走らせない
  assert.equal(shouldRenderMermaid({ near: true, cached: "<svg/>", resultKey: undefined, key }), false);
  assert.equal(shouldRenderMermaid({ near: true, cached: "<svg/>", resultKey: otherKey, key }), false);

  // 成功・失敗済みで resultKey が現キーと同じなら、キャッシュが undefined（コンパイラのメモ化や追放）でも再描画しない
  assert.equal(shouldRenderMermaid({ near: true, cached: undefined, resultKey: key, key }), false);

  // テーマ変更やコード変更でキーが変わったときは、未キャッシュなら描き直す
  assert.equal(shouldRenderMermaid({ near: true, cached: undefined, resultKey: otherKey, key }), true);
});
