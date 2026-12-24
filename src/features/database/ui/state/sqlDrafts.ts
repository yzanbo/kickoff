// SQL のタブの書きかけ（タブごと）。打つたびに保存せず、止まってから保存する。
// 待っている文を部品に持たせると、打った直後に画面を切り替えたときに失われるので、ここに置く
import { realTimers, type Timers } from "@shared/foundation/time";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { storage } from "@/features/database/ui/storage";

/** 打つのが止まってから保存するまでの間（ms） */
const SAVE_DELAY = 400;

export interface SqlDrafts {
  /** 打った文を預ける（止まってから保存する。画面が外れても保存する） */
  type(surfaceKey: string, tabKey: string, text: string): void;
  /** いまの書きかけ（保存を待っている文があればそれ、なければ保存した文） */
  read(surfaceKey: string, tabKey: string): string;
  /** 書きかけを消す（保存を待っている文も。タブがなくなるときだけ呼ぶ） */
  discard(surfaceKey: string, tabKey: string): void;
}

/** 保存のキー（storage.ts の sqlDraft） */
const keyOf = (surfaceKey: string, tabKey: string) => `${surfaceKey}:${tabKey}`;

export function createSqlDrafts(timers: Pick<Timers, "timer"> = realTimers): SqlDrafts {
  const waiting = new Map<string, { text: string; cancel: () => void }>();

  /** 待っている分から外す（なくなったら pagehide を聞くのをやめる） */
  const take = (key: string) => {
    const draft = waiting.get(key);
    if (!draft) return undefined;
    draft.cancel();
    waiting.delete(key);
    if (waiting.size === 0) window.removeEventListener("pagehide", saveAll);
    return draft;
  };
  const save = (key: string) => {
    const draft = take(key);
    if (draft) writeSetting(storage.settings.sqlDraft(key), draft.text);
  };
  /** ウィンドウを閉じる・読み込み直す前に、全部のタブの分を保存する */
  function saveAll() {
    for (const key of [...waiting.keys()]) save(key);
  }

  return {
    type(surfaceKey, tabKey, text) {
      const key = keyOf(surfaceKey, tabKey);
      waiting.get(key)?.cancel();
      if (waiting.size === 0) window.addEventListener("pagehide", saveAll);
      waiting.set(key, { text, cancel: timers.timer(() => save(key), SAVE_DELAY) });
    },
    read(surfaceKey, tabKey) {
      const key = keyOf(surfaceKey, tabKey);
      return waiting.get(key)?.text ?? readSetting(storage.settings.sqlDraft(key));
    },
    discard(surfaceKey, tabKey) {
      const key = keyOf(surfaceKey, tabKey);
      take(key);
      writeSetting(storage.settings.sqlDraft(key), "");
    },
  };
}

/** このウィンドウの書きかけ */
export const sqlDrafts = createSqlDrafts();
