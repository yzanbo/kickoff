import assert from "node:assert/strict";
import { test } from "vitest";
import { baseVerdictOf, type BaseFacts } from "./status";

const facts = (patch: Partial<BaseFacts> = {}): BaseFacts => ({ isDefault: false, exists: true, defaultName: "main", inDefault: false, startedInDefault: false, ...patch });
const open = { state: "open", into: null, into_state: null };
const gone = { state: "gone", into: null, into_state: null };
const merged = { state: "merged", into: "main", into_state: "ready" };

test("元のブランチの様子: 既定のブランチに入ったときだけマージ済み。調べられなければマージ済みにしない", () => {
  const cases: [string, Partial<BaseFacts>, object][] = [
    ["まだマージされていない", {}, open],
    ["既定のブランチに入った", { inDefault: true }, merged],
    ["作ったときから含まれていた（自分のコミットがまだないブランチ）", { inDefault: true, startedInDefault: true }, open],
    ["含むか調べられない", { inDefault: null }, open],
    ["元が既定のブランチ", { isDefault: true, inDefault: true }, open],
    ["既定のブランチがない", { defaultName: null, inDefault: null }, open],
    ["元のブランチがもうない", { exists: false, inDefault: true }, gone],
    ["元だった既定のブランチがもうない", { isDefault: true, exists: false }, gone],
  ];
  for (const [name, patch, expected] of cases) assert.deepEqual(baseVerdictOf(facts(patch)), expected, name);
});
