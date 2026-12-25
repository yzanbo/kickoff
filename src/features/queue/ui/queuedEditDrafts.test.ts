import assert from "node:assert/strict";
import { test } from "vitest";
import { makeAttachment } from "@shared/chat/testing";
import type { Attachment } from "@shared/chat/types";
import { writeSetting } from "@/foundation/ui/storage";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { draftFiles } from "@/features/composer/ui";
import { queuedFilesDraft, writeQueuedEdits } from "./queuedEditDrafts";
import { storage } from "./storage";
import { NO_QUEUED_EDITS } from "./storedQueuedEdits";

installMemoryStorage();

const open = (id: string) => writeQueuedEdits(1, (prev) => ({ ...prev, [id]: { text: "文", attachments: [], added: [] } }));
const close = (id: string) => writeQueuedEdits(1, ({ [id]: _, ...rest }) => rest);
const chips = (id: string) => draftFiles(queuedFilesDraft(1, id)).list().map((f) => f.attachment?.id ?? f.error ?? "途中");
/** 手で終わらせるアップロードを始める */
function upload(id: string) {
  const { promise, resolve, reject } = Promise.withResolvers<Attachment>();
  draftFiles(queuedFilesDraft(1, id)).add(new File([], "図.png"), () => promise);
  const settled = () => new Promise<void>((done) => setImmediate(done));
  return { finish: () => (resolve(makeAttachment("図")), settled()), fail: () => (reject(new Error("送れません")), settled()) };
}

test("書き直しをやめたら、アップロードの途中・失敗の添付も捨てる（もう一度書き直しても戻らない）。ほかの指示の書き直しの分は残す", async () => {
  ["a", "b", "c"].forEach(open);
  const [a, b, c] = ["a", "b", "c"].map(upload) as [ReturnType<typeof upload>, ReturnType<typeof upload>, ReturnType<typeof upload>];
  await b.fail();
  assert.deepEqual(chips("b"), ["送れません"]);
  close("a");
  close("b");
  assert.deepEqual([chips("a"), chips("b")], [[], []]);
  open("a");
  open("b");
  await a.finish();
  await c.finish();
  assert.deepEqual([chips("a"), chips("b"), chips("c")], [[], [], ["図"]]);
});

test("ほかのウィンドウで閉じた書き直しを開いたときも、途中の添付は戻らない", async () => {
  open("d");
  const { finish } = upload("d");
  writeSetting(storage.settings.queuedEdits(1), NO_QUEUED_EDITS);
  open("d");
  await finish();
  assert.deepEqual(chips("d"), []);
});

test("ほかのウィンドウで閉じたあとにアップロードが終わった・失敗した添付も、開き直したときに戻らない", async () => {
  for (const end of ["finish", "fail"] as const) {
    open("e");
    const file = upload("e");
    writeSetting(storage.settings.queuedEdits(1), NO_QUEUED_EDITS);
    await file[end]();
    open("e");
    assert.deepEqual(chips("e"), [], end);
  }
});

test("書き直しを開いたときに、もう残してある添付は消さない", () => {
  open("f");
  const files = draftFiles(queuedFilesDraft(1, "f"));
  const added = [makeAttachment("図")];
  const edit = { f: { text: "文", attachments: [], added } };
  writeSetting(storage.settings.queuedEdits(1), edit);
  assert.equal(files.list().length, 1);
  writeSetting(storage.settings.queuedEdits(1), NO_QUEUED_EDITS);
  writeQueuedEdits(1, () => edit);
  assert.deepEqual(chips("f"), ["図"]);
});
