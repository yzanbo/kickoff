import { useEffect, useEffectEvent, useRef, type RefObject } from "react";
import type { ChatEvent } from "@shared/chat/chatEvent";
import { seenToSend, type ReadTiming } from "@shared/chat/readTiming";
import type { Chat } from "@shared/chat/types";
import { chatsApi, readHolds } from "@/features/chat/ui";
import { useWindowFocused } from "@/foundation/ui/hooks/useWindowFocused";
import { laidOut, seesBottom } from "./seenView";

/** 自分で見ていると数える操作（チャットの画面の中のスクロール・クリック・キー入力） */
const ACTIVITY_EVENTS = ["wheel", "pointerdown", "keydown", "touchstart"] as const;
/** 操作のあと、スクロールが落ち着いてから一番下かを確かめるまでの間（ms。トラックパッドの慣性のスクロールの分） */
const SETTLE_MS = 150;

/**
 * 最新の結果を一番下まで見たら既読にする（作業中の返答も、終わった結果も同じ）。既読にするタイミングが「ボタンで」なら自動では既読にしない
 * （既読ボタン・⌘⇧U・右クリック・返信で既読にする）。
 * 見たことにするのは、チャットを表示していて（visible）、流れの一番下が見えているときだけ（最大化したパネルに覆われている間は見えていない）。決め方は seesBottom。
 * 送るのは、自分で見たとき = チャットを表示した（覆っていたパネルを戻したときも）・一番下まで来た（どちらも Kickoff の画面にフォーカスがあるときだけ）・
 * チャットの画面の中でスクロール・クリック・キー入力したとき（フォーカスは問わない）。
 * 開いたまま一番下に付いていても、新しい結果が届いただけ・Kickoff に戻っただけでは既読にしない
 * （分けたペインで隣のチャットを見ている間・ほかのアプリを見ている間に届いた返答も、サイドバー・タブの緑の点で気づけるように）。
 * 見ている間に手で未読にした（右クリック・⌘⇧U。サイドバーからも）ものは、同じ画面にいる間は既読に戻さない（readHolds）。
 * ほかのチャットへ移って開き直したら（表示し直したら）覚えを外し、またこの決まりで既読にする。返信を送ると作業が始まり、覚えは効かなくなる。
 * サーバーには一番下まで見た記録の id を渡し、それより新しい返答が届いていれば未読のまま残してもらう
 */
export function useMarkSeen({
  timelineRef,
  chat,
  events,
  timing,
  visible,
  shown,
  away,
  slackPx,
}: {
  timelineRef: RefObject<HTMLDivElement | null>;
  chat: Chat;
  events: ChatEvent[];
  timing: ReadTiming;
  /** 既読にしてよい見え方か（表示していて、途中の一部分を出していない） */
  visible: boolean;
  /** チャットを表示しているか（途中の一部分を出していても。開き直したかを見る） */
  shown: boolean;
  /** 一番下から離れているか（スクロールで変わる） */
  away: boolean;
  /** 一番下と見なす余白 */
  slackPx: number;
}) {
  const focused = useWindowFocused();
  // 見たと送った「新しい結果」の id（同じ結果で何度も送らない）。チャットが替われば数え直す
  const sent = useRef({ chatId: chat.id, upTo: 0 });

  /**
   * いま一番下が見えていて、まだ見たと送っていない結果があれば既読にする。
   * 確かめるときにいまの値を読む（effect event。新しい結果が届いたことは、確かめるきっかけにしない）。
   * acted はチャットの画面の中で自分で操作したか
   */
  const check = useEffectEvent((acted: boolean) => {
    const el = timelineRef.current;
    // スクロールの知らせより先に動くことがある（開いた発言へ移った直後など）ので、いまの位置で確かめる
    if (!visible || !el || !seesBottom(el, { focused, acted, slackPx })) return;
    if (sent.current.chatId !== chat.id) sent.current = { chatId: chat.id, upTo: 0 };
    const send = seenToSend({ timing, chat, events, held: readHolds.isHeld(chat), sentUpTo: sent.current.upTo });
    if (!send) return;
    sent.current.upTo = send.upTo;
    void chatsApi.markSeen(chat.id, send.eventId).catch(() => {});
  });

  // 表示し直した = 開き直したら、手で未読にした覚えを外す（確かめより先に。同じ画面で一番下へ戻っただけでは外さない）
  useEffect(() => {
    if (shown) readHolds.release(chat.id);
  }, [shown, chat.id]);

  // 表示した・一番下まで来た・チャットが替わったとき。裏のタブを表に戻した直後は、裏の間に増えた分へ一番下を寄せる前に
  // 流れることがあるので、落ち着いてからもう一度確かめる（会話の欄は Activity で止めるので、表に戻すと effect が流れ直す）
  useEffect(() => {
    if (away) return;
    check(false);
    const timer = setTimeout(() => check(false), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [visible, away, chat.id]);

  // 覆っていたパネルを戻して、流れが画面に出てきたとき（開いたときと同じく見たことにする）。
  // 共有の observeSize は 0 × 0 と、前と同じ大きさに戻ったことを知らせないので、ここで見張る
  useEffect(() => {
    const el = timelineRef.current;
    if (!visible || !el) return;
    let out = laidOut(el);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new ResizeObserver(() => {
      const now = laidOut(el);
      if (now === out) return;
      out = now;
      clearTimeout(timer);
      if (now) timer = setTimeout(() => check(false), SETTLE_MS);
    });
    observer.observe(el);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [visible, chat.id, timelineRef]);

  // チャットの画面の中で自分でスクロール・クリック・キー入力したとき（一番下に付いたまま見ている間も、操作すれば見たことにする）
  useEffect(() => {
    const el = timelineRef.current;
    if (!visible || !el) return;
    const root = el.closest<HTMLElement>(".chat-page") ?? el;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onActivity = (e: Event) => {
      // 右の欄に入れ子で開いた子チャットなど、中のほかのチャットの画面での操作は数えない
      if (e.target instanceof Element && e.target.closest(".chat-page") !== root && root !== el) return;
      clearTimeout(timer);
      timer = setTimeout(() => check(true), SETTLE_MS);
    };
    for (const type of ACTIVITY_EVENTS) root.addEventListener(type, onActivity, { capture: true, passive: true });
    return () => {
      clearTimeout(timer);
      for (const type of ACTIVITY_EVENTS) root.removeEventListener(type, onActivity, { capture: true });
    };
  }, [visible, chat.id, timelineRef]);
}
