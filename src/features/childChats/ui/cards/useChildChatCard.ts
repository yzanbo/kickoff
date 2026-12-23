// 親の流れの中の、子チャットのカードの状態と操作（描くのは ChildChatCard）: 畳むか・2 行目・目立たせる操作・時刻・開いている場所・押したときの開き方
import { childCardRunSpec, parentRunSpec } from "@shared/ai/runSpec";
import type { Chat } from "@shared/chat/types";
import { cardActionOf, cardLineOf, isFoldedCard } from "@shared/childChats/cardModel";
import { TICK_ACTIVITY, TICK_RELATIVE, useNow } from "@/foundation/ui/hooks/useNow";
import { formatClock, formatDuration, formatFullStamp, relativeTime } from "@/foundation/ui/lib/time";
import { formatTokens } from "@/foundation/ui/lib/format";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { usePopoutOpen } from "@/foundation/ui/navigation/openPopouts";
import { useModels } from "@/features/ai/ui";
import { chatRuntime, chatSettings, openChat, openKey, toolText, useApprovals, useChatStates, useKnownChat, useMainChat, useShownInChatSide, useTimelineOpen } from "@/features/chat/ui";
import { childTabKey } from "@/features/panel/ui";
import { useChildCard } from "./childCards";

/**
 * 子チャット chat（親 parentId の流れに出すカード）の状態と操作。中身は、チャットの行・回答待ちの一覧・コアが作る要約（useChildCard）から作る
 * （子チャットの記録は読まない）。広げた・中で開いたは流れの見え方の店に覚える（行が仮想スクロールから外れて戻ってもそのまま）
 */
export function useChildChatCard(chat: Chat, parentId: number) {
  const { stateOf } = useChatStates();
  const state = stateOf(chat);
  const approval = useApprovals().find((a) => a.chat_id === chat.id) ?? null;
  const card = useChildCard(parentId, chat.id) ?? null;
  const parent = useKnownChat(parentId);
  const parentRuntime = chatRuntime.useFor(parentId);
  const models = useModels(chat.provider);
  const parentModels = useModels(parent?.provider);
  const archived = Boolean(chat.archived_at);
  const running = state === "running";
  // かかっている時間・最後に動いてからの時間の表示を進める
  const now = useNow(running ? TICK_ACTIVITY : TICK_RELATIVE);
  // 畳んだカードを広げたか
  const [expanded, setExpanded] = useTimelineOpen(parentId, openKey.childCard(chat.id));
  const foldable = isFoldedCard(state, card, archived);
  const folded = foldable && !expanded;
  const lastAt = card?.last_activity_at ?? chat.active_at;
  const startedAt = chat.turn_started_at ?? chat.created_at;
  // カードの中で会話を開いているか（左の ＞。設定が「流れの中」なら上の 2 行を押しても開く）
  const [inline, setInline] = useTimelineOpen(parentId, openKey.childInline(chat.id));
  const [openIn] = useSetting(chatSettings.childOpenIn);
  // 右の欄で表示しているか（右の欄は、いちばん上の親のチャットの画面が持つ。そのときは、カードの中では開かない = 同じ会話を 2 か所に出さない）
  const inSide = useShownInChatSide(useMainChat() ?? parentId, childTabKey(chat.id));
  // 別ウィンドウで開いているか（そのときも、カードの中・右の欄では開かず、押したらそのウィンドウを前に出す）
  const inWindow = usePopoutOpen({ kind: "chat", chatId: chat.id });
  return {
    state,
    card,
    parent,
    archived,
    folded,
    /** 畳めるカードを畳む（畳めないなら null =「たたむ」を出さない） */
    fold: foldable ? () => setExpanded(false) : null,
    line: cardLineOf({ state, approval, card, error: chat.error, describeTool: (name, input) => toolText().describeTool(name, input) }),
    action: cardActionOf(state, card, archived),
    spec: childCardRunSpec(chat, card?.runtime ?? null, models, card?.effort ?? null),
    parentSpec: parent ? parentRunSpec(parent, parentRuntime, parentModels) : null,
    // 作業中は「始めた時刻〜 · かかっている時間」、待っている・終わったものは最後に動いてからの時間（どのくらい放っておいたか）
    time: running ? `${formatClock(startedAt)}〜 · ${formatDuration(Math.max(0, now - Date.parse(startedAt)))}` : relativeTime(lastAt, { now }),
    details: [
      `作った時刻 ${formatFullStamp(chat.created_at)}`,
      `最後の動き ${formatFullStamp(lastAt)}`,
      chat.context_tokens !== null ? `コンテキスト ${formatTokens(chat.context_tokens)} tokens` : null,
      card?.origin_note ?? null,
      (card?.ai_generation ?? 0) > 0 ? "AI が作った子チャット" : null,
    ].filter(Boolean),
    inline,
    toggleInline: () => setInline(!inline),
    inSide,
    inWindow,
    /** 右の欄・別ウィンドウで表示中（カードの中では開かない） */
    elsewhere: inSide || inWindow,
    /** 上の 2 行を押したとき: 畳んでいれば広げ、⌘ を押しながら・別ウィンドウで表示中なら別ウィンドウ、ほかは設定の開き方 */
    open: (e?: { metaKey: boolean }) => {
      if (folded) setExpanded(true);
      else if (e?.metaKey || inWindow) openChat(chat, "window");
      else if (openIn === "inline" && !inSide) setInline(!inline);
      else openChat(chat, openIn === "inline" ? "side" : "auto");
    },
  };
}
