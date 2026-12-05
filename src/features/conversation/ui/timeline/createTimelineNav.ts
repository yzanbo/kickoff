// 流れの中を移る API（TimelineNav）の実装。チャットの画面がチャットごとに 1 回だけ作り、会話の欄が描くたびに仮想スクロールを入れ直す
import { createCell } from "@/foundation/ui/store";
import { chatLog, chatWindow, type TimelineNav, chatsApi } from "@/features/chat/ui";
import { jumpToElement, jumpToEvent } from "./jumpToEvent";
import type { TimelineScroll } from "./timelineScroll";

/** 遠い記録を読んでいるとき、押した所に回る印を出すまでの時間 */
const JUMP_PENDING_MS = 150;

/** チップへ移るとき、チップの要素が描かれるのを待つフレームの数 */
const ATTACHED_FRAMES = 12;

/** 会話の欄が描くたびに入れる、移る処理が読むいまの値（隠れている間は、隠す前の値のまま） */
export interface TimelineNavWindow {
  /** 仮想スクロールでその記録の前後を描いて測り終えたら解決する */
  revealEvent: (eventId: number) => Promise<void>;
  /** 仮想スクロールで、その記録から聞いたチップを下に出す行の前後を描いて測り終えたら解決する */
  revealAttached: (eventId: number) => Promise<void>;
  /** その記録から聞いたチップの行で、畳んだチップ（「ほか n 件」）を全部出す */
  showAllAttached: (eventId: number) => void;
  /** 前後の自分の指示へ移る（⌘⌥↑ / ↓ と同じ） */
  stepPrompt: (dir: -1 | 1, from?: number) => void;
  /** 遠い記録を読んだあと、流れに出たら then */
  showAfter: (eventId: number, then: () => void) => void;
}

export interface TimelineNavDeps {
  chatId: number;
  scroll: TimelineScroll;
  /** 会話へ移る前にすること（ピルの列を画面の外に描いているとき、画面を見せる） */
  beforeReveal: () => void;
}

/** API と、ほかの API が組むときに使う中の手順 */
export interface TimelineNavParts {
  nav: TimelineNav;
  /** 描いた値を入れ直す（会話の欄が描くたびに。描き直しても API は同じ物） */
  setWindow: (window: TimelineNavWindow) => void;
  /** その記録を読んで流れに出し、仮想スクロールでその前後を描いて測り終えたら解決する */
  drawn: (eventId: number) => Promise<void>;
  /** 描いたあとに、その記録の要素へ移る（開いたカードの中の行は、カードの中身が描かれるまで数フレーム待つ） */
  jumpWhenDrawn: (eventId: number) => void;
  /**
   * 記録の区切りの下にぶら下がるチップ（子チャットのカード。要素の data-attach が key）へ移って強調する。anchor: 聞いた記録（null = 流れの先頭のチップ）。
   * 聞いた記録が行にならない種類でも、チップの出る行を描いてから移る
   */
  jumpToAttached: (anchor: number | null, key: string) => void;
}

export function createTimelineNav({ chatId, scroll, beforeReveal }: TimelineNavDeps): TimelineNavParts {
  let current: TimelineNavWindow | null = null;
  const now = () => current!;
  const jumping = createCell<number | null>(null);
  /**
   * その記録を流れに出してから then（読んでいなければ読み、読めて流れに出たら。いまの位置で待ち、JUMP_PENDING_MS を超えたら
   * 押した所に回る印 jumping を出す）
   */
  const whenShown = (eventId: number, then: () => void) => {
    if (chatLog.shows(chatId, eventId)) return then();
    const slow = setTimeout(() => jumping.set(eventId), JUMP_PENDING_MS);
    void chatLog.openAround(chatId, eventId).finally(() => {
      clearTimeout(slow);
      jumping.set(null);
      // 読めなかったら続きを捨てる（残すと、あとで別の読み足しでその記録が出たときに急に移る）
      if (chatLog.shows(chatId, eventId)) now().showAfter(eventId, then);
    });
  };
  // 移る処理はどれもこれを待ってから jumpToEvent
  const drawn = (eventId: number) => new Promise<void>((resolve) => whenShown(eventId, () => void now().revealEvent(eventId).then(resolve)));
  const jumpWhenDrawn = (eventId: number, frames = 10) => {
    const el = scroll.ref.current;
    if (el && jumpToEvent(el, eventId)) return;
    if (frames > 0) requestAnimationFrame(() => jumpWhenDrawn(eventId, frames - 1));
  };
  const jumpToAttached = (anchor: number | null, key: string) => {
    const go = (frames = ATTACHED_FRAMES) => {
      const el = scroll.ref.current;
      const target = el?.querySelector<HTMLElement>(`[data-attach="${key}"]`);
      if (el && target) return void jumpToElement(el, target, { smooth: true });
      // 行を描いてもチップがなければ、「ほか n 件」に畳まれているので全部出してから探し直す
      if (frames === ATTACHED_FRAMES - 2 && anchor !== null) now().showAllAttached(anchor);
      if (frames > 0) requestAnimationFrame(() => go(frames - 1));
    };
    if (anchor === null) return go();
    whenShown(anchor, () => void now().revealAttached(anchor).then(() => go()));
  };
  const nav: TimelineNav = {
    jumpTo: (eventId) => {
      beforeReveal();
      scroll.release();
      const el = scroll.ref.current;
      // 移ったら流れにピントを置く（続けて ⌘⌥↑ / ↓・↑↓ のスクロールが効くように。一覧を閉じてピントが外れたままにしない）
      el?.focus({ preventScroll: true });
      void drawn(eventId).then(() => {
        if (el) jumpToEvent(el, eventId, { smooth: true });
      });
    },
    reveal: (eventId) => {
      scroll.release();
      return drawn(eventId);
    },
    stepPrompt: (dir, from) => now().stepPrompt(dir, from),
    searchTexts: async () => {
      const { tailStart } = chatWindow.read(chatId);
      return tailStart > 0 ? (await chatsApi.chatTexts(chatId, tailStart)).events : [];
    },
    drawn: createCell(0),
    jumping,
  };
  return {
    nav,
    setWindow: (window) => {
      current = window;
    },
    drawn,
    jumpWhenDrawn: (eventId) => jumpWhenDrawn(eventId),
    jumpToAttached,
  };
}
