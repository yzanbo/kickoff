import type { ProviderCallbacks } from "@/features/ai/core/providers/types";
import { setCompacting } from "@/features/ai/core/providers/shared/events";
import type { ContentBlock, StopReason } from "./protocol";
import type { UpdateState } from "./updates";

/** 手で頼んだ圧縮で頼むコマンドの名前（ACP には圧縮のメソッドがないので、エージェントの / のコマンドとして文で頼む） */
const COMPACT_COMMAND = "compact";

/**
 * 手で頼んだ圧縮（チャット欄の圧縮のボタン・送信待ちの圧縮の行・/compact）の 1 回の実行。
 * 送るのは "/compact" の文だけ（作業ごとの文脈・システムプロンプト・画像を前に付けると、コマンドとして読まれない）。
 * 圧縮の知らせ（compaction_update）が来ないエージェント（agy は空の返答で終わるだけ）では、/ のコマンドに compact を知らせていて、
 * 指示が end_turn で終わったときに、Kickoff が「圧縮しました」の記録を出す（Claude Code の圧縮と同じ記録の形。要約の記録を先に出してから圧縮中を外す）
 */
export function manualCompaction(state: UpdateState, cb: Pick<ProviderCallbacks, "emit" | "compacting">, now: () => number = Date.now) {
  const startedAt = now();
  // 始めたときの大きさ（続きを開いたときにエージェントが知らせていれば）
  const before = state.usage?.used ?? null;
  setCompacting(state, cb, true);
  return {
    blocks: [{ type: "text", text: `/${COMPACT_COMMAND}` }] satisfies ContentBlock[],
    /** 指示が終わった（commands: そのエージェントが知らせた / のコマンドの名前） */
    finish(stop: StopReason, commands: string[]): void {
      if (stop === "end_turn" && commands.includes(COMPACT_COMMAND) && !state.compacted) {
        // 前後が分かれば前後を、分からなければいまの数だけを残す（Codex の手での圧縮と同じ）
        const after = state.usage?.used ?? before ?? 0;
        const tokens = before !== null && before !== after ? { pre_tokens: before, post_tokens: after } : { pre_tokens: after };
        cb.emit({ type: "compact", trigger: "manual", ...tokens, duration_ms: Math.max(0, now() - startedAt) });
      }
      setCompacting(state, cb, false);
    },
  };
}
