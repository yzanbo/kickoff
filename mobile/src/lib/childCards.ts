// 子チャットのカードを、親の流れのどこに出すか・カードに出す文（純粋）。決まりはパソコンの画面と同じ（聞いた記録の区切りの下。要約はコアが作る）
import { childCardRunSpec, parentRunSpec, runSpecItems, type RunSpecItem } from "@shared/ai/runSpec";
import type { Approval } from "@shared/chat/approvalTypes";
import { chatLabelText } from "@shared/chat/chatLabel";
import { agentStateOf } from "@shared/chat/state";
import { STATE_LOOKS } from "@shared/chat/stateLooks";
import type { TurnRuntime } from "@shared/chat/turnRuntime";
import { chatName, type AgentState, type Chat } from "@shared/chat/types";
import type { ChildCard } from "@shared/childChats/cards";
import { CARD_LINE_LABELS, cardLineOf, isFoldedCard } from "@shared/childChats/cardModel";
import type { BusEvent } from "@shared/foundation/contract";
import { toolText, type TimelineItem } from "./timeline";

type Anchored = Pick<Chat, "id" | "parent_event_id">;

/**
 * その記録から聞いた子チャットのカードを後ろに出す行の番号（-1 = 流れの先頭。出さないなら null）。
 * 自分の発言から聞いたならその発言の下、ほか（返答・ツール・作業の終わり・行にならない記録）は、次の自分の発言の手前の最後の行の下（返答を割らない）。
 * 聞いた記録がない・読んだ範囲より前のものは、最初から読んでいるときだけ先頭（読み足すと、聞いた位置に出る）
 */
function hostIndex(items: readonly TimelineItem[], anchor: number | null, hasEarlier: boolean): number | null {
  const before = anchor === null ? -1 : items.findLastIndex((item) => item.id <= anchor);
  if (before === -1) return hasEarlier ? null : -1;
  if (items[before].kind === "user") return before;
  let end = before;
  while (end + 1 < items.length && items[end + 1].kind !== "user") end++;
  return end;
}

/** 流れの行（古い順）に、子チャットのカードの行を入れる（同じ記録の下は作った順） */
export function withChildCards(items: readonly TimelineItem[], children: readonly Anchored[], hasEarlier: boolean): TimelineItem[] {
  if (children.length === 0) return items as TimelineItem[];
  const after = new Map<number, number[]>();
  for (const child of [...children].sort((a, b) => a.id - b.id)) {
    const at = hostIndex(items, child.parent_event_id, hasEarlier);
    if (at === null) continue;
    const list = after.get(at);
    if (list) list.push(child.id);
    else after.set(at, [child.id]);
  }
  const cardsAt = (at: number): TimelineItem[] => (after.get(at) ?? []).map((id) => ({ kind: "child", id }));
  return [...cardsAt(-1), ...items.flatMap((item, i) => [item, ...cardsAt(i)])];
}

/** 要約の一覧に、本体の知らせ（child_card）を当てる（その親の子でなければ同じ配列） */
export function applyChildCard(cards: readonly ChildCard[], parentId: number, e: BusEvent): ChildCard[] {
  if (e.type !== "child_card" || e.card.parent_chat_id !== parentId) return cards as ChildCard[];
  return [...cards.filter((c) => c.chat_id !== e.card.chat_id), e.card];
}

/** カードに出すもの（読むだけ。押すと子チャットを開く） */
export interface ChildCardView {
  /** 見える名前（パソコンのカードと同じく名前だけ。タスクは親の見出しと同じことが多いので重ねない） */
  title: string;
  /** 読み上げの名前（パソコンの乗せたときの説明と同じく、タスクのチャットは番号と状態を添える） */
  label: string;
  state: AgentState;
  /** 状態の文（アーカイブした・親へ渡し終えたものは、その文） */
  stateLabel: string;
  /** 動かし方のバッジ（AI・モデル・推論の深さ・モード。分かるものだけ。親と違う項目は differs、予定と違う実際の深さは changed） */
  spec: RunSpecItem[];
  /** 2 行目（聞かれていること / いまの動き / 失敗の理由 / 結論の書き出し。label は頭のバッジ） */
  line: { label: string; text: string } | null;
  /** 1 行に畳むか（アーカイブした・親へ渡し終えた） */
  folded: boolean;
}

/** カードの中身を決める（パソコンのカードと同じ決まり。モデルの一覧はスマホにないので、モデルは選んだ値・実際に動いた値のまま出す） */
export function childCardView(chat: Chat, parent: Chat | null, card: ChildCard | null, approval: Approval | null, parentRuntime: TurnRuntime | null = null): ChildCardView {
  const state = agentStateOf(chat, approval !== null);
  const archived = chat.archived_at !== null;
  const folded = isFoldedCard(state, card, archived);
  const line = cardLineOf({ state, approval, card, error: chat.error, describeTool: (name, input) => toolText.describeTool(name, input) });
  return {
    title: chatName(chat, "ui"),
    label: chatLabelText(chat, "ui"),
    state,
    stateLabel: archived ? "アーカイブ済み" : folded ? "親チャットに渡しました" : STATE_LOOKS[state].label,
    spec: runSpecItems(childCardRunSpec(chat, card?.runtime ?? null, [], card?.effort ?? null), parent ? parentRunSpec(parent, parentRuntime, []) : null),
    line: folded || !line ? null : { label: CARD_LINE_LABELS[line.kind], text: line.text },
    folded,
  };
}
