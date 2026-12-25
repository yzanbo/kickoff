import assert from "node:assert/strict";
import { test } from "vitest";
import type { SecretStore } from "./hosts";
import { chunkText, deleteHostDrafts, draftedChatIds, EMPTY_HOST_DRAFTS, forgetChat, parseHostDrafts, pruneQuestions, readHostDrafts, settleDeletedChats, type HostDrafts, withChatText, withoutSent, withQuestion, writeHostDrafts } from "./drafts";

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

test("settleDeletedChats: 始まらずに消えたチャットの書きかけは「新しいチャット」の欄の後ろへ移し、ほかは消す。聞けなければ残す", async () => {
  const bookOf = (first: HostDrafts) => {
    let data = first;
    return { get: () => data, update: (change: (d: HostDrafts) => HostDrafts) => void (data = change(data)) };
  };
  const book = bookOf(withQuestion(withChatText(withChatText(EMPTY_HOST_DRAFTS, 3, "テストも足して"), 4, "消える"), 3, "a1", q));
  const asked: (readonly number[])[] = [];
  const unstarted = async (ids: readonly number[]) => (asked.push(ids), [3]);
  await assert.rejects(settleDeletedChats(book, [3], () => Promise.reject(new Error("切れました"))));
  assert.equal(book.get().chats["3"], "テストも足して");
  await settleDeletedChats(book, [3, 4, 5], unstarted);
  assert.deepEqual([book.get(), asked], [{ chats: {}, newChat: "テストも足して", questions: {} }, [[3, 4]]]);
  // もう書きかけがあれば、消さずに後ろへ足す。書きかけのないチャットのことは聞かない
  book.update((d) => withChatText(d, 3, "表にも"));
  await settleDeletedChats(book, [3], unstarted);
  await settleDeletedChats(book, [3], unstarted);
  assert.deepEqual([book.get().newChat, asked.length], ["テストも足して\n\n表にも", 2]);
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

test("withoutSent: 送った文だけを外し、送っている間に移ってきた書きかけは残す。書き換わっていれば触らない", () => {
  const left = (newChat: string, sent = "作って") => withoutSent({ ...EMPTY_HOST_DRAFTS, newChat }, sent).newChat;
  assert.deepEqual([left("作って"), left("作って\n\nテストも足して"), left("作って\n", "作って\n"), left("書き直した"), left("作ってみて"), left("直して"), left("直して\n\n続き")], ["", "テストも足して", "", "書き直した", "作ってみて", "直して", "直して\n\n続き"]);
});
