import assert from "node:assert/strict";
import type { ComponentProps } from "react";
import { test } from "vitest";
import { keyPress, renderSteps } from "@/foundation/ui/testing/renderSteps";
import { InlineName } from "./InlineName";

/** 名前の欄（元の名前「前の名前」）に typed を書き、Enter で決めたときに呼ばれたもの */
function commit(typed: string, props: Partial<ComponentProps<typeof InlineName>> = {}) {
  const calls: string[] = [];
  const enter = keyPress<HTMLInputElement>("Enter");
  const field = () => InlineName({ initial: "前の名前", onSubmit: (name) => calls.push(`決める ${name}`), onCancel: () => calls.push("やめる"), ...props });
  renderSteps(field, [
    (find) => find("input").onChange?.({ target: { value: typed } } as Parameters<NonNullable<ComponentProps<"input">["onChange"]>>[0]),
    (find) => find("input").onKeyDown?.(enter),
  ]);
  return { calls, consumed: enter.defaultPrevented };
}

test("InlineName: 書いた名前を Enter で決める。元の名前のまま・空なら、やめたのと同じ", () => {
  assert.deepEqual(commit(" 新しい名前 ").calls, ["決める 新しい名前"]);
  assert.deepEqual(commit("前の名前 ").calls, ["やめる"]);
  assert.deepEqual(commit("  ").calls, ["やめる"]);
});

test("InlineName: Enter は欄で使い切る（閉じてピントを戻した先のボタンが、同じ Enter の続きで押されないように）", () => {
  assert.equal(commit("新しい名前").consumed, true);
});
