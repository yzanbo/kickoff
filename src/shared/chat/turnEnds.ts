// 作業の終わりの記録の読み方: 終わりを作業ごとにまとめ、最後の作業の始まりを出す。止まったサブエージェントとワークフローを選ぶ所は、どちらもここで数える
import type { ChatEvent, ChatEventOf } from "./chatEvent";

type TurnEnd = ChatEventOf<"result"> | ChatEventOf<"error">;

/** 作業の終わりの記録か。途中で足された失敗の知らせ（「いま」の指示を伝えられなかったなど）は、終わりと数えない */
export const endsTurn = (e: ChatEvent): e is TurnEnd => e.type === "result" || (e.type === "error" && e.data.turn_end === true);

/**
 * 終わりの記録を作業ごとにまとめる（古い順）。
 * - 間に発言もワークフローもなく失敗（error）と続くのは、同じ作業（結果を書いたあとの後始末が失敗した・失敗のあとアプリが落ちた）
 * - 結果（result）どうしが続くのは別の実行なので、まとめない（圧縮だけの実行は発言を残さず、失敗したときだけ結果を残す）。
 *   1 つの作業に結果は 1 つまでなので、間に失敗があっても、まとまりにもう結果があれば別にする
 * 圧縮だけの実行が例外で終わったときは、前の作業の後始末の失敗と見分けられず、前の作業とまとまる
 */
export function endsByTurn(events: readonly ChatEvent[]): TurnEnd[][] {
  const turns: TurnEnd[][] = [];
  let prev: ChatEvent | undefined;
  for (const e of events) {
    if (e.type !== "user" && e.type !== "workflow" && !endsTurn(e)) continue;
    if (endsTurn(e)) {
      const turn = prev && endsTurn(prev) ? turns.at(-1) : undefined;
      if (turn && (e.type === "error" || turn.every((end) => end.type === "error"))) turn.push(e);
      else turns.push([e]);
    }
    prev = e;
  }
  return turns;
}

/**
 * 最後の作業の始まり: その 1 つ前の作業の終わりの記録の ID（なければ 0。これより後の記録がその作業のもの）。最後の作業は、終わりの記録があってもなくてもよい。
 * 最後の自分の発言から数えると、作業中に伝えた発言より前に始めたものが漏れる。events は user・workflow・result・error の記録（古い順。ほかの種類が混ざってもよい）
 */
export function lastTurnSince(events: readonly ChatEvent[]): number {
  const turns = endsByTurn(events);
  const end = turns.at(-1)?.at(-1)?.id ?? 0;
  if (events.some((e) => e.type === "user" && e.id > end)) return end;
  return turns.at(-2)?.at(-1)?.id ?? 0;
}
