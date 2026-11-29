import assert from "node:assert/strict";
import { test } from "vitest";
import { storage } from "@/features/conversation/ui/storage";
import { NO_CHILD_CHOICE, parseChildChoice } from "./storedChildChoice";

test("新しい子チャットの選択: 知らない AI・真偽値でない値は省き、オブジェクトでなければ初めの値", () => {
  assert.deepEqual(parseChildChoice({ provider: "codex", inherit: false }), { provider: "codex", inherit: false });
  assert.deepEqual(parseChildChoice({ provider: "unknown", inherit: "yes" }), {});
  assert.equal(parseChildChoice([]), undefined);
  assert.equal(parseChildChoice(null), undefined);
});

test("新しい子チャットの書きかけの保存: 親のチャットごとで ID を含み、選び直していなければ・空なら保存しない", () => {
  assert.equal(storage.settings.newChildDraft(1).ids, true);
  assert.equal(storage.settings.newChildAttachments(1).ids, true);
  const choice = storage.settings.newChildChoice(1);
  assert.equal(choice.ids, true);
  assert.equal(choice.encode(NO_CHILD_CHOICE), null);
  assert.equal(storage.settings.newChildAttachments(1).encode([]), null);
  assert.deepEqual(choice.decode(choice.encode({ inherit: false }) ?? ""), { inherit: false });
});
