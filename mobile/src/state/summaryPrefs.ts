// 入力欄の要約の「確かめずに置き換える」（端末で 1 つ。本体ごとに分けない。パソコンの設定とは別に持つ）。端末の保管庫に置く
import { useSyncExternalStore } from "react";
import * as SecureStore from "expo-secure-store";
import { createSignal } from "@shared/foundation/signal";

/** 保管庫のキー（使えるのは英数字と . - _ だけ） */
const KEY = "kickoff.summaryAutoReplace";

let value = false;
let started = false;
/** 読み終える前に変えたか（読んだ値で上書きしない） */
let touched = false;
const changed = createSignal();

function load() {
  if (started) return;
  started = true;
  void SecureStore.getItemAsync(KEY)
    .catch(() => null)
    .then((raw) => {
      if (touched) return;
      value = raw === "1";
      changed.emit();
    });
}

const subscribe = (listener: () => void) => {
  load();
  return changed.subscribe(listener);
};

/** いまの値（読み終える前は false = 案を見てから置き換える。勝手に置き換えない側に倒す） */
export function readSummaryAutoReplace(): boolean {
  load();
  return value;
}

export function setSummaryAutoReplace(next: boolean) {
  touched = true;
  if (next === value) return;
  value = next;
  changed.emit();
  void SecureStore.setItemAsync(KEY, next ? "1" : "0").catch(() => undefined);
}

/** 「確かめずに置き換える」と、変える関数 */
export function useSummaryAutoReplace(): readonly [boolean, (next: boolean) => void] {
  const current = useSyncExternalStore(subscribe, readSummaryAutoReplace);
  return [current, setSummaryAutoReplace];
}
