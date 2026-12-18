// 入力欄の要約の店（欄ごと。鍵は書きかけの残す先の名前。パソコンは ComposerDraft.id・スマホは本体とチャット）。待ち・届いた答え・案・失敗を、
// 画面を開いている間だけ持つ（保存しない）。案は書きかけと一緒に生きる: 書きかけの店が「消した」「移した」と知らせたら消す・移す。利用者が文を空にしただけでは消さない。
// パソコン（composer/ui/summary）とスマホ（mobile/src/chat/summary）が同じ店の作りを使う
import type { AskPick } from "@shared/ai/askPick";
import { createSignal } from "@shared/foundation/signal";
import type { ArrivalAction } from "./draftSummaryFlow";

/** 頼んだ時のこと（作り直すときも同じ範囲・選び方・指示で頼む） */
export interface SummaryRequest {
  /** 頼んだ時の範囲の位置と文 */
  source: { start: number; text: string };
  /** 選んだ AI・モデル・深さ（null = 本体。欄の AI の軽いモデル） */
  pick: AskPick | null;
  /** 「要約の指示」（null = なし） */
  instruction: string | null;
}

export type SummaryEntry =
  | { phase: "waiting"; seq: number; request: SummaryRequest }
  /** 届いたが、変換が終わるのを待って決め直す（受け手がいなくなったら案にする） */
  | { phase: "arrived"; seq: number; request: SummaryRequest; summary: string }
  /** 案（edited は案の欄で直した文。changed は届いた時に頼んだ文が変わっていた） */
  | { phase: "ready"; seq: number; request: SummaryRequest; summary: string; edited: string | null; changed: boolean }
  | { phase: "failed"; seq: number; request: SummaryRequest; message: string };

/** 届いた答えをどうするか決める受け手（描かれている入力欄が登録する。apply なら受け手が入れ終えている） */
export type SummaryReceiver = (request: SummaryRequest, summary: string) => ArrivalAction;

/** 店に持つ欄の数の上限（書きかけの知らせが漏れても増え続けないよう、超えたら古いものから消す） */
export const SUMMARY_STORE_LIMIT = 20;

type Entries = ReadonlyMap<string, SummaryEntry>;

/** 書きかけの店の知らせ（消した・移した。鍵は店の鍵と同じ） */
export type SummaryDraftEvent = { gone: string } | { moved: readonly [from: string, to: string] };

/** いまの中身と、変わった知らせ（画面は useSyncExternalStore などで読む。set は店の中だけが使う） */
export interface SummaryCell {
  get(): Entries;
  set(fn: (prev: Entries) => Entries): void;
  subscribe(listener: () => void): () => void;
}

function createEntriesCell(): SummaryCell {
  let value: Entries = new Map();
  const changed = createSignal();
  return {
    get: () => value,
    set: (fn) => {
      const next = fn(value);
      if (next === value) return;
      value = next;
      changed.emit();
    },
    subscribe: (listener) => changed.subscribe(listener),
  };
}

export interface SummaryStore {
  readonly cell: SummaryCell;
  /** 頼んだ（同じ欄の前の頼みは捨てる）。返す seq で答えを合わせる */
  start(id: string, request: SummaryRequest): number;
  /** 答えが届いた（古い頼み・消えた欄の答えは捨てる。待つ間に書きかけが移っていれば移った先の欄）。受け手がいればその場で 1 回だけ決め、いなければ案にする */
  arrive(seq: number, summary: string): void;
  /** 失敗した（古い頼みの失敗は捨てる） */
  fail(seq: number, message: string): void;
  /** 変換が終わったなど、待っていた答えを受け手に決め直させる */
  settle(id: string): void;
  /** 届いた答えを決める受け手を登録する（やめるときは返り値を呼ぶ。決めずに待っていた答えは案にする） */
  receive(id: string, receiver: SummaryReceiver): () => void;
  /** 案の欄で直した */
  edit(id: string, text: string): void;
  /** 案の文が変わったと添える（置き換えようとしたら頼んだ文がなかった） */
  markChanged(id: string): void;
  /** 消す（置き換えた・やめた・送った） */
  remove(id: string): void;
  /** 書きかけの知らせを当てる（消した → 消す・移した → 移す） */
  apply(event: SummaryDraftEvent): void;
}

export function createSummaryStore(): SummaryStore {
  const cell = createEntriesCell();
  const receivers = new Map<string, SummaryReceiver>();
  let seq = 0;

  const update = (fn: (next: Map<string, SummaryEntry>) => void) =>
    cell.set((prev) => {
      const next = new Map(prev);
      fn(next);
      return next;
    });
  /** 新しい中身を入れる（同じ鍵も入れ直して新しい側に並べ、上限を超えたら古いものから消す） */
  const put = (id: string, entry: SummaryEntry) =>
    update((next) => {
      next.delete(id);
      next.set(id, entry);
      for (const old of next.keys()) {
        if (next.size <= SUMMARY_STORE_LIMIT) break;
        next.delete(old);
      }
    });
  const remove = (id: string) => {
    if (cell.get().has(id)) update((next) => void next.delete(id));
  };
  /** 待っていた答えを決める（受け手がいなければ案にする） */
  const decide = (id: string) => {
    const entry = cell.get().get(id);
    if (entry?.phase !== "arrived") return;
    const receiver = receivers.get(id);
    const action = receiver ? receiver(entry.request, entry.summary) : "propose";
    if (action === "wait") return;
    if (action === "apply") return remove(id);
    put(id, { phase: "ready", seq: entry.seq, request: entry.request, summary: entry.summary, edited: null, changed: action === "propose_changed" });
  };
  /** その頼みを待っている欄（鍵では探さない。待つ間に書きかけが移ると鍵が変わるため） */
  const waitingOf = (expected: number) => [...cell.get()].find(([, e]) => e.phase === "waiting" && e.seq === expected) ?? null;

  return {
    cell,
    start: (id, request) => {
      put(id, { phase: "waiting", seq: ++seq, request });
      return seq;
    },
    arrive: (expected, summary) => {
      const found = waitingOf(expected);
      if (!found) return;
      const [id, entry] = found;
      put(id, { phase: "arrived", seq: entry.seq, request: entry.request, summary });
      decide(id);
    },
    fail: (expected, message) => {
      const found = waitingOf(expected);
      if (found) put(found[0], { phase: "failed", seq: found[1].seq, request: found[1].request, message });
    },
    settle: decide,
    receive: (id, receiver) => {
      receivers.set(id, receiver);
      return () => {
        if (receivers.get(id) !== receiver) return;
        receivers.delete(id);
        // 決めずに待っていた答えは、受け手がいなくなったら案にする（勝手に置き換えない）
        decide(id);
      };
    },
    edit: (id, text) => {
      const entry = cell.get().get(id);
      if (entry?.phase === "ready") update((next) => void next.set(id, { ...entry, edited: text }));
    },
    markChanged: (id) => {
      const entry = cell.get().get(id);
      if (entry?.phase === "ready" && !entry.changed) update((next) => void next.set(id, { ...entry, changed: true }));
    },
    remove,
    apply: (event) => {
      if ("gone" in event) return remove(event.gone);
      const [from, to] = event.moved;
      const entry = cell.get().get(from);
      if (!entry) return;
      update((next) => void next.delete(from));
      put(to, entry);
    },
  };
}
