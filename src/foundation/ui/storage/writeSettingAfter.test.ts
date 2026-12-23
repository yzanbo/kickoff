import assert from "node:assert/strict";
import { test } from "vitest";
import { deferred, settle } from "@shared/foundation/testing/async";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { choice, defineSetting, list, readSetting, writeSetting } from "./settings";
import { writeSettingAfter } from "./writeSettingAfter";

installMemoryStorage();

// このファイルだけの宣言（純粋なので、どこにも登録されない）
const ORDER = defineSetting("kickoff:t-write-after", choice(["recent", "manual", "name"], "recent"));
const IDS = defineSetting("kickoff:t-write-after-list", list());

/** 答えを呼ぶ側が決める保存 */
function heldSave() {
  const answer = deferred<void>();
  let calls = 0;
  return {
    calls: () => calls,
    save: () => {
      calls++;
      return answer.promise;
    },
    ok: () => answer.resolve(),
    fail: (message = "失敗") => answer.reject(new Error(message)),
  };
}

test("writeSettingAfter: 答えを待つ間は前の値のまま、保存できたら書く", async () => {
  const one = heldSave();
  const saving = writeSettingAfter(ORDER, "manual", one.save);
  await settle();
  assert.equal(readSetting(ORDER), "recent");
  one.ok();
  await saving;
  assert.equal(readSetting(ORDER), "manual");
});

test("writeSettingAfter: 保存に失敗したら、設定に触らず、同じ失敗を投げる", async () => {
  writeSetting(ORDER, "name");
  const one = heldSave();
  const saving = writeSettingAfter(ORDER, "manual", one.save);
  one.fail("保存できない");
  await assert.rejects(saving, { message: "保存できない" });
  assert.equal(readSetting(ORDER), "name");
});

test("writeSettingAfter: 続けて 2 回は、前の答えを待たずに 2 つとも送る", async () => {
  const one = heldSave();
  const two = heldSave();
  const both = Promise.all([writeSettingAfter(ORDER, "manual", one.save), writeSettingAfter(ORDER, "name", two.save)]);
  assert.deepEqual([one.calls(), two.calls()], [1, 1]);
  one.ok();
  two.ok();
  await both;
});

/**
 * 続けて 2 回の値と、成否ごとの最後に頼んで保存できた値（はじめは recent）。並べ替えは 2 回とも同じ値 manual を書き、
 * 「No Chat Group」の位置の変わらない並べ替えは、はじめと同じ値を書くので、その 2 組も見る
 */
const TWICE = [
  { values: ["manual", "name"], last: { okOk: "name", okFail: "manual", failOk: "name", failFail: "recent" } },
  { values: ["manual", "manual"], last: { okOk: "manual", okFail: "manual", failOk: "manual", failFail: "recent" } },
  { values: ["manual", "recent"], last: { okOk: "recent", okFail: "manual", failOk: "recent", failFail: "recent" } },
] as const;

for (const { values, last } of TWICE) {
  for (const [first, second, expected] of [["ok", "ok", last.okOk], ["ok", "fail", last.okFail], ["fail", "ok", last.failOk], ["fail", "fail", last.failFail]] as const) {
    for (const order of ["頼んだ順", "逆の順"] as const) {
      test(`writeSettingAfter: 続けて 2 回（${values.join("・")}。${first}・${second}。答えは${order}）は、最後に頼んで保存できた値になる`, async () => {
        const one = heldSave();
        const two = heldSave();
        const results = Promise.allSettled([writeSettingAfter(ORDER, values[0], one.save), writeSettingAfter(ORDER, values[1], two.save)]);
        const answers = [one[first], two[second]];
        for (const answer of order === "頼んだ順" ? answers : answers.toReversed()) {
          answer();
          await settle();
        }
        assert.deepEqual(
          (await results).map((r) => r.status),
          [first, second].map((r) => (r === "ok" ? "fulfilled" : "rejected")),
        );
        assert.equal(readSetting(ORDER), expected);
      });
    }
  }
}

test("writeSettingAfter: 待つ間に利用者が選び直した値は残る", async () => {
  const one = heldSave();
  const saving = writeSettingAfter(ORDER, "manual", one.save);
  writeSetting(ORDER, "name");
  one.ok();
  await saving;
  assert.equal(readSetting(ORDER), "name");
});

test("writeSettingAfter: 続けて 2 回のうち、前の保存が書いたあとに利用者が選び直した値は残る", async () => {
  const one = heldSave();
  const two = heldSave();
  const first = writeSettingAfter(ORDER, "manual", one.save);
  const second = writeSettingAfter(ORDER, "manual", two.save);
  one.ok();
  await first;
  writeSetting(ORDER, "name");
  two.ok();
  await second;
  assert.equal(readSetting(ORDER), "name");
});

test("writeSettingAfter: 2 回の間に利用者が選び直した値は、前の保存では変わらず、後ろの保存に失敗しても残る", async () => {
  const one = heldSave();
  const two = heldSave();
  const first = writeSettingAfter(ORDER, "manual", one.save);
  writeSetting(ORDER, "name");
  const second = writeSettingAfter(ORDER, "manual", two.save);
  one.ok();
  await first;
  assert.equal(readSetting(ORDER), "name");
  two.fail();
  await assert.rejects(second);
  assert.equal(readSetting(ORDER), "name");
});

test("writeSettingAfter: 配列の値も、中身が同じなら同じ値とみなす（待つ間に変えて戻した値は、上書きしてよい）", async () => {
  writeSetting(IDS, ["a"]);
  const one = heldSave();
  const saving = writeSettingAfter(IDS, ["b"], one.save);
  writeSetting(IDS, ["c"]);
  writeSetting(IDS, ["a"]);
  one.ok();
  await saving;
  assert.deepEqual(readSetting(IDS), ["b"]);
});

test("writeSettingAfter: 前の保存で変わったあとに利用者が選び直していても、次の保存で変わる（手動になった → 最近動いた順に戻した → また並べ替えた）", async () => {
  await writeSettingAfter(ORDER, "manual", () => Promise.resolve());
  writeSetting(ORDER, "recent");
  await writeSettingAfter(ORDER, "manual", () => Promise.resolve());
  assert.equal(readSetting(ORDER), "manual");
});
