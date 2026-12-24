// 本体ごとの書きかけ（lib/drafts.ts）をアプリの中で 1 つずつ持ち、画面に配る。打つたびには書かず少し遅らせてまとめて保管庫へ書き、
// アプリが裏に回ったら（Android に終わらされる前に）すぐ書き出す。開き直したら保管庫から戻す
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import * as SecureStore from "expo-secure-store";
import type { HostDrafts } from "../lib/drafts";
import { createDraftBook, type DraftBook } from "../lib/draftBook";

const books = new Map<string, DraftBook>();
let watchingAppState = false;

/** その本体の書きかけ（初めて使うときに作り、保管庫から読み始める） */
export function draftBook(hostId: string): DraftBook {
  let book = books.get(hostId);
  if (!book) {
    book = createDraftBook(SecureStore, hostId);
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
  return [drafts, book.update];
}
