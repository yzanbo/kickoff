import "./SubagentStatusText.css";
import { CornerDownRight, Inbox, Play, RotateCcw, Square } from "lucide-react";
import type { SubagentEntry } from "@shared/chat/subagents";
import { providerCan } from "@shared/ai/providers";
import type { ProviderId } from "@shared/settings/types";
import { confirm } from "@/foundation/ui/kit/ask";
import { TICK_ACTIVITY, useNow } from "@/foundation/ui/hooks/useNow";
import { cx } from "@/foundation/ui/lib/cx";
import { isSubagentHalted } from "@/features/subagents/ui/model/subagentList";
import { HAND_OVER_NOW, resumeRequest, retryRequest } from "@shared/chat/prompts";
import { useActionButton, turnsApi, activityOf } from "@/features/chat/ui";

/**
 * サブエージェントの行・タブの見出しの操作。実行中なのに長く動きがないものは「止める」（Claude Code の stopTask。作業中だけ。
 * 止めると中断になり、そこから再開・やり直すができる）。
 * 止まった（失敗・中断）ものは戻すボタン。Kickoff からサブエージェントへは直接送れないので、
 * メインエージェントに頼む: 再開 = SendMessage で止まったところから続ける / やり直す = 同じ依頼で新しく立ち上げ直す。
 * メインエージェントが作業中なら止めずに伝え、作業中でなければすぐ送る（tell の API が決める）。
 * 状態ごとに「いまやること」を 1 つだけ目立たせる（届かなかった報告 = 報告をいま渡す / 止まった = 再開）
 */
export function SubagentActions({
  chatId,
  provider,
  entry,
  busy,
  className,
  onOpen,
}: {
  chatId: number;
  provider: ProviderId;
  entry: SubagentEntry;
  busy: boolean;
  className?: string;
  /** ほかのサブエージェントの中身を開く（やり直した回へ移る。行のキーを渡す） */
  onOpen?: (key: string) => void;
}) {
  // 押してから返るまで押せない（すばやく 2 回押しても、メインエージェントに 1 回だけ頼む）
  const action = useActionButton();
  // 実行中は、長く動きがなくなったかを見直す
  const now = useNow(entry.status === "running" ? TICK_ACTIVITY : null);
  const canClaudeSubagent = providerCan(provider, "claude_code_tools");
  if (entry.status === "running") {
    const stalled = busy && canClaudeSubagent && entry.agentId && activityOf(entry.lastActivityAt, now).level === "stalled";
    return stalled ? <StopStalled chatId={chatId} entry={entry} agentId={entry.agentId!} className={className} /> : null;
  }
  // 報告を送ったのに、起動したエージェントに届かなかった: 次の指示に添えて渡すが、待たずにいま渡すこともできる（本文はコアが添える）
  if (entry.status === "completed" && entry.delivery === "lost" && entry.undeliveredReport) {
    return (
      <span className={cx("subagent-recovery", className)}>
        <button
          type="button"
          className="btn btn-primary"
          title="次の指示を待たずに、届いていなかった報告をメインエージェントにいま渡します（渡さなくても、次に送る指示に自動で添えます）"
          disabled={action.pending("report")}
          onClick={(e) => {
            e.stopPropagation();
            action.press("report", () => turnsApi.sendMessage(chatId, { text: HAND_OVER_NOW, options: {}, attachments: [], when: "now" }), "報告を渡せませんでした");
          }}
        >
          <Inbox size={12} aria-hidden />
          報告をいま渡す
        </button>
        <span className="subagent-recovery-note">次に送る指示にも自動で添えます</span>
      </span>
    );
  }
  // 止まったあと、起動したエージェントが新しいサブエージェントでやり直したもの: 再開・やり直すは仕事が重なるので出さず、やり直した回へ案内する
  const next = entry.supersededBy;
  if (next) {
    return onOpen ? (
      <span className={cx("subagent-recovery", className)}>
        <button
          type="button"
          className="btn"
          title={`「${next.description}」としてやり直しています。その中身を開きます`}
          onClick={(e) => (e.stopPropagation(), onOpen(next.key))}
        >
          <CornerDownRight size={12} aria-hidden />
          やり直した回を見る
        </button>
      </span>
    ) : null;
  }
  if (!isSubagentHalted(entry)) return null;
  const send = (text: string) => turnsApi.sendMessage(chatId, { text, options: {}, attachments: [], when: "now" });
  const resume = (e: React.MouseEvent) => {
    e.stopPropagation();
    const { agentId } = entry;
    if (agentId) action.press("resume", () => send(resumeRequest(agentId, entry.description, { outputLimit: entry.outputLimit })), "再開を頼めませんでした");
  };
  const retry = (e: React.MouseEvent) => {
    e.stopPropagation();
    action.press(
      "retry",
      async () => {
        const ok = await confirm({
          title: `「${entry.description}」をやり直しますか？`,
          message: "同じ依頼で、新しいサブエージェントを最初から動かします（前の回の続きはしません）。途中まで進めた作業を続けるなら「再開」を使ってください。",
          confirmLabel: "やり直す",
        });
        if (ok) await send(retryRequest(entry));
      },
      "やり直しを頼めませんでした",
    );
  };
  return (
    <span className={cx("subagent-recovery", className)}>
      {canClaudeSubagent && entry.agentId && (
        <button type="button" className="btn btn-primary" title="止まったところから続けるよう、メインエージェントに頼みます" disabled={action.pending("resume")} onClick={resume}>
          <Play size={12} aria-hidden />
          再開
        </button>
      )}
      <button type="button" className="btn" title="同じ依頼で最初から立ち上げ直すよう、メインエージェントに頼みます" disabled={action.pending("retry")} onClick={retry}>
        <RotateCcw size={12} aria-hidden />
        やり直す
      </button>
    </span>
  );
}

/** 長く動きのないサブエージェントを止める（報告は届かなくなるので確かめる。止めたら一覧の「再開」「やり直す」で戻せる） */
function StopStalled({ chatId, entry, agentId, className }: { chatId: number; entry: SubagentEntry; agentId: string; className?: string }) {
  const action = useActionButton();
  const stop = (e: React.MouseEvent) => {
    e.stopPropagation();
    action.press(
      "stop",
      async () => {
        const ok = await confirm({
          title: `サブエージェント「${entry.description}」を止めます`,
          message: "長く動きがありません。止めると、このサブエージェントの報告は届きません。止めたあとは「再開」で続きから、「やり直す」で最初から戻せます。ほかの作業とチャットは止まりません。",
          confirmLabel: "止める",
          danger: true,
        });
        if (ok) await turnsApi.stopBackgroundTask(chatId, agentId);
      },
      "サブエージェントを止められませんでした",
    );
  };
  return (
    <span className={cx("subagent-recovery", className)}>
      <button type="button" className="btn" title="長く動きのないこのサブエージェントだけを止めます（チャットは止めない）" disabled={action.pending("stop")} onClick={stop}>
        <Square size={12} aria-hidden />
        止める
      </button>
    </span>
  );
}
