import "./HandBackFromChip.css";
import { MessagesSquare } from "lucide-react";
import type { HandoffFrom } from "@shared/chat/chatEvent";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "./storage";
import { useKnownChat } from "@/features/chat/ui";
import { revealChildCard } from "./askChild";
import { CloseButton } from "@/foundation/ui/kit/IconButton";
import { tipProps } from "@/foundation/ui/kit/HoverTip";

/**
 * 子チャットから渡した依頼の出どころのチップ「子チャット『…』から」（入力欄の上・送った発言の下・送信待ちの行で同じ形）。押すと、流れの中のその子チャットのカードへ移る
 * （カードから子チャットを開ける・カードの「渡した発言へ」で戻れる。消した・読み込んでいない子チャットは押せない）。名前は渡したときのもの
 */
export function HandBackFromChip({ from, onRemove }: { from: HandoffFrom; onRemove?: () => void }) {
  const child = useKnownChat(from.chat_id);
  return (
    <span className="handoff-from">
      <button
        type="button"
        className="handoff-from-open"
        disabled={!child}
        {...tipProps(child ? `子チャット「${from.title}」のカードへ移る` : `子チャット「${from.title}」は、もうないか読み込まれていません`)}
        onClick={() => child && revealChildCard(child)}
      >
        <MessagesSquare size={12} aria-hidden />
        <span className="handoff-from-text">子チャット「{from.title}」から</span>
      </button>
      {onRemove && <CloseButton label="出どころのチップを外す" title="出どころのチップを外す（入力欄の文はそのまま。送った発言に「子チャットから」と付けない）" iconSize={11} className="handoff-from-remove" onClick={onRemove} />}
    </span>
  );
}

/** 入力欄の上の出どころのチップ（「親チャットに渡す」で入力欄に入れた依頼。送ると発言のチップになり、ここからは消える。× で外す） */
export function ComposerHandBackChip({ chatId }: { chatId: number }) {
  const [from, setFrom] = useSetting(storage.settings.handBackFrom(chatId));
  if (!from) return null;
  return (
    <div className="composer-handoff">
      <HandBackFromChip from={from} onRemove={() => setFrom(null)} />
    </div>
  );
}
