// 動かしたノートの書きかけの付け替え（moveNoteDrafts）: 本文の書きかけは付いていき、AI に見せないノートへ入れたときは最初の指示の書きかけを消す
import assert from "node:assert/strict";
import { test } from "vitest";
import { noteKeyPath } from "@shared/notes/areas";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { storage } from "@/features/notes/ui/storage";
import { moveNoteDrafts } from "./noteChatStartDraft";
import { noteChatStartKey } from "./noteChatStartKey";

installMemoryStorage();

const { chatStartDraft, draft } = storage.settings;
const body = { text: "本文の書きかけ", hash: "h" };

/** そのノートに、最初の指示と本文の書きかけを置く */
function seed(key: string) {
  writeSetting(chatStartDraft(key), "整えて");
  writeSetting(draft(key), body);
}

test("ふつうのノートを動かすと、最初の指示と本文の書きかけが動かした先に付いていく", () => {
  seed(noteChatStartKey(1, "メモ/案.md"));
  moveNoteDrafts({ projectId: 1, area: "notes", from: "メモ", to: "資料/メモ" });
  const to = noteChatStartKey(1, "資料/メモ/案.md");
  assert.deepEqual([readSetting(chatStartDraft(to)), readSetting(draft(to))], ["整えて", body]);
  assert.equal(readSetting(chatStartDraft(noteChatStartKey(1, "メモ/案.md"))), "");
});

test("AI に見せないノートへ入れると、最初の指示の書きかけは付け替えずに消し（出しても戻らない）、本文の書きかけは付いていく", () => {
  const from = noteChatStartKey(1, "メモ/案.md");
  seed(from);
  moveNoteDrafts({ projectId: 1, area: "notes", from: "メモ", to: "控え", toArea: "ai_hidden" });
  const hidden = noteChatStartKey(1, noteKeyPath("ai_hidden", "控え/案.md"));
  assert.deepEqual([readSetting(chatStartDraft(from)), readSetting(chatStartDraft(hidden)), readSetting(draft(hidden))], ["", "", body]);
  moveNoteDrafts({ projectId: 1, area: "ai_hidden", from: "控え", to: "メモ", toArea: "notes" });
  assert.deepEqual([readSetting(chatStartDraft(from)), readSetting(draft(from))], ["", body]);
});
