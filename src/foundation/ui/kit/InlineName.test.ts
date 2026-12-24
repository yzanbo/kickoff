import assert from "node:assert/strict";
import type { ComponentProps } from "react";
import { test } from "vitest";
import { commitName } from "@/foundation/ui/testing/commitName";
import type { InlineName } from "./InlineName";

/** 名前の欄（元の名前「前の名前」）に typed を書き、Enter で決めたときに呼ばれたもの */
function commit(typed: string, props: Partial<ComponentProps<typeof InlineName>> = {}) {
  const calls: string[] = [];
  const enter = commitName({ initial: "前の名前", onSubmit: (name) => calls.push(`決める ${name}`), onCancel: () => calls.push("やめる"), ...props }, typed);
  return { calls, consumed: enter.defaultPrevented };
}

test("InlineName: 書いた名前を Enter で決める。元の名前のまま・空なら、やめたのと同じ", () => {
  assert.deepEqual(commit(" 新しい名前 ").calls, ["決める 新しい名前"]);
  assert.deepEqual(commit("前の名前 ").calls, ["やめる"]);
  assert.deepEqual(commit("  ").calls, ["やめる"]);
});

test("InlineName: allowEmpty なら、空にして決められる（名前を外す）。もともと空・元の名前のままなら、やめたのと同じ", () => {
  assert.deepEqual(commit("  ", { allowEmpty: true }).calls, ["決める "]);
  assert.deepEqual(commit("  ", { allowEmpty: true, initial: "" }).calls, ["やめる"]);
  assert.deepEqual(commit("前の名前 ", { allowEmpty: true }).calls, ["やめる"]);
});

test("InlineName: Enter は欄で使い切る（閉じてピントを戻した先のボタンが、同じ Enter の続きで押されないように）", () => {
  assert.equal(commit("新しい名前").consumed, true);
});
