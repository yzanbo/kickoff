import "./ChildCreatedNotice.css";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { chatTitle, useChildChats, useMainChat, useShownInChatSide } from "@/features/chat/ui";
import { childTabKey } from "@/features/panel/ui";
import { revealChildCard } from "./askChild";
import { useChildCard } from "./cards/childCards";
import { cardWhere, WHERE_ARROWS, type CardWhere } from "./createdNotice";
import { freshChildren } from "./useNewChildFlash";

/** 画面を描いたときに、この間に作られた子だけ知らせる（画面を開き直したときに、前からある子で知らせない） */
const FRESH_MS = 10_000;
/** 知らせを出しておく長さ（その間、カードが見えたかを見直す。過ぎたら消す = 入力欄の上の「子チャット n 件」のピルに残る） */
const NOTICE_MS = 30_000;
/** カードが見えたかを見直す間隔 */
const CHECK_MS = 1_000;
/** 初めに測るまでの待ち（作った知らせでカードが流れに描かれるのを待つ） */
const FIRST_CHECK_MS = 150;
/** 知らせ済みの子（画面を開き直しても、同じ子で二度知らせない） */
const noticed = new Set<number>();

/** その子チャットのカードが、親の流れのどこにあるか（流れは仮想スクロールの外の行を描かないので、要素がなければ away） */
function whereOf(childId: number): CardWhere {
  const card = document.querySelector(`.child-card[data-child-chat="${childId}"]`);
  const view = card?.closest(".timeline");
  return cardWhere(card && view ? card.getBoundingClientRect() : null, view ? view.getBoundingClientRect() : { top: 0, bottom: window.innerHeight });
}

/**
 * 作ったばかりの子チャットのカードが画面の外にあるときの、入力欄の上の小さな知らせ（「↑ … の下に子チャットを作りました · 移る」）。
 * 勝手にスクロールはしない。右の欄で開いた・カードが見えた・「移る」を押した・×・親チャットで送った（sentKey が変わる）・時間が過ぎたら消す
 */
export function ChildCreatedNotice({ chatId, sentKey }: { chatId: number; sentKey: number | null }) {
  const children = useChildChats().get(chatId);
  // 見張っている子（作ったばかりで、カードがまだ見えていないもの）と、そのカードの場所（null = まだ測っていない）
  const [target, setTarget] = useState<number | null>(null);
  const [where, setWhere] = useState<CardWhere | null>(null);
  const [sent, setSent] = useState(sentKey);
  // ここより後に作られた子を知らせる（初めは少し前から。隠したらその時刻）
  const seenAt = useRef(Date.now() - FRESH_MS);
  if (sent !== sentKey) {
    setSent(sentKey);
    setTarget(null);
  }
  useEffect(() => {
    const id = freshChildren(children ?? [], seenAt.current, noticed).at(-1);
    if (id === undefined) return;
    (children ?? []).forEach((c) => noticed.add(c.id));
    setWhere(null);
    setTarget(id);
  }, [children]);
  // 見張っている間、カードの場所を測り直す（カードが流れに描かれてから測る）。見えたら・時間が過ぎたら終わり
  useEffect(() => {
    if (target === null) return;
    const started = Date.now();
    const measure = () => {
      const now = whereOf(target);
      if (now === "shown" || Date.now() - started > NOTICE_MS) setTarget(null);
      else setWhere(now);
    };
    const first = window.setTimeout(measure, FIRST_CHECK_MS);
    const timer = window.setInterval(measure, CHECK_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [target]);
  // 会話の欄を隠したら、その間に作られた子は、表に戻したときに知らせる
  useEffect(
    () => () => {
      seenAt.current = Date.now();
      setTarget(null);
    },
    [],
  );
  const child = children?.find((c) => c.id === target);
  const card = useChildCard(target === null ? null : chatId, target ?? 0);
  // 右の欄で開いているなら、気づけているので出さない（右の欄は、いちばん上の親のチャットの画面が持つ）
  const inSide = useShownInChatSide(useMainChat() ?? chatId, childTabKey(target ?? 0));
  if (!child || where === null || where === "shown" || inSide) return null;
  const text = card?.quote ? `「${card.quote}」の下に子チャットを作りました` : `子チャット「${chatTitle(child.title)}」を作りました`;
  return (
    <span className="child-created pill" role="status">
      <span className="child-created-text" data-tip={text}>
        {WHERE_ARROWS[where]}
        {text}
      </span>
      <button
        type="button"
        className="link-button"
        onClick={() => {
          revealChildCard(child);
          setTarget(null);
        }}
      >
        移る
      </button>
      <IconButton size="xs" icon={X} label="閉じる" onClick={() => setTarget(null)} />
    </span>
  );
}
