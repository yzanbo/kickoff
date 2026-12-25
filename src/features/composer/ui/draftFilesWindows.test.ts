// 新しいチャットの下書きの添付を、2 つのウィンドウから見たとき（アップロードしているウィンドウと、名前だけを見るウィンドウ）
import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { makeAttachment } from "@shared/chat/testing";
import type { Attachment } from "@shared/chat/types";
import { MAIN_WINDOW_ID } from "@/foundation/ui/navigation/windowId";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { draftMoved, memoryDraft } from "./composerDraft";
import { chipOf, draftFiles, hasUploading, type PendingFile } from "./draftFiles";
import { createNewChatDraft, cutUploads, cutWaiting, discardNewChatDraft, isBlankDraft, newChatComposerDraft, newChatDraft } from "./newChatDrafts";

const { local } = installMemoryStorage();

const settled = () => new Promise<void>((done) => setImmediate(done));
const look = (files: readonly PendingFile[]) => files.map((f) => f.attachment?.id ?? f.error ?? `途中:${f.file.name}`);

let seq = 0;
/** 始めたウィンドウ（here）でアップロードの途中の下書きと、それを見るほかのウィンドウ（there。並びはウィンドウごとなので、同じ店を指す別の下書きから作る） */
function twoWindows() {
  const key = `new:w${++seq}`;
  createNewChatDraft(key, { projectId: 1 });
  const { promise, resolve, reject } = Promise.withResolvers<Attachment>();
  const here = draftFiles(newChatComposerDraft(key));
  const there = draftFiles({ ...newChatComposerDraft(key) });
  here.add(new File(["x"], "図.png", { type: "image/png" }), () => promise);
  return { key, here, there, finish: () => (resolve(makeAttachment("図")), settled()), fail: () => (reject(new Error("送れません")), settled()) };
}

test("途中の添付は、ほかのウィンドウにも途中と見え、終わった・失敗したことも伝わる。空の下書きとは数えない", async () => {
  const ok = twoWindows();
  assert.deepEqual([look(ok.there.list()), hasUploading(ok.there.list()), isBlankDraft(newChatDraft(ok.key)!)], [["途中:図.png"], true, false]);
  assert.equal(ok.there.list(), ok.there.list());
  await ok.finish();
  assert.deepEqual([look(ok.there.list()), look(ok.here.list()), newChatDraft(ok.key)?.waiting], [["図"], ["図"], undefined]);

  const bad = twoWindows();
  await bad.fail();
  assert.deepEqual([look(bad.there.list()), hasUploading(bad.there.list()), isBlankDraft(newChatDraft(bad.key)!)], [["送れません"], false, false]);
});

test("ほかのウィンドウでも、途中・失敗した添付の大きさは選んだファイルのもの。終わったら保存した添付を出す", async () => {
  const chips = ({ there }: ReturnType<typeof twoWindows>) => there.list().map(chipOf);
  const bad = twoWindows();
  assert.deepEqual(chips(bad), [{ name: "図.png", mime: "image/png", size: 1 }]);
  await bad.fail();
  assert.deepEqual(chips(bad), [{ name: "図.png", mime: "image/png", size: 1 }]);
  const ok = twoWindows();
  await ok.finish();
  assert.deepEqual(chips(ok), [makeAttachment("図")]);
});

test("終わった添付を足すのと、待っている印を外すのは 1 回で書く（間に読んでも、添付なしで送れる形にならない）", async () => {
  const { key, finish } = twoWindows();
  const seen: unknown[] = [];
  const off = newChatComposerDraft(key).subscribe(() => {
    const { attachments, waiting } = newChatComposerDraft(key).read();
    seen.push([attachments.length, waiting?.length]);
  });
  await finish();
  off();
  assert.deepEqual(seen, [[1, 0]]);
});

test("ほかのウィンドウで外した・下書きごと消した添付は、終わっても入らず、待つのもやめる", async () => {
  const removed = twoWindows();
  const waited = vi.fn();
  void removed.here.uploaded().then(waited);
  removed.there.remove(removed.there.list()[0]!.key);
  await settled();
  assert.deepEqual([removed.here.list(), waited.mock.calls.length], [[], 1]);
  await removed.finish();
  assert.deepEqual([removed.here.list(), newChatDraft(removed.key)?.attachments], [[], undefined]);

  const gone = twoWindows();
  discardNewChatDraft(gone.key);
  await gone.finish();
  assert.deepEqual([gone.here.list(), newChatDraft(gone.key)], [[], undefined]);
});

test("ほかのウィンドウが自分の添付を足しても、途中のものはどちらにも残る", async () => {
  const { there, here, finish } = twoWindows();
  there.add(new File([], "表.csv"), async () => makeAttachment("表"));
  assert.deepEqual([look(here.list()), look(there.list())].map((names) => names.sort()), [
    ["途中:図.png", "途中:表.csv"].sort(),
    ["途中:図.png", "途中:表.csv"].sort(),
  ]);
  await settled();
  await finish();
  assert.deepEqual([look(here.list()), look(there.list())].map((names) => names.sort()), [["図", "表"].sort(), ["図", "表"].sort()]);
});

test("自分のアップロードがなくなるのを待つ側は、ほかのウィンドウの分は待たない", async () => {
  const { there } = twoWindows();
  await there.uploaded();
  assert.equal(hasUploading(there.list()), true);
});

test("アップロードしていたウィンドウがなくなったら失敗にする。まだ動いていて終わったら、添付に入れる", async () => {
  const { there, finish, key } = twoWindows();
  cutUploads(({ window }) => window !== MAIN_WINDOW_ID);
  assert.deepEqual(look(there.list()), ["途中:図.png"]);
  cutUploads(({ window }) => window === MAIN_WINDOW_ID);
  assert.deepEqual([hasUploading(there.list()), look(there.list())], [false, ["アップロードが途中で切れました。もう一度付けてください"]]);
  await finish();
  assert.deepEqual([look(there.list()), newChatDraft(key)?.waiting], [["図"], undefined]);
});

test("別の下書きへ移すと、このウィンドウの途中の添付は印ごと付いていく。印を持たない残す先へも移せる", async () => {
  const { key, finish } = twoWindows();
  const to = `${key}:to`;
  createNewChatDraft(to, { projectId: 1 });
  draftMoved(newChatComposerDraft(key), newChatComposerDraft(to));
  assert.deepEqual([newChatDraft(key)?.waiting, newChatDraft(to)?.waiting?.map((w) => w.name)], [undefined, ["図.png"]]);
  const plain = memoryDraft();
  draftMoved(newChatComposerDraft(to), plain);
  await finish();
  assert.deepEqual([newChatDraft(to)?.waiting, plain.read().attachments.map((a) => a.id)], [undefined, ["図"]]);
});

test("ほかのウィンドウの途中の添付の印は、自分の添付を足しても書いてあったまま（大きさも、始めたウィンドウも）", () => {
  const { key, there } = twoWindows();
  const before = newChatDraft(key)!.waiting![0]!;
  there.add(new File([], "表.csv"), () => new Promise(() => {}));
  assert.deepEqual([before.size, newChatDraft(key)!.waiting!.find((w) => w.key === before.key)], [1, before]);
});

test("保存がいっぱいで印を残せなかった途中の添付は、そのあとほかのウィンドウが添付を足しても、外したことにしない", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  onTestFinished(() => void vi.restoreAllMocks());
  const key = `new:w${++seq}`;
  createNewChatDraft(key, { projectId: 1 });
  vi.spyOn(local, "setItem").mockImplementation(() => {
    throw new Error("QuotaExceededError");
  });
  const here = draftFiles(newChatComposerDraft(key));
  here.add(new File(["x"], "図.png"), () => new Promise(() => {}));
  assert.deepEqual([look(here.list()), newChatDraft(key)?.waiting], [["途中:図.png"], undefined]);
  vi.restoreAllMocks();
  draftFiles({ ...newChatComposerDraft(key) }).add(new File([], "表.csv"), () => new Promise(() => {}));
  assert.deepEqual(look(here.list()).sort(), ["途中:図.png", "途中:表.csv"].sort());
});

test("アップロードが続いていないものを失敗にするとき、もう失敗しているものの理由は変えない", () => {
  const file = { key: "a", name: "図.png", mime: "image/png", size: 1, window: "w" };
  const [failed, cut] = cutWaiting([{ ...file, error: "大きすぎます" }, file], () => true);
  assert.deepEqual([failed?.error, cut?.error], ["大きすぎます", "アップロードが途中で切れました。もう一度付けてください"]);
});
