// この端末で片付けのボトムシートを一度開いた知らせ（「あとで」で閉じたものも）。本体ごとに端末の保管庫に置き、パソコンの「閉じた」の覚えとは別に数える
// （ワークツリーのチャットを開いたとき、まだ開いていなければ 1 回だけひとりでに開く）
import { useSyncExternalStore } from "react";
import * as SecureStore from "expo-secure-store";
import { createSignal } from "@shared/foundation/signal";
import { parseSeen, withSeen } from "../lib/prCleanup";

/** 保管庫のキー（使えるのは英数字と . - _ だけ） */
const seenKey = (hostId: string) => `kickoff.prNoticesSeen.${hostId.replace(/[^A-Za-z0-9._-]/g, "_")}`;

class SeenBook {
  private data: readonly string[] = [];
  /** 読み終えたか（読み終える前はひとりでに開かない = 開いた覚えを読む前に開き直さない） */
  ready = false;
  private readonly changed = createSignal();

  constructor(private readonly hostId: string) {
    void SecureStore.getItemAsync(seenKey(hostId))
      .catch(() => null)
      .then((raw) => {
        // 読む前に足したものは残す
        this.data = this.data.reduce((s, k) => withSeen(s, k), parseSeen(raw));
        this.ready = true;
        this.changed.emit();
      });
  }

  get = () => this.data;

  subscribe = (listener: () => void) => this.changed.subscribe(listener);

  add = (key: string) => {
    const next = withSeen(this.data, key);
    if (next === this.data) return;
    this.data = next;
    this.changed.emit();
    void SecureStore.setItemAsync(seenKey(this.hostId), JSON.stringify(next)).catch(() => undefined);
  };

  async clear() {
    this.data = [];
    this.changed.emit();
    await SecureStore.deleteItemAsync(seenKey(this.hostId)).catch(() => undefined);
  }
}

const books = new Map<string, SeenBook>();

function seenBook(hostId: string): SeenBook {
  let book = books.get(hostId);
  if (!book) {
    book = new SeenBook(hostId);
    books.set(hostId, book);
  }
  return book;
}

/** 本体を外したとき: その本体の覚えを消す */
export const forgetPrNoticesSeen = (hostId: string) => seenBook(hostId).clear();

/** その本体の、この端末で開いた知らせ（読み終える前は null）と、覚えを足す関数 */
export function usePrNoticesSeen(hostId: string): readonly [readonly string[] | null, (key: string) => void] {
  const book = seenBook(hostId);
  const seen = useSyncExternalStore(book.subscribe, book.get);
  return [book.ready ? seen : null, book.add];
}
