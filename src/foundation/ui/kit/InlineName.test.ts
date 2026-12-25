import assert from "node:assert/strict";
import type { ComponentProps } from "react";
import { test } from "vitest";
import { commitName, endName } from "@/foundation/ui/testing/commitName";
import type { InlineName, InlineNameEnd } from "./InlineName";

/** 名前の欄（元の名前「前の名前」）に typed を書き、Enter で決めたときに呼ばれたもの */
function commit(typed: string, props: Partial<ComponentProps<typeof InlineName>> = {}) {
  const calls: string[] = [];
  const enter = commitName({ initial: "前の名前", onSubmit: (name) => calls.push(`決める ${name}`), onCancel: () => calls.push("やめる"), ...props }, typed);
  return { calls, consumed: enter.defaultPrevented };
}

/** typed を書いて（null なら書かずに）end で終えたときに呼ばれたものと、渡された終わり方 */
function endsOf(typed: string | null, end: InlineNameEnd, props: Partial<ComponentProps<typeof InlineName>> = {}) {
  const calls: string[] = [];
  endName({ initial: "前の名前", onSubmit: (name, how) => calls.push(`決める ${name} ${how}`), onCancel: (how) => calls.push(`やめる ${how}`), ...props }, typed, end);
  return calls;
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

test("InlineName: どう終えたかを渡す（名前を変えずに Enter・ほかの所で終えたのと、Esc でやめたのを見分けられる）", () => {
  assert.deepEqual(endsOf("新しい名前", "commit"), ["決める 新しい名前 commit"]);
  assert.deepEqual(endsOf("新しい名前", "blur"), ["決める 新しい名前 blur"]);
  assert.deepEqual(endsOf("新しい名前", "cancel"), ["やめる cancel"]);
  assert.deepEqual(endsOf(null, "commit"), ["やめる commit"]);
  assert.deepEqual(endsOf(null, "blur"), ["やめる blur"]);
});

test("InlineName: 名前を変えずに終えたとき、元の名前のままか、空にしたかが分かる", () => {
  const typedAt = (typed: string | null) => {
    const calls: string[] = [];
    endName({ initial: "前の名前", onSubmit: () => calls.push("決める"), onCancel: (_end, text) => calls.push(text) }, typed, "commit");
    return calls;
  };
  assert.deepEqual([typedAt(null), typedAt("  ")], [["前の名前"], [""]]);
});

test("InlineName: 使えない名前は、Enter では決めずに書き直してもらい、ほかの所を押したらやめる", () => {
  const validate = () => "使えません";
  assert.deepEqual(endsOf("だめな名前", "commit", { validate }), []);
  assert.deepEqual(endsOf("だめな名前", "blur", { validate }), ["やめる blur"]);
});
