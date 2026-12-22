import assert from "node:assert/strict";
import { test } from "vitest";
import type { SecretStore } from "./hosts";
import { chunkText, deleteHostDrafts, draftedChatIds, EMPTY_HOST_DRAFTS, forgetChat, parseHostDrafts, pruneQuestions, readHostDrafts, withChatText, withQuestion, writeHostDrafts } from "./drafts";

function memoryStore(): SecretStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItemAsync: async (k) => data.get(k) ?? null,
    setItemAsync: async (k, v) => void data.set(k, v),
    deleteItemAsync: async (k) => void data.delete(k),
  };
}

const q = { picked: { "どちら？": ["A"] }, other: { "なぜ？": "急ぐため" } };

test("書きかけ: チャット欄の文と質問を変え、空にしたら消す", () => {
  let d = withChatText(EMPTY_HOST_DRAFTS, 3, "書きかけ");
  assert.deepEqual(d.chats, { "3": "書きかけ" });
  d = withQuestion(d, 3, "a1", q);
  assert.deepEqual(d.questions, { "3": { a1: q } });
  assert.deepEqual(withChatText(d, 3, "").chats, {});
  assert.deepEqual(withQuestion(d, 3, "a1", { picked: { "どちら？": [] }, other: { "なぜ？": "" } }).questions, {});
});

test("draftedChatIds: チャット欄か質問の書きかけのあるチャットを 1 つずつ", () => {
  const d = withQuestion(withQuestion(withChatText(EMPTY_HOST_DRAFTS, 3, "x"), 3, "a1", q), 5, "a2", q);
  assert.deepEqual(draftedChatIds(d), [3, 5]);
});

test("pruneQuestions・forgetChat: 回答待ちにない質問・消したチャットの書きかけを消し、変わらなければ同じもの", () => {
  const d = withQuestion(withQuestion(withChatText(EMPTY_HOST_DRAFTS, 3, "x"), 3, "a1", q), 3, "a2", q);
  assert.equal(pruneQuestions(d, 3, new Set(["a1", "a2"])), d);
  assert.deepEqual(Object.keys(pruneQuestions(d, 3, new Set(["a2"])).questions["3"] ?? {}), ["a2"]);
  assert.deepEqual(pruneQuestions(d, 3, new Set()).questions, {});
  assert.equal(pruneQuestions(d, 4, new Set()), d);
  const gone = forgetChat(d, 3);
  assert.deepEqual([gone.chats, gone.questions], [{}, {}]);
  assert.equal(forgetChat(d, 9), d);
});

test("parseHostDrafts: 読めない・形の合わない部分は捨てる", () => {
  assert.equal(parseHostDrafts("{"), EMPTY_HOST_DRAFTS);
  assert.equal(parseHostDrafts(null), EMPTY_HOST_DRAFTS);
  assert.deepEqual(parseHostDrafts(JSON.stringify({ chats: { "1": "a", "2": 3, "4": "" }, newChat: 5, questions: { "1": { a1: { picked: { x: ["A", 1] }, other: { y: "b" } }, a2: null }, "2": "x" } })), {
    chats: { "1": "a" },
    newChat: "",
    questions: { "1": { a1: { picked: { x: ["A"] }, other: { y: "b" } } } },
  });
});

test("chunkText: 決まった数ずつに分け、サロゲートペアの途中で切らない", () => {
  assert.deepEqual(chunkText("abcde", 2), ["ab", "cd", "e"]);
  assert.deepEqual(chunkText("a😀b", 2), ["a", "😀", "b"]);
  assert.deepEqual(chunkText("", 2), []);
});

test("保管庫: 長い書きかけは分けて置いてつなぎ直し、短くなったら余った値を消し、外したら全部消す", async () => {
  const store = memoryStore();
  const long = withChatText(EMPTY_HOST_DRAFTS, 1, "あ".repeat(2000));
  const parts = await writeHostDrafts(store, "mac:1", long, 0);
  assert.ok(parts > 1);
  assert.deepEqual(await readHostDrafts(store, "mac:1"), { drafts: long, parts });
  const short = withChatText(EMPTY_HOST_DRAFTS, 1, "短い");
  assert.equal(await writeHostDrafts(store, "mac:1", short, parts), 1);
  assert.equal(store.data.size, 2);
  assert.equal(await writeHostDrafts(store, "mac:1", EMPTY_HOST_DRAFTS, 1), 0);
  assert.equal(store.data.size, 0);
  await writeHostDrafts(store, "mac:1", long, 0);
  await deleteHostDrafts(store, "mac:1");
  assert.equal(store.data.size, 0);
});
