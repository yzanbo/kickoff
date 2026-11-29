import assert from "node:assert/strict";
import { test } from "vitest";
import { makeAttachment } from "@shared/chat/testing";
import { storage } from "@/features/compact/ui/storage";
import { parseHeldEdit } from "./storedHeldEdit";

test("預かった指示の書き直しの保存: チャットごとで ID を含み、形の合わないものは捨て、ないなら保存しない", () => {
  const file = makeAttachment("a1");
  const setting = storage.settings.heldEdit(1);
  assert.equal(setting.ids, true);
  assert.equal(setting.encode(null), null);
  assert.deepEqual(parseHeldEdit({ id: "h1", position: 2, text: "元の文", attachments: [file, { id: 1 }] }), { id: "h1", position: 2, text: "元の文", attachments: [file] });
  assert.equal(parseHeldEdit({ id: "h1", text: "x" }), undefined);
  assert.equal(storage.settings.heldEditText(1).ids, true);
  assert.equal(storage.settings.heldEditAttachments(1).encode([]), null);
});
