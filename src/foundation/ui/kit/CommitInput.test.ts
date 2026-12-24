import assert from "node:assert/strict";
import type { ComponentProps } from "react";
import { test } from "vitest";
import { keyPress, renderSteps } from "@/foundation/ui/testing/renderSteps";
import { CommitInput } from "./CommitInput";

type InputProps = ComponentProps<"input">;

/** 値が「前の名前」の欄に typed を書き（省けば書かない）、key を押して、ピントを外す。保存したものと、キーを使い切ったか */
function press(key: string, typed?: string) {
  const saved: string[] = [];
  const e = keyPress<HTMLInputElement>(key);
  const blur = (props: InputProps) => props.onBlur?.({} as Parameters<NonNullable<InputProps["onBlur"]>>[0]);
  renderSteps(
    () => CommitInput({ value: "前の名前", onCommit: (value) => saved.push(value) }),
    typed === undefined
      ? [(find) => (find("input").onKeyDown?.(e), blur(find("input")))]
      : [
          (find) => find("input").onChange?.({ target: { value: typed } } as Parameters<NonNullable<InputProps["onChange"]>>[0]),
          (find) => find("input").onKeyDown?.(e),
          (find) => blur(find("input")),
        ],
  );
  return { saved, consumed: e.defaultPrevented && e.isPropagationStopped() };
}

test("CommitInput: 書きかけがあるときの Esc は、元の値に戻すだけ（ピントが外れても保存しない・ダイアログを閉じる Esc に渡さない）", () => {
  assert.deepEqual(press("Escape", "書きかけ"), { saved: [], consumed: true });
});

test("CommitInput: 書きかけがなければ、Esc は外側（ダイアログを閉じるなど）に渡す", () => {
  assert.deepEqual(press("Escape"), { saved: [], consumed: false });
});
