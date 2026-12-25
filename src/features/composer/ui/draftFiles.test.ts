import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import type { Attachment } from "@shared/chat/types";
import { makeAttachment } from "@shared/chat/testing";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { chatComposerDraft, draftGone, draftMoved, forgetChatDraft, memoryDraft } from "./composerDraft";
import { draftFiles, hasUploading, type PendingFile } from "./draftFiles";

const { local } = installMemoryStorage();

/** 手で終わらせるアップロード */
function manualUpload(id: string) {
  const { promise, resolve, reject } = Promise.withResolvers<Attachment>();
  const settled = () => new Promise<void>((done) => setImmediate(done));
  return {
    file: new File(["x"], `${id}.png`, { type: "image/png" }),
    upload: () => promise,
    finish: () => (resolve(makeAttachment(id)), settled()),
    fail: () => (reject(new Error("送れません")), settled()),
  };
}

const look = (files: readonly PendingFile[]) => files.map((f) => f.attachment?.id ?? f.error ?? "途中");
const ids = (draft: ReturnType<typeof memoryDraft>) => draft.read().attachments.map((a) => a.id);

test("並びは選んだ順で、終わった分だけを下書きに残す。変わるまで同じ配列を返す", async () => {
  const draft = memoryDraft();
  const files = draftFiles(draft);
  const [a, b] = [manualUpload("a"), manualUpload("b")];
  // 書いた知らせの中で読んでも、並べ替えない
  onTestFinished(files.subscribe(() => void files.list()));
  files.add(a.file, a.upload);
  files.add(b.file, b.upload);
  assert.equal(files.list(), files.list());
  await b.finish();
  assert.deepEqual([look(files.list()), ids(draft), hasUploading(files.list())], [["途中", "b"], ["b"], true]);
  await a.finish();
  assert.deepEqual([look(files.list()), ids(draft), hasUploading(files.list())], [["a", "b"], ["a", "b"], false]);
});

test("ほかで足した・外した添付に合わせ、途中のものは残す", async () => {
  const draft = memoryDraft({ attachments: [makeAttachment("a")] });
  const files = draftFiles(draft);
  const [chip] = files.list();
  const up = manualUpload("c");
  files.add(up.file, up.upload);
  draft.write({ attachments: [makeAttachment("a"), makeAttachment("b")] });
  assert.deepEqual([look(files.list()), files.list()[0]], [["a", "b", "途中"], chip]);
  await up.finish();
  assert.deepEqual(ids(draft), ["a", "b", "c"]);
});

test("途中の添付の出入りも、ほかで書き換えた添付も知らせる。同じ中身に書き直しただけなら、同じ配列のまま", async () => {
  const draft = memoryDraft({ attachments: [makeAttachment("a")] });
  const files = draftFiles(draft);
  const told = vi.fn();
  const off = files.subscribe(told);
  const up = manualUpload("b");
  // 途中のものは下書きに残らないので、下書きは変わらない
  files.add(up.file, up.upload);
  assert.equal(told.mock.calls.length, 1);
  const before = files.list();
  draft.write({ attachments: [makeAttachment("a")] });
  assert.equal(told.mock.calls.length, 2);
  assert.equal(files.list(), before);
  off();
  await up.finish();
  assert.equal(told.mock.calls.length, 2);
});

test("途中で外した添付は、終わっても・書きかけを移したあとでも入れない", async () => {
  const [from, into] = [memoryDraft(), memoryDraft()];
  const files = draftFiles(from);
  const [a, b] = [manualUpload("a"), manualUpload("b")];
  files.add(a.file, a.upload);
  files.add(b.file, b.upload);
  files.remove(files.list()[0]!.key);
  draftMoved(from, into);
  await a.finish();
  await b.finish();
  assert.deepEqual([ids(from), ids(into)], [[], ["b"]]);
});

test("書きかけを移すと、途中・失敗した添付がチップごと移り、終わったら移した先に残る。2 回移しても付いていく", async () => {
  const [from, middle, into] = [memoryDraft(), memoryDraft({ attachments: [makeAttachment("m")] }), memoryDraft()];
  const [a, b] = [manualUpload("a"), manualUpload("b")];
  draftFiles(from).add(a.file, a.upload);
  draftFiles(from).add(b.file, b.upload);
  await b.fail();
  // ほかの書きかけの移動には付いていかない
  draftMoved(memoryDraft(), into);
  assert.deepEqual([look(draftFiles(from).list()), look(draftFiles(into).list())], [["途中", "送れません"], []]);
  draftMoved(from, middle);
  assert.deepEqual([look(draftFiles(from).list()), look(draftFiles(middle).list()), hasUploading(draftFiles(middle).list())], [[], ["m", "途中", "送れません"], true]);
  draftMoved(middle, into);
  await a.finish();
  assert.deepEqual([look(draftFiles(middle).list()), look(draftFiles(into).list()), ids(into)], [["m"], ["a", "送れません"], ["a"]]);
});

test("書きかけごと要らなくなったら、途中の添付も捨てる（消したチャットの保存を作り直さない）", async () => {
  const up = manualUpload("a");
  draftFiles(chatComposerDraft(3)).add(up.file, up.upload);
  draftGone(chatComposerDraft(4).id);
  assert.equal(draftFiles(chatComposerDraft(3)).list().length, 1);
  forgetChatDraft(3);
  await up.finish();
  assert.deepEqual([draftFiles(chatComposerDraft(3)).list(), local.length], [[], 0]);
});

test("途中のものがなくなるまで待てる（失敗も、終わったうちに数える）", async () => {
  const files = draftFiles(memoryDraft());
  await files.uploaded();
  const [a, b] = [manualUpload("a"), manualUpload("b")];
  files.add(a.file, a.upload);
  files.add(b.file, b.upload);
  const done = vi.fn();
  void files.uploaded().then(done);
  await a.finish();
  assert.equal(done.mock.calls.length, 0);
  await b.fail();
  assert.equal(done.mock.calls.length, 1);
});

test("画面の保存がいっぱいで残せなくても、チップは消さない", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(local, "setItem").mockImplementation(() => {
    throw new Error("QuotaExceededError");
  });
  const files = draftFiles(chatComposerDraft(9));
  const up = manualUpload("a");
  files.add(up.file, up.upload);
  await up.finish();
  assert.deepEqual([look(files.list()), ids(chatComposerDraft(9))], [["a"], []]);
  vi.restoreAllMocks();
  files.clear();
});
