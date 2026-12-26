// 書きかけ（チャット欄・新しいチャット・質問の「その他」と選んだ選択肢）の形・片付け・保管庫への読み書き（純粋。React を読まない）。
// 本体ごとに 1 つの JSON にまとめ、端末の保管庫（SecureStore）に置く。パソコンの下書きとは同期しない（端末ごと）
import { isRecord, keepKeys, parseRecord } from "@shared/foundation/record";
import type { SecretStore } from "./hosts";

/** 質問のカードの書きかけ（鍵は質問の文。picked = 選んだ選択肢・other = 「その他」に書いた文） */
export interface QuestionDraft {
  picked: Record<string, string[]>;
  other: Record<string, string>;
}

/** 1 つの本体の書きかけ（chats = チャットの ID → チャット欄の文・newChat = 新しいチャットの最初の指示・questions = チャットの ID → 承認の ID → 質問の書きかけ） */
export interface HostDrafts {
  chats: Record<string, string>;
  newChat: string;
  questions: Record<string, Record<string, QuestionDraft>>;
}

export const EMPTY_HOST_DRAFTS: HostDrafts = Object.freeze({ chats: {}, newChat: "", questions: {} }) as HostDrafts;

const strings = (v: unknown): Record<string, string> => (isRecord(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === "string" && e[1] !== "")) : {});

function parseQuestion(v: unknown): QuestionDraft | null {
  if (!isRecord(v)) return null;
  const picked = parseRecord(v.picked, (labels) => (Array.isArray(labels) ? labels.filter((l): l is string => typeof l === "string") : null)) ?? {};
  return { picked, other: strings(v.other) };
}

/** 保管庫から読んだ書きかけ（読めない・形の合わない部分は捨て、ないものは空） */
export function parseHostDrafts(raw: string | null): HostDrafts {
  if (!raw) return EMPTY_HOST_DRAFTS;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return EMPTY_HOST_DRAFTS;
  }
  if (!isRecord(v)) return EMPTY_HOST_DRAFTS;
  // チャットの ID → 承認の ID → 質問の書きかけ（読める質問のないチャットは捨てる）
  const questions =
    parseRecord(v.questions, (byApproval) => {
      const list = parseRecord(byApproval, parseQuestion);
      return list && Object.keys(list).length > 0 ? list : null;
    }) ?? {};
  return { chats: strings(v.chats), newChat: typeof v.newChat === "string" ? v.newChat : "", questions };
}

/** チャット欄の文を変える（空なら消す） */
export function withChatText(d: HostDrafts, chatId: number, text: string): HostDrafts {
  const { [String(chatId)]: _old, ...rest } = d.chats;
  return { ...d, chats: text ? { ...rest, [String(chatId)]: text } : rest };
}

const isBlankQuestion = (q: QuestionDraft) => Object.values(q.picked).every((l) => l.length === 0) && Object.values(q.other).every((t) => t === "");

/** 質問の書きかけを変える（null・何も選んでいない・書いていないなら消す。変わらなければ同じもの） */
export function withQuestion(d: HostDrafts, chatId: number, approvalId: string, q: QuestionDraft | null): HostDrafts {
  const key = String(chatId);
  const kept = q && !isBlankQuestion(q) ? q : null;
  if (!kept && !d.questions[key]?.[approvalId]) return d;
  const { [approvalId]: _old, ...others } = d.questions[key] ?? {};
  const byApproval = kept ? { ...others, [approvalId]: kept } : others;
  const { [key]: _chat, ...restChats } = d.questions;
  return { ...d, questions: Object.keys(byApproval).length > 0 ? { ...restChats, [key]: byApproval } : restChats };
}

/** そのチャットの回答待ちの一覧（pending = 承認の ID）にない質問の書きかけを消す（答えた・時間切れ・本体を開き直した。変わらなければ同じもの） */
export function pruneQuestions(d: HostDrafts, chatId: number, pending: ReadonlySet<string>): HostDrafts {
  const key = String(chatId);
  const byApproval = d.questions[key];
  if (!byApproval) return d;
  const kept = keepKeys(byApproval, pending);
  if (kept === byApproval) return d;
  const { [key]: _old, ...rest } = d.questions;
  return { ...d, questions: Object.keys(kept).length > 0 ? { ...rest, [key]: kept } : rest };
}

/** チャットを消したとき: そのチャットの書きかけ（チャット欄・質問）を消す */
export function forgetChat(d: HostDrafts, chatId: number): HostDrafts {
  const key = String(chatId);
  if (!(key in d.chats) && !(key in d.questions)) return d;
  const { [key]: _text, ...chats } = d.chats;
  const { [key]: _questions, ...questions } = d.questions;
  return { ...d, chats, questions };
}

/** 始まらずに消えたチャット: チャット欄の書きかけを「新しいチャット」の欄へ移す（もう書きかけがあれば、空行を挟んで後ろに足す） */
export function moveToNewChat(d: HostDrafts, chatId: number): HostDrafts {
  const text = d.chats[String(chatId)] ?? "";
  const rest = forgetChat(d, chatId);
  if (text.trim() === "") return rest;
  return { ...rest, newChat: d.newChat.trim() === "" ? text : `${d.newChat.trimEnd()}\n\n${text}` };
}

/** 新しいチャットを始めた: 送った文だけを外す（送っている間に、始まらずに消えたチャットの書きかけが後ろへ移ってくることがある）。書き足した・書き直した文は、送ったものと違うので残す */
export function withoutSent(d: HostDrafts, sent: string): HostDrafts {
  const head = sent.trimEnd();
  const rest = d.newChat.slice(head.length);
  return d.newChat.startsWith(head) && /^(\s|$)/.test(rest) ? { ...d, newChat: rest.trimStart() } : d;
}

/**
 * 消えたチャットの書きかけを片付ける: 始まらずに消えたもの（作業場所の用意の間に取りやめた新しいチャット）と、本体にもう記録がなく見分けられないものは「新しいチャット」の欄へ移し、ほかは消す。
 * 書きかけがなければ聞かない。unstarted（本体に聞く）が失敗したら投げて、書きかけを残す（次につながったときに片付ける）
 */
export async function settleDeletedChats(book: { get(): HostDrafts; update(change: (d: HostDrafts) => HostDrafts): void }, ids: readonly number[], unstarted: (ids: readonly number[]) => Promise<readonly number[]>): Promise<void> {
  const drafted = new Set(draftedChatIds(book.get()));
  const gone = ids.filter((id) => drafted.has(id));
  if (gone.length === 0) return;
  const back = new Set(await unstarted(gone));
  book.update((d) => gone.reduce((now, id) => (back.has(id) ? moveToNewChat(now, id) : forgetChat(now, id)), d));
}

/** 書きかけの残っているチャット（チャット欄・質問） */
export const draftedChatIds = (d: HostDrafts): number[] => [...new Set([...Object.keys(d.chats), ...Object.keys(d.questions)])].map(Number);

/** 保管庫の 1 つの値に入れる文字の数（SecureStore は 1 つの値が 2048 バイトまで。日本語は 1 文字 3 バイトなので 600 文字ずつに分ける） */
export const CHUNK_CHARS = 600;

/** 文字を決まった数ずつに分ける（サロゲートペアの途中で切らない） */
export function chunkText(text: string, size = CHUNK_CHARS): string[] {
  const out: string[] = [];
  let at = 0;
  while (at < text.length) {
    let end = Math.min(at + size, text.length);
    const code = text.charCodeAt(end - 1);
    if (end < text.length && code >= 0xd800 && code <= 0xdbff) end -= 1;
    out.push(text.slice(at, end));
    at = end;
  }
  return out;
}

/** 本体の書きかけの保管庫のキー（キーに使えるのは英数字と . - _ だけ） */
const draftsKey = (hostId: string) => `kickoff.drafts.${hostId.replace(/[^A-Za-z0-9._-]/g, "_")}`;
const countKey = (hostId: string) => `${draftsKey(hostId)}.n`;
const partKey = (hostId: string, i: number) => `${draftsKey(hostId)}.${i}`;

/** 本体の書きかけを読む（分けて置いた値をつなぐ。読めなければ空）。parts は置いてあった値の数（次に書くとき、減った分を消す） */
export async function readHostDrafts(store: SecretStore, hostId: string): Promise<{ drafts: HostDrafts; parts: number }> {
  const count = Number(await store.getItemAsync(countKey(hostId)));
  if (!Number.isInteger(count) || count <= 0) return { drafts: EMPTY_HOST_DRAFTS, parts: 0 };
  const parts = await Promise.all(Array.from({ length: count }, (_, i) => store.getItemAsync(partKey(hostId, i))));
  if (parts.some((p) => p === null)) return { drafts: EMPTY_HOST_DRAFTS, parts: count };
  return { drafts: parseHostDrafts(parts.join("")), parts: count };
}

/** 本体の書きかけを書く（分けて置き、前より減った分の値は消す。空なら全部消す） */
export async function writeHostDrafts(store: SecretStore, hostId: string, drafts: HostDrafts, previousCount: number): Promise<number> {
  const empty = Object.keys(drafts.chats).length === 0 && drafts.newChat === "" && Object.keys(drafts.questions).length === 0;
  const parts = empty ? [] : chunkText(JSON.stringify(drafts));
  // 数を先に 0 にしてから書き、最後に数を書く（途中で終わらされても、半端につないだ値を読まない）
  await store.setItemAsync(countKey(hostId), "0");
  for (const [i, part] of parts.entries()) await store.setItemAsync(partKey(hostId, i), part);
  for (let i = parts.length; i < previousCount; i++) await store.deleteItemAsync(partKey(hostId, i));
  if (parts.length === 0) await store.deleteItemAsync(countKey(hostId));
  else await store.setItemAsync(countKey(hostId), String(parts.length));
  return parts.length;
}

/** 本体を外したとき: 書きかけをすべて消す */
export async function deleteHostDrafts(store: SecretStore, hostId: string): Promise<void> {
  const count = Number(await store.getItemAsync(countKey(hostId)));
  await store.deleteItemAsync(countKey(hostId));
  for (let i = 0; i < (Number.isInteger(count) ? count : 0); i++) await store.deleteItemAsync(partKey(hostId, i));
}
