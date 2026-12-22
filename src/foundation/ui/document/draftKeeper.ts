// 書きかけの控え（保存していない文を、離れても・アプリを閉じても残すもの）1 つの読み書きの決まり。React を読まない。
// 同じ文書を 2 か所（ほかのウィンドウも含む）で開くと、控えは 1 つを共有する。消してよいのは「自分が最後に書いた・戻したもの」と同じときだけで、
// 違えばほかの所が書いたものなので残す（両方で書いたら、あとに書いたほうが残る）
import type { DocumentDraft } from "@/foundation/ui/storage";

/** 控えの置き場（画面では localStorage の設定 1 つ） */
export interface DraftIO {
  read(): DocumentDraft | null;
  /** 書く（null は消す）。残せたか（保存場所の上限などで false） */
  write(draft: DocumentDraft | null): boolean;
  /** 入力を書いたあとに、残せたかを知らせる */
  onWritten?(kept: boolean): void;
  /** ms 後に呼ぶ予約（取り消す関数を返す。省けば setTimeout） */
  timer?(fn: () => void, ms: number): () => void;
}

export interface DraftKeeper {
  /** 控えを読み、「自分が最後に見たもの」として覚える */
  load(): DocumentDraft | null;
  /** 入力があった（null は保存したものと同じに戻った）。DRAFT_DELAY_MS 後に書く */
  changed(draft: DocumentDraft | null): void;
  /** まだ書いていない入力を、待たずに書く（なければ何も書かない）。残せたかを返す */
  flush(): boolean;
  /** 待っている入力を捨て、控えが自分の最後に見たものと同じなら消す */
  clear(): void;
  /** 控えの実物が、この文と同じか（聞かずに終わってよいかを見る） */
  keeps(text: string): boolean;
}

/** 書いたものを控えに残すまで（ミリ秒。打つたびに書かない） */
export const DRAFT_DELAY_MS = 300;

const setTimer = (fn: () => void, ms: number) => {
  const id = setTimeout(fn, ms);
  return () => clearTimeout(id);
};

const sameDraft = (a: DocumentDraft | null, b: DocumentDraft | null) => a?.text === b?.text && a?.hash === b?.hash;

export function createDraftKeeper(io: DraftIO): DraftKeeper {
  const timer = io.timer ?? setTimer;
  let seen: DocumentDraft | null = null;
  /** まだ書いていない入力（undefined はない。null は消す） */
  let waiting: DocumentDraft | null | undefined;
  let cancel = () => {};
  let kept = true;

  const drop = () => {
    cancel();
    cancel = () => {};
    waiting = undefined;
  };
  const clear = () => {
    drop();
    kept = true;
    if (seen === null || !sameDraft(io.read(), seen)) return;
    io.write(null);
    seen = null;
  };
  const flush = () => {
    if (waiting === undefined) return kept;
    const next = waiting;
    if (next === null) clear();
    else {
      drop();
      kept = io.write(next);
      // 残せなければ、控えは前に書いたもののまま（消してよいかの見分けも前のもののまま）
      if (kept) seen = next;
    }
    io.onWritten?.(kept);
    return kept;
  };
  return {
    load: () => (seen = io.read()),
    changed: (draft) => {
      cancel();
      waiting = draft;
      cancel = timer(flush, DRAFT_DELAY_MS);
    },
    flush,
    clear,
    keeps: (text) => io.read()?.text === text,
  };
}
