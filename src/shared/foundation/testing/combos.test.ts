import assert from "node:assert/strict";
import { test } from "vitest";
import { allCombos, BASE_COMBO, comboName, crossed, distinctCombos, eachOneChanged, namedCombo, type ValueTable } from "./combos";

interface View {
  layout: "stack" | "slide" | "rail";
  compact: boolean;
  scope: "only" | "top";
}
const TABLE: ValueTable<View> = { layout: ["stack", "slide", "rail"], compact: [false, true], scope: ["only", "top"] };
const BASE: View = { layout: "rail", compact: false, scope: "top" };

test("comboName: 基準と違う項目を表の順に並べ、同じなら base", () => {
  assert.equal(comboName(TABLE, BASE, BASE), BASE_COMBO);
  assert.equal(comboName(TABLE, BASE, { layout: "stack", compact: true, scope: "top" }), "layout=stack,compact=true");
  // 項目を書いた順でなく、表の項目の順
  assert.equal(comboName(TABLE, BASE, { scope: "only", compact: true, layout: "rail" }), "compact=true,scope=only");
});

test("eachOneChanged: 1 項目ずつ、基準と違う値をすべて", () => {
  assert.deepEqual(
    eachOneChanged(TABLE, BASE).map((c) => c.name),
    ["layout=stack", "layout=slide", "compact=true", "scope=only"],
  );
  assert.deepEqual(eachOneChanged(TABLE, BASE)[0]?.state, { ...BASE, layout: "stack" });
});

test("crossed: 選んだ項目を掛け合わせ、基準と同じ組も入る", () => {
  const combos = crossed(TABLE, BASE, ["compact", "scope"]);
  assert.deepEqual(
    combos.map((c) => c.name),
    ["scope=only", BASE_COMBO, "compact=true,scope=only", "compact=true"],
  );
  assert.ok(combos.every((c) => c.state.layout === "rail"), "選ばない項目は基準のまま");
});

test("allCombos: すべての項目の掛け合わせ（数は値の数の積）", () => {
  const combos = allCombos(TABLE);
  assert.equal(combos.length, 3 * 2 * 2);
  assert.equal(new Set(combos.map((c) => JSON.stringify(c.state))).size, combos.length, "組は重ならない");
});

test("distinctCombos: 同じとみなす組を除き、前に出た組と seen を残す", () => {
  // scope が only のときは compact が効かない、とみなす
  const same = (a: View, b: View) => a.layout === b.layout && a.scope === b.scope && (a.scope === "only" || a.compact === b.compact);
  const combos = crossed(TABLE, BASE, ["compact", "scope"]);
  assert.deepEqual(
    distinctCombos(combos, same).map((c) => c.name),
    ["scope=only", BASE_COMBO, "compact=true"],
  );
  assert.deepEqual(
    distinctCombos(combos, same, [BASE]).map((c) => c.name),
    ["scope=only", "compact=true"],
    "seen に渡した基準と同じ組も除く",
  );
});

test("namedCombo: 基準に重ねた組の名前は値から作る", () => {
  assert.deepEqual(namedCombo(TABLE, BASE, { scope: "only", layout: "stack" }), { name: "layout=stack,scope=only", state: { layout: "stack", compact: false, scope: "only" } });
});
