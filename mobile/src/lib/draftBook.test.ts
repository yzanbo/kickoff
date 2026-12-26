import assert from "node:assert/strict";
import { test } from "vitest";
import { createFakeScheduler } from "@shared/foundation/testing/fakeScheduler";
import { createDraftBook, DRAFT_RETRY_MS, DRAFT_WRITE_DELAY_MS } from "./draftBook";
import { EMPTY_HOST_DRAFTS, readHostDrafts, withChatText, withQuestion, writeHostDrafts, type HostDrafts } from "./drafts";
import type { SecretStore } from "./hosts";

const saved: HostDrafts = { chats: { "5": "書きかけの長い文" }, newChat: "新しいチャットの書きかけ", questions: {} };

// 読むのを止めておける保管庫
function slowStore() {
  const data = new Map<string, string>();
  let gate: Promise<void> | null = null;
  let open = () => {};
  let broken = false;
  let stuck = false;
  const store: SecretStore = {
    getItemAsync: async (k) => {
      await gate;
      if (broken) throw new Error("保管庫を読めません");
      return data.get(k) ?? null;
    },
    setItemAsync: async (k, v) => {
      if (stuck && k.endsWith(".0")) throw new Error("保管庫に書けません");
      data.set(k, v);
    },
    deleteItemAsync: async (k) => void data.delete(k),
  };
  return {
    store,
    data,
    hold: () => void (gate = new Promise((r) => (open = () => ((gate = null), r())))),
    release: () => open(),
    fail: (on: boolean) => void (broken = on),
    stick: (on: boolean) => void (stuck = on),
  };
}

async function setup(drafts: HostDrafts = saved) {
  const s = slowStore();
  await writeHostDrafts(s.store, "mac", drafts, 0);
  const clock = createFakeScheduler();
  return { ...s, clock, book: createDraftBook(s.store, "mac", clock), kept: async () => (await readHostDrafts(s.store, "mac")).drafts };
}

test("読み終える前に「答えた」の知らせが届いても、ほかの書きかけは残る", async () => {
  const { book, hold, release, clock, kept } = await setup();
  hold();
  const loading = book.load();
  book.update((d) => withQuestion(d, 9, "a1", null));
  release();
  await loading;
  clock.advance(DRAFT_WRITE_DELAY_MS);
  await book.flush();
  assert.deepEqual([book.get(), await kept()], [saved, saved]);
});

test("読み終える前に打った文は、すぐ見え、読み終えたあとも残る。裏に回ったら、読み終えてから書き出す", async () => {
  const { book, hold, release, kept } = await setup();
  hold();
  const loading = book.load();
  book.update((d) => withChatText(d, 7, "いま打った文"));
  assert.equal(book.get().chats["7"], "いま打った文");
  const flushed = book.flush();
  release();
  await Promise.all([loading, flushed]);
  const both = withChatText(saved, 7, "いま打った文");
  assert.deepEqual([book.get(), await kept()], [both, both]);
});

test("読んでいる間に本体を外したら、読み終えても戻らず、保管庫にも残らない", async () => {
  const { book, hold, release, data } = await setup();
  hold();
  const loading = book.load();
  const cleared = book.clear();
  release();
  await Promise.all([loading, cleared]);
  assert.deepEqual([book.get(), data.size], [EMPTY_HOST_DRAFTS, 0]);
});

test("書いている途中で本体を外しても、保管庫に残らない", async () => {
  const { book, data } = await setup();
  await book.load();
  book.update((d) => withChatText(d, 7, "あ".repeat(2000)));
  await Promise.all([book.flush(), book.clear()]);
  assert.equal(data.size, 0);
});

test("読めなかったら、保管してあるものを上書きせず、次に使うときに読み直す", async () => {
  const { book, fail, kept } = await setup();
  fail(true);
  await book.load();
  book.update((d) => withChatText(d, 7, "いま打った文"));
  await book.flush();
  fail(false);
  assert.deepEqual(await kept(), saved);
  await book.load();
  await book.flush();
  assert.deepEqual(await kept(), withChatText(saved, 7, "いま打った文"));
});

test("読み終える前に答えた質問の書きかけが保管してあれば、読み終えたあとに消す", async () => {
  const asked = withQuestion(saved, 9, "a1", { picked: { "どちら？": ["A"] }, other: {} });
  const { book, hold, release, kept } = await setup(asked);
  hold();
  const loading = book.load();
  book.update((d) => withQuestion(d, 9, "a1", null));
  release();
  await loading;
  await book.flush();
  assert.deepEqual([book.get(), await kept()], [saved, saved]);
});

test("書き出しに失敗したら、少しあとにもう一度書く", async () => {
  const { book, stick, clock, kept } = await setup();
  await book.load();
  book.update((d) => withChatText(d, 7, "いま打った文"));
  stick(true);
  await book.flush();
  stick(false);
  clock.advance(DRAFT_RETRY_MS);
  await book.flush();
  assert.deepEqual(await kept(), withChatText(saved, 7, "いま打った文"));
});
