// AI への頼み文の記録（入力欄の要約）: 決まった入力の頼み文を __snapshots__/prompts.draft-summary.txt に残す。
// 頼み文を変えたら記録の更新をコミットに含める（差分で、AI に見える変化を見せる）
import { test } from "vitest";
import { matchRecord } from "@/foundation/core/testing/record";
import { draftSummaryPrompt } from "./providers/askPrompts";

test("AI への頼み文の記録: 入力欄の要約（指示なし・指示あり）", async () => {
  const text = "ログイン画面のパスワード誤りの文言を「入力内容をご確認ください」にして、5 回続けて誤ったら 10 分ロックして。テストも足して";
  await matchRecord(
    "__snapshots__/prompts.draft-summary.txt",
    [`=== 指示なし ===\n${draftSummaryPrompt(text)}\n`, `=== 指示あり ===\n${draftSummaryPrompt(text, "もっと短く")}\n`].join("\n"),
  );
});
