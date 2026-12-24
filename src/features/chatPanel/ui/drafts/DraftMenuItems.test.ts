import assert from "node:assert/strict";
import type { ComponentProps } from "react";
import { test } from "vitest";
import type { InlineName } from "@/foundation/ui/kit/InlineName";
import { commitName } from "@/foundation/ui/testing/commitName";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { createNewChatDraft, discardNewChatDraft } from "@/features/composer/ui";
import { DraftTitleInput } from "./DraftMenuItems";
import { draftOfPanelTab, draftTitleOf } from "./panelDrafts";

installMemoryStorage();

const KEY = "new-1";

/** 名前「ログイン」を付けた下書きの名前の欄（サイドバーの行・ボードのカード）に typed を書いて決めたあとの、下書きの名前と、欄を閉じた回数 */
function renamed(typed: string) {
  createNewChatDraft(KEY, { projectId: 1 }, undefined, { text: "ログイン画面を作って", title: "ログイン" });
  const draft = () => draftOfPanelTab("kanban:1", { kind: "new", key: KEY })!;
  let closed = 0;
  commitName(DraftTitleInput({ draft: draft(), onDone: () => closed++ }).props as ComponentProps<typeof InlineName>, typed);
  const name = draftTitleOf(draft());
  discardNewChatDraft(KEY);
  return { name, closed };
}

test("下書きの行・カードの名前の欄: 書いた名前にする。空にして決めると、付けた名前を外して書き始めの行に戻す", () => {
  assert.deepEqual(renamed("ログインの見た目"), { name: "ログインの見た目", closed: 1 });
  assert.deepEqual(renamed(""), { name: "ログイン画面を作って", closed: 1 });
});
