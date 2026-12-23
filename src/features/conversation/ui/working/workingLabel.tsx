import type { ReactNode } from "react";
import { TICK_ACTIVITY, TICK_SECOND, useNow } from "@/foundation/ui/hooks/useNow";
import type { ChatEvent } from "@shared/chat/chatEvent";
import type { ChatLive } from "@shared/chat/chatLive";
import type { Chat } from "@shared/chat/types";
import type { SubagentEntry } from "@shared/chat/subagents";
import { backgroundWaitLabel, countBackground } from "@/features/conversation/ui/background/backgroundText";
import { RetryLabel } from "./ConnectionStatus";
import { isInheriting } from "./workPhase";
import { compactingLabel } from "@/features/compact/ui";
import type { TimelineItem } from "@/features/conversation/ui/timelineItems";
import { activityOf, activityText, type Activity } from "@/features/chat/ui";

/** 作業中のチャットの動きの様子（最後に何かが届いてからの時間と、長く動きのないサブエージェント） */
export interface ChatActivity {
  parent: Activity;
  stalled: SubagentEntry[];
}

/**
 * 作業中の行の文（止めている・通信を再試行している・会話を圧縮している・返答を書いている・ツールを実行中・考えている）と、動きの様子。
 * streaming: 書いている途中の返答があるか、live: 作業中の様子（停止中・再試行・圧縮中・裏の作業）
 */
export function workingLabel(chat: Chat, last: TimelineItem | undefined, streaming: boolean, live: ChatLive, runningAgents: number, activity: ChatActivity): ReactNode {
  if (live.stopping) return "停止中…";
  // 子チャットで親の会話を写している（写し終えたら送る。親の会話が長いと数十秒かかる）
  if (isInheriting(live)) return "親の会話を引き継いでいます（会話が長いと数十秒かかります）";
  if (live.retry) return <RetryLabel retry={live.retry} agents={Math.max(runningAgents, countBackground(live.background).agents)} />;
  // 会話を要約して、コンテキストを空けている（手で圧縮した・上限に近づいて自動で。終わると続きを始める）
  if (live.compacting !== null) return compactingLabel(live.compacting.trigger);
  // 長く動きのないサブエージェント（親はその終わりを待っている）。ほかの文より先に知らせる
  if (activity.stalled.length > 0) return <StalledAgentsLabel agents={activity.stalled} />;
  const pendingTool =
    last?.kind === "tools"
      ? last.tools[last.tools.length - 1]
      : last?.kind === "subagent" || last?.kind === "visual" || last?.kind === "createdChild"
        ? last.call
        : undefined;
  const base = (() => {
    // 図（show_visual / update_visual）の中身を書いている（長いので、書き終えるまで図の項目は出ない）
    if (live.drawing_visual) return "図を描いています";
    if (streaming) return "返答を書いています";
    // 起動したサブエージェントの終わりを待っている（待つ形で結果がまだ・並べて起動したほかのものが実行中。その様子はカードに出る）
    if (last?.kind === "subagent" && (!last.call.result || runningAgents > 0)) return "サブエージェントの終わりを待っています";
    if (pendingTool && !pendingTool.result) return "ツールを実行中";
    // 返答を書き終えたあと、裏で動いている作業（サブエージェント・コマンド）の終わりを待っている（Claude Code が知らせる一覧で、種類と名前を出す）
    const waitingBackground = backgroundWaitLabel(live.background);
    if (waitingBackground) return waitingBackground;
    // 裏の作業の一覧からは待っていると言えないとき（一覧の知らせがない・返答の終わりの前）: 返答を書いたあと、動いているサブエージェントの終わりを待っている（指示待ちではない。ここで止めると一緒に止まる）
    if (runningAgents > 0 && last?.kind === "event" && last.event.type === "text") return `裏で動いているサブエージェント ${runningAgents} 件の終わりを待っています`;
    return null;
  })();
  const toolName = pendingTool && !pendingTool.result ? pendingTool.use.data.name : undefined;
  const note = activityText(activity.parent, toolName);
  return (
    <>
      {base ?? <ThinkingWords since={lastActivityAt(last) ?? chat.turn_started_at} />}
      {note && <span className={activity.parent.level === "stalled" ? "activity-stalled" : "muted"}> · {note}</span>}
    </>
  );
}

/** 長く動きのないサブエージェントを、作業中の行で知らせる（「サブエージェント『調査』が 12 分動いていません（ほか 1 件）」） */
function StalledAgentsLabel({ agents }: { agents: SubagentEntry[] }) {
  const now = useNow(TICK_ACTIVITY);
  const [first] = agents;
  const minutes = activityOf(first.lastActivityAt, now).minutes;
  return (
    <span className="activity-stalled">
      サブエージェント「{first.description}」が {minutes} 分動いていません{agents.length > 1 ? `（ほか ${agents.length - 1} 件）` : ""}
    </span>
  );
}

/** いちばん最後に動いた時刻（最後の発言・ツールの結果）。考え始めた時刻として使う */
function lastActivityAt(item: TimelineItem | undefined): string | null {
  if (!item) return null;
  if (item.kind === "event" || item.kind === "subagentEnd") return item.event.created_at;
  if (item.kind === "visual") return item.call ? (item.call.result ?? item.call.use).created_at : (item.visual?.created_at ?? null);
  const call = item.kind === "tools" ? item.tools[item.tools.length - 1] : item.call;
  return (call.result ?? call.use).created_at;
}

/** 考えている間の文を、考え始めてからの時間で変える（長く考えていることが分かるように） */
const THINKING_WORDS: [number, string][] = [
  [60_000, "じっくり考えています"],
  [20_000, "まだ考えています"],
  [0, "考えています"],
];

function ThinkingWords({ since }: { since: string | null }) {
  const now = useNow(TICK_SECOND);
  const ms = since ? now - new Date(since).getTime() : 0;
  return <>{THINKING_WORDS.find(([after]) => ms >= after)![1]}</>;
}

/** いちばん新しい作業の終わり（result）のイベント ID（なければ 0） */
export function lastResultIdOf(events: ChatEvent[]): number {
  for (let i = events.length - 1; i >= 0; i--) if (events[i].type === "result") return events[i].id;
  return 0;
}
