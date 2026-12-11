// 足した結果を待っている「いま」（チャットごと）。送るの答えを、いまの作業に足せた told・足すところでなくなった（預かった）held で返すまで待つ
import { isTellPending } from "@/features/chat/core/run/machine/state";
import type { ChatRunState } from "@/features/chat/core/run/machine/types";

export class TellWaits {
  private readonly waits = new Map<number, Map<string, (result: "told" | "held") => void>>();
  private readonly told = new Map<number, Set<string>>();

  /** 足せた「いま」を覚える（足した結果を待っているものだけ） */
  markTold(chatId: number, id: string) {
    if (!this.waits.get(chatId)?.has(id)) return;
    let told = this.told.get(chatId);
    if (!told) this.told.set(chatId, (told = new Set()));
    told.add(id);
  }

  /** 足した結果を待っている「いま」に答える（出来事を回し終えたとき。足せた told。足すところでなくなった = 預かった held） */
  settle(chatId: number, state: ChatRunState) {
    const waits = this.waits.get(chatId);
    if (!waits) return;
    for (const [id, resolve] of waits) {
      if (this.told.get(chatId)?.delete(id)) resolve("told");
      else if (!isTellPending(state, id)) resolve("held");
      else continue;
      waits.delete(id);
    }
  }

  /** その「いま」を足した結果を待つ（足すところでなければ、もう預かっている） */
  wait(chatId: number, state: ChatRunState, id: string): Promise<"told" | "held"> {
    if (!isTellPending(state, id)) return Promise.resolve("held");
    let waits = this.waits.get(chatId);
    if (!waits) this.waits.set(chatId, (waits = new Map()));
    const map = waits;
    return new Promise((resolve) => map.set(id, resolve));
  }

  /** チャットを消したとき: 待っている「いま」は預かったことにして答える */
  forget(chatId: number) {
    for (const resolve of this.waits.get(chatId)?.values() ?? []) resolve("held");
    this.waits.delete(chatId);
    this.told.delete(chatId);
  }
}
