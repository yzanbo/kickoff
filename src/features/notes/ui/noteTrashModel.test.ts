import assert from "node:assert/strict";
import { test } from "vitest";
import { companionTrashPlan } from "./noteTrashModel";

const companions = new Map<string, string | null>([
  ["録音/会議.m4a", "録音/会議.md"],
  ["録音/会議-続き2.m4a", "録音/会議.md"],
  ["録音/定例.m4a", "録音/定例.md"],
  ["その他.md", null],
]);

test("companionTrashPlan: 組の音声だけを入れるときは、ノートの時刻から再生できなくなると添える", () => {
  const one = companionTrashPlan([{ path: "録音/会議-続き2.m4a", dir: false }], companions);
  assert.deepEqual(one.rest.map((t) => t.path), ["録音/会議-続き2.m4a"]);
  assert.equal(one.warning, "「会議.md」の時刻から再生できなくなります。");
  const two = companionTrashPlan([{ path: "録音/会議.m4a", dir: false }, { path: "録音/定例.m4a", dir: false }, { path: "その他.md", dir: false }], companions);
  assert.equal(two.warning, "「会議.md」・「定例.md」の時刻から再生できなくなります。");
  assert.equal(two.rest.length, 3);
});

test("companionTrashPlan: 組のノート（かそれを含むフォルダ）も入れるなら、音声はノートといっしょに入るので別に入れず、確かめもしない", () => {
  const withNote = companionTrashPlan([{ path: "録音/会議.md", dir: false }, { path: "録音/会議.m4a", dir: false }, { path: "録音/会議-続き2.m4a", dir: false }], companions);
  assert.deepEqual(withNote.rest.map((t) => t.path), ["録音/会議.md"]);
  assert.equal(withNote.warning, null);
  const folder = companionTrashPlan([{ path: "録音", dir: true }, { path: "録音/定例.m4a", dir: false }], companions);
  assert.deepEqual(folder.rest.map((t) => t.path), ["録音"]);
  assert.equal(folder.warning, null);
  // ほかのフォルダは組のノートを含まない
  const other = companionTrashPlan([{ path: "録音2", dir: true }, { path: "録音/定例.m4a", dir: false }], companions);
  assert.equal(other.warning, "「定例.md」の時刻から再生できなくなります。");
});
