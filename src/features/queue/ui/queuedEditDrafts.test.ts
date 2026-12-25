import assert from "node:assert/strict";
import { test } from "vitest";
import { makeAttachment, makeQueuedMessage } from "@shared/chat/testing";
import type { Attachment } from "@shared/chat/types";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { draftFiles } from "@/features/composer/ui";
import { openEdits, queuedFilesDraft, writeQueuedEdits } from "./queuedEditDrafts";
import { storage } from "./storage";
import { NO_QUEUED_EDITS } from "./storedQueuedEdits";

installMemoryStorage();

const setting = storage.settings.queuedEdits(1);
let round = 0;
const blank = () => ({ text: "文", attachments: [], added: [], opened: String(++round) });
const open = (id: string) => writeQueuedEdits(1, (prev) => ({ ...prev, [id]: blank() }));
const close = (id: string) => writeQueuedEdits(1, ({ [id]: _, ...rest }) => rest);
const filesOf = (id: string) => draftFiles(queuedFilesDraft(1, id, readSetting(setting)[id]?.opened ?? ""));
const chips = (id: string) => filesOf(id).list().map((f) => f.attachment?.id ?? f.error ?? "途中");
/** 手で終わらせるアップロードを始める */
function upload(id: string) {
  const { promise, resolve, reject } = Promise.withResolvers<Attachment>();
  filesOf(id).add(new File([], "図.png"), () => promise);
  const settled = () => new Promise<void>((done) => setImmediate(done));
  return { finish: () => (resolve(makeAttachment("図")), settled()), fail: () => (reject(new Error("送れません")), settled()) };
}

test("書き直しをやめたら、アップロードの途中・失敗の添付も捨てる（もう一度書き直しても戻らない）。ほかの指示の書き直しの分は残す", async () => {
  ["a", "b", "c"].forEach(open);
  const [a, b, c] = ["a", "b", "c"].map(upload) as [ReturnType<typeof upload>, ReturnType<typeof upload>, ReturnType<typeof upload>];
  await b.fail();
  assert.deepEqual(chips("b"), ["送れません"]);
  const before = filesOf("b");
  close("a");
  close("b");
  // 閉じた欄の並びも空にする（失敗した添付のファイルを持ち続けない）
  assert.deepEqual(before.list(), []);
  open("a");
  open("b");
  await a.finish();
  await c.finish();
  assert.deepEqual([chips("a"), chips("b"), chips("c")], [[], [], ["図"]]);
});

// どこで閉じ、どこで開き直し、アップロードがいつ・どう終わっても、前の欄の添付は開き直した欄に出ない。
// ほかのウィンドウの書き換えは、このウィンドウの後始末を通らないので、設定へ直に書く
const CLOSE = { ここ: () => close("e"), ほか: () => void writeSetting(setting, NO_QUEUED_EDITS) };
const REOPEN = { ここ: () => open("e"), ほか: () => void writeSetting(setting, { e: blank() }) };
const WHERE = ["ここ", "ほか"] as const;
const cases = WHERE.flatMap((by) => WHERE.flatMap((again) => (["finish", "fail"] as const).flatMap((end) => (["閉じる前", "開き直す前", "開き直したあと"] as const).map((when) => ({ by, again, end, when })))));

test.each(cases)("閉じた書き直しを開き直しても、前の添付は戻らない: 閉じるのは $by / 開き直すのは $again / $end / $when", async ({ by, again, end, when }) => {
  open("e");
  const file = upload("e");
  if (when === "閉じる前") await file[end]();
  CLOSE[by]();
  if (when === "開き直す前") await file[end]();
  REOPEN[again]();
  assert.deepEqual(chips("e"), []);
  if (when === "開き直したあと") await file[end]();
  assert.deepEqual([chips("e"), readSetting(setting).e?.added], [[], []]);
});

test("書き直す欄は、開くたびに別の印になる（前に開いた欄の途中の添付が入らない）。もう開いている欄は、書いた文も印も変えない", () => {
  const [a, b] = [makeQueuedMessage("a"), makeQueuedMessage("b")];
  const first = openEdits({}, [a]);
  assert.notEqual(openEdits({}, [a]).a?.opened, first.a?.opened);
  const writing = { a: { ...first.a!, text: "直した" } };
  const both = openEdits(writing, [a, b]);
  assert.deepEqual([both.a, both.b?.text, both.b?.opened === both.a?.opened], [writing.a, b.text, false]);
});

test("残しておいた書き直しを開いたときも、文だけを直したときも、もう残してある添付は消さない", () => {
  const f = { text: "文", attachments: [], added: [makeAttachment("図")], opened: "前" };
  writeQueuedEdits(1, () => ({ f }));
  assert.deepEqual(chips("f"), ["図"]);
  writeQueuedEdits(1, (prev) => ({ ...prev, f: { ...f, text: "直した" } }));
  assert.deepEqual(chips("f"), ["図"]);
});
