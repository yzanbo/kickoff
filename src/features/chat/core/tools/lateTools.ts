// ツールの答えを待つ時間に上限のある AI（表の mcpToolTimeoutMs。Gemini）で、先に「まだ終わっていません」と答えたツールの結果を、
// 終わったら次の指示で伝える（作業中なら止めずに伝え、ACP は steer ですぐ届く。作業が終わっていれば新しい作業として送る）。
// 待っている間にチャットを止めた・消したら、待っている承認を取り下げて（止めの印が承認と実行を止める）、終わった結果も伝えない
import { earlyToolAnswerMs } from "@shared/ai/providers";
import type { ProviderId } from "@shared/settings/types";
import { errorMessage } from "@shared/foundation/errors";
import type { Clock } from "@/foundation/core/clock";
import type { Log } from "@/foundation/core/kernel";
import { lateAnswerText } from "@/foundation/core/aiTools/lateAnswer";
import type { LateAnswer } from "@/foundation/core/aiTools/tool";

export interface LateToolDeps {
  /** 次の指示として送る（作業中なら止めずに伝える = 送る関数の when: now） */
  send(chatId: number, text: string): Promise<unknown>;
  /** チャットがまだあるか（ゴミ箱のチャットは消したものとして扱う） */
  exists(chatId: number): boolean;
  clock: Pick<Clock, "setTimeout" | "clearTimeout">;
  log?: Pick<Log, "warn">;
}

export class LateToolAnswers {
  /** チャットごとの止めの印（止めた・消したら abort して外す。次の作業は新しい印） */
  private readonly stops = new Map<number, AbortController>();

  constructor(private readonly deps: LateToolDeps) {}

  /**
   * 1 回の作業のツールに渡す、先に答える関数と止めの印（作業を止める・あとでチャットを止める・消すのどれでも止まる）。
   * ツールの待ち時間に上限のない AI（Claude・Codex）は null（いまの振る舞いのまま）
   */
  forTurn(chatId: number, provider: ProviderId, turnSignal: AbortSignal): { signal: AbortSignal; lateAnswer: LateAnswer } | null {
    const afterMs = earlyToolAnswerMs(provider);
    if (afterMs === null) return null;
    let stop = this.stops.get(chatId);
    if (!stop) this.stops.set(chatId, (stop = new AbortController()));
    const signal = AbortSignal.any([turnSignal, stop.signal]);
    return { signal, lateAnswer: { afterMs, clock: this.deps.clock, deliver: (tool, result) => this.deliver(chatId, signal, lateAnswerText(tool, result)) } };
  }

  /** チャットを止めた・消した（待っているツールの承認を取り下げ、終わった結果も伝えない） */
  stop(chatId: number): void {
    this.stops.get(chatId)?.abort();
    this.stops.delete(chatId);
  }

  /** アプリを終える（待っているものを全部止める） */
  stopAll(): void {
    for (const chatId of [...this.stops.keys()]) this.stop(chatId);
  }

  private deliver(chatId: number, signal: AbortSignal, text: string): void {
    if (signal.aborted || !this.deps.exists(chatId)) return;
    this.deps.send(chatId, text).catch((e: unknown) => this.deps.log?.warn(`[late-tool] 終わったツールの結果を伝えられませんでした（チャット ${chatId}）: ${errorMessage(e)}`));
  }
}
