// いつ送るかの 1 行（自動の圧縮の前に圧縮前指示を挟めない AI では、手で圧縮するときだけ送ることを理由付きで出す）
import { test } from "vitest";
import assert from "node:assert/strict";
import { AUTO_PRE_COMPACT_LABELS, COMPACT_PROMPT_KINDS, compactPromptWhen } from "./compactPromptKinds";

test("いつ送るか: 自動の圧縮の前に挟めない AI の圧縮前指示だけ、手での圧縮の前だけ送ることと理由を出す", () => {
  assert.equal(compactPromptWhen("pre", "claude"), COMPACT_PROMPT_KINDS.pre.when);
  assert.equal(compactPromptWhen("pre", null), COMPACT_PROMPT_KINDS.pre.when, "送る前のチャットは AI を問わない 1 行");
  assert.equal(compactPromptWhen("pre", "gemini"), "手で圧縮する前に送ります。Gemini（Antigravity） は自動の圧縮の前に指示を挟めないので、自動の圧縮の前には送りません。空・オフなら送りません。");
  assert.equal(compactPromptWhen("post", "gemini"), COMPACT_PROMPT_KINDS.post.when, "圧縮後指示はどの AI でも同じ");
  assert.deepEqual(AUTO_PRE_COMPACT_LABELS, ["Claude Code"]);
});
