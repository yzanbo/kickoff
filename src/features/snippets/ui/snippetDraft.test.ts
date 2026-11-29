import assert from "node:assert/strict";
import { test } from "vitest";
import { storage } from "@/features/snippets/ui/storage";
import { newSnippetDraftKey, parseSnippetDraft, sameSnippetDraft } from "./snippetDraft";

test("定型文の書きかけ: 名前・本文・範囲がそろったものだけを読み、ないなら保存しない", () => {
  const draft = { label: "", text: "テストを流して", scope: "all" };
  assert.deepEqual(parseSnippetDraft(draft), draft);
  assert.equal(parseSnippetDraft({ text: "x" }), undefined);
  assert.equal(parseSnippetDraft("x"), undefined);
  const setting = storage.settings.formDraft(newSnippetDraftKey(3));
  assert.equal(setting.ids, true);
  assert.equal(setting.encode(null), null);
  assert.deepEqual(setting.decode(setting.encode(draft) ?? ""), draft);
});

test("定型文の書きかけ: 書き始める前と同じかを中身で比べ、新規のキーは開いた所ごと", () => {
  assert.equal(sameSnippetDraft({ label: "a", text: "b", scope: "all" }, { label: "a", text: "b", scope: "all" }), true);
  assert.equal(sameSnippetDraft({ label: "a", text: "b", scope: "all" }, { label: "a", text: "b", scope: "3" }), false);
  assert.equal(newSnippetDraftKey(null), "new:all");
  assert.equal(newSnippetDraftKey(3), "new:3");
});
