import assert from "node:assert/strict";
import { test } from "vitest";
import { baseVerdictOf, type BaseFacts } from "./status";

const facts = (patch: Partial<BaseFacts> = {}): BaseFacts => ({ isDefault: false, exists: true, defaultName: "main", inDefault: false, startedInDefault: false, pull: null, ...patch });
const open = { state: "open", into: null, into_state: null };
const gone = { state: "gone", into: null, into_state: null };
const merged = { state: "merged", into: "main", into_state: "ready" };
const pull = { into: "feat/0", into_state: "behind" } as const;

test("元のブランチの様子: 既定のブランチか PR の送り先に入ったときだけマージ済み。調べられなければマージ済みにしない", () => {
  const cases: [string, Partial<BaseFacts>, object][] = [
    ["まだマージされていない", {}, open],
    ["既定のブランチに入った", { inDefault: true }, merged],
    ["作ったときから含まれていた（自分のコミットがまだないブランチ）", { inDefault: true, startedInDefault: true }, open],
    ["含むか調べられない", { inDefault: null }, open],
    ["元が既定のブランチ", { isDefault: true, inDefault: true }, open],
    ["既定のブランチがない", { defaultName: null, inDefault: null }, open],
    ["元のブランチがもうない", { exists: false, inDefault: true }, gone],
    ["元だった既定のブランチがもうない", { isDefault: true, exists: false }, gone],
    ["PR がほかのブランチにマージされた", { pull }, { state: "merged", ...pull }],
    ["PR がマージされ、元のブランチは消えた", { exists: false, pull }, { state: "merged", ...pull }],
    ["PR のマージのあと、既定のブランチにも入った", { inDefault: true, pull }, merged],
    ["元が既定のブランチなら、PR があっても見ない", { isDefault: true, pull }, open],
  ];
  for (const [name, patch, expected] of cases) assert.deepEqual(baseVerdictOf(facts(patch)), expected, name);
});
