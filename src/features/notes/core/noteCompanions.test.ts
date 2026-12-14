import assert from "node:assert/strict";
import { test } from "vitest";
import { companionTarget } from "./noteCompanions";

test("companionTarget: ノートと同じ名前で始まる組のファイルはノートの新しい名前に、ほかは名前のまま新しいフォルダへ", () => {
  assert.equal(companionTarget("録音/会議.md", "録音/定例.md", "録音/会議.m4a"), "録音/定例.m4a");
  assert.equal(companionTarget("録音/会議.md", "録音/定例.md", "録音/会議-続き2.m4a"), "録音/定例-続き2.m4a");
  assert.equal(companionTarget("録音/会議.md", "定例.md", "録音/会議.m4a"), "定例.m4a");
  assert.equal(companionTarget("録音/会議.md", "ほか/会議.md", "録音/音声.m4a"), "ほか/音声.m4a");
});
