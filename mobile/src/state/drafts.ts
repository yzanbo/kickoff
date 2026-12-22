// 本体ごとの書きかけ（lib/drafts.ts）をアプリの中で 1 つずつ持ち、画面に配る。打つたびには書かず少し遅らせてまとめて保管庫へ書き、
// アプリが裏に回ったら（Android に終わらされる前に）すぐ書き出す。開き直したら保管庫から戻す
import { useEffect, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import * as SecureStore from "expo-secure-store";
import { createSignal } from "@shared/foundation/signal";
import { deleteHostDrafts, EMPTY_HOST_DRAFTS, readHostDrafts, writeHostDrafts, type HostDrafts } from "../lib/drafts";

/** 書いてから保管庫に書き出すまで待つ時間（打つたびに保管庫へ書かない） */
const WRITE_DELAY_MS = 800;

class DraftBook {
  private data: HostDrafts = EMPTY_HOST_DRAFTS;
  private loading: Promise<void> | null = null;
  /** 読み終わる前に書き換えたか（読んだ値で上書きしない） */
  private touched = false;
  private parts = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly changed = createSignal();

  constructor(private readonly hostId: string) {}

  /** 保管庫から読む（初めの 1 回だけ。読み終えたら済む） */
  load = (): Promise<void> =>
    (this.loading ??= readHostDrafts(SecureStore, this.hostId).then((stored) => {
      this.parts = Math.max(this.parts, stored.parts);
      if (this.touched) return;
      this.data = stored.drafts;
      this.changed.emit();
    }));

  get = (): HostDrafts => this.data;

  subscribe = (listener: () => void) => this.changed.subscribe(listener);

  update = (change: (d: HostDrafts) => HostDrafts) => {
    const next = change(this.data);
    if (next === this.data) return;
    this.data = next;
    this.touched = true;
    this.changed.emit();
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), WRITE_DELAY_MS);
  };

  /** 待っている書き出しをすぐ済ませる（裏に回ったとき） */
  async flush() {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = null;
    this.parts = await writeHostDrafts(SecureStore, this.hostId, this.data, this.parts);
  }

  /** 本体を外した: すべて消す */
  async clear() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.data = EMPTY_HOST_DRAFTS;
    this.changed.emit();
    await deleteHostDrafts(SecureStore, this.hostId);
  }
}

const books = new Map<string, DraftBook>();
let watchingAppState = false;

/** その本体の書きかけ（初めて使うときに作り、保管庫から読み始める） */
export function draftBook(hostId: string): DraftBook {
  let book = books.get(hostId);
  if (!book) {
    book = new DraftBook(hostId);
    books.set(hostId, book);
  }
  if (!watchingAppState) {
    watchingAppState = true;
    // 裏に回ったら、待っている書き出しをすぐ済ませる（そのまま終わらされても書きかけが戻るように）
    AppState.addEventListener("change", (state) => {
      if (state !== "active") for (const b of books.values()) void b.flush();
    });
  }
  void book.load();
  return book;
}

/** 本体を外したとき: その本体の書きかけを消す */
export const forgetHostDrafts = (hostId: string) => draftBook(hostId).clear();

/** その本体の書きかけを読み書きする（変わったら描き直す） */
export function useHostDrafts(hostId: string): readonly [HostDrafts, (change: (d: HostDrafts) => HostDrafts) => void] {
  const book = draftBook(hostId);
  const drafts = useSyncExternalStore(book.subscribe, book.get);
  useEffect(() => void book.load(), [book]);
  return [drafts, book.update];
}
