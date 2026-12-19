import assert from "node:assert/strict";
import { test } from "vitest";
import { cleanDraftSummary, draftSummaryPrompt, fenceFor } from "./askPrompts";

test("fenceFor: 文の中のいちばん長い「`」の続きより 1 つ長く、最低 3 つ", () => {
  assert.equal(fenceFor("ふつうの文"), "```");
  assert.equal(fenceFor("`a` と ``b``"), "```");
  assert.equal(fenceFor("```ts\nx\n```"), "````");
  assert.equal(fenceFor("`````"), "``````");
});

test("draftSummaryPrompt: 文に囲みがあっても、依頼文の囲みは閉じない長さにする", () => {
  const text = "次を直して\n```ts\nconst a = 1;\n```\n---\n以上";
  const prompt = draftSummaryPrompt(text);
  assert.ok(prompt.endsWith(`依頼文:\n\`\`\`\`\n${text}\n\`\`\`\``));
});

test("draftSummaryPrompt: 空白だけの指示は付けない", () => {
  assert.equal(draftSummaryPrompt("直して", "  "), draftSummaryPrompt("直して"));
});

test("cleanDraftSummary: 前後の空白と、答え全体を囲むコードの囲みだけを外す", () => {
  assert.equal(cleanDraftSummary("  まとめ \n"), "まとめ");
  assert.equal(cleanDraftSummary("```\n- a\n- b\n```"), "- a\n- b");
  assert.equal(cleanDraftSummary("```markdown\n- a\n```"), "- a");
  assert.equal(cleanDraftSummary("````\n```ts\nx\n```\n````"), "```ts\nx\n```");
  // 途中にある囲みは直さない
  assert.equal(cleanDraftSummary("直す:\n```ts\nx\n```"), "直す:\n```ts\nx\n```");
});
