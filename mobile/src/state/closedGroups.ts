// 一覧で閉じたプロジェクトのグループ。本体ごとに端末の保管庫に置く（パソコンの開閉とは連動しない）
import { useSyncExternalStore } from "react";
import * as SecureStore from "expo-secure-store";
import type { ProjectGroupLayout } from "@shared/projects/groups";
import { createSignal } from "@shared/foundation/signal";
import { parseClosedGroups, toggleClosedGroup, type ClosedGroups } from "../lib/closedGroups";

/** 保管庫のキー（使えるのは英数字と . - _ だけ） */
const closedKey = (hostId: string) => `kickoff.closedGroups.${hostId.replace(/[^A-Za-z0-9._-]/g, "_")}`;

class ClosedBook {
  private data: ClosedGroups = [];
  /** 読み終える前に変えたか（読んだ値で上書きしない） */
  private touched = false;
  private readonly changed = createSignal();

  constructor(private readonly hostId: string) {
    void SecureStore.getItemAsync(closedKey(hostId))
      .catch(() => null)
      .then((raw) => {
        if (this.touched) return;
        this.data = parseClosedGroups(raw);
        this.changed.emit();
      });
  }

  get = () => this.data;

  subscribe = (listener: () => void) => this.changed.subscribe(listener);

  toggle = (id: number | null, layout: ProjectGroupLayout) => {
    this.touched = true;
    this.data = toggleClosedGroup(this.data, id, layout);
    this.changed.emit();
    void SecureStore.setItemAsync(closedKey(this.hostId), JSON.stringify(this.data)).catch(() => undefined);
  };

  async clear() {
    this.touched = true;
    this.data = [];
    this.changed.emit();
    await SecureStore.deleteItemAsync(closedKey(this.hostId)).catch(() => undefined);
  }
}

const books = new Map<string, ClosedBook>();

function closedBook(hostId: string): ClosedBook {
  let book = books.get(hostId);
  if (!book) {
    book = new ClosedBook(hostId);
    books.set(hostId, book);
  }
  return book;
}

/** 本体を外したとき: その本体の覚えを消す */
export const forgetClosedGroups = (hostId: string) => closedBook(hostId).clear();

/** その本体の閉じたグループ（読み終える前は空 = すべて開いている）と、開閉を逆にする関数 */
export function useClosedGroups(hostId: string): readonly [ClosedGroups, (id: number | null, layout: ProjectGroupLayout) => void] {
  const book = closedBook(hostId);
  return [useSyncExternalStore(book.subscribe, book.get), book.toggle];
}
