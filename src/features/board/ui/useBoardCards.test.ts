import assert from "node:assert/strict";
import { test } from "vitest";
import { cardTitle } from "./useBoardCards";

test("cardTitle: 開き方の説明と進みを、あるものだけ行を分けて並べ、どちらもなければ説明を付けない", () => {
  const progress = { checked: 6, total: 9, name: "実装 1 のステップ", worker_chat_id: 1, depth: 0 };
  assert.equal(cardTitle("プロジェクト「a」で開く", progress), "プロジェクト「a」で開く\n実装 1 のステップ 6/9");
  assert.equal(cardTitle("プロジェクト「a」で開く", null), "プロジェクト「a」で開く");
  assert.equal(cardTitle(undefined, progress), "実装 1 のステップ 6/9");
  assert.equal(cardTitle(undefined, null), undefined);
});
