// 裏の作業の文（純粋。作業中の行と、止める前の確かめのダイアログ backgroundLabel.ts が使う）
import type { BackgroundState, BackgroundTask } from "@shared/ai/turnEvents";
import type { WorkflowRunData } from "@shared/ai/workflowRun";
import { hasResumeKeys } from "@shared/chat/workflows";

/** 種類ごとの呼び名 */
const KIND_LABELS: Record<BackgroundTask["kind"], string> = { agent: "サブエージェント", command: "コマンド", workflow: "ワークフロー", other: "作業" };

/** 名前は 2 件まで並べ、残りは数で添える（作業中の行を長くしすぎない） */
function namesOf(tasks: BackgroundTask[]): string {
  const names = tasks.slice(0, 2).map((t) => t.description || KIND_LABELS[t.kind]);
  return tasks.length > 2 ? `${names.join("・")} ほか ${tasks.length - 2} 件` : names.join("・");
}

/**
 * 返答を書き終えて、裏の作業の終わりを待っているときの作業中の行の文
 * （「返答は終わりました。裏で動いているサブエージェント 1 件（調査）とコマンド 1 件（npm run dev）の終わりを待っています」）。
 * 待っていなければ undefined
 */
export function backgroundWaitLabel(state: BackgroundState | null): string | undefined {
  if (!state?.replied || state.tasks.length === 0) return undefined;
  const parts = (["agent", "workflow", "command", "other"] as const)
    .map((kind) => state.tasks.filter((t) => t.kind === kind))
    .filter((tasks) => tasks.length > 0)
    .map((tasks) => `${KIND_LABELS[tasks[0].kind]} ${tasks.length} 件（${namesOf(tasks)}）`);
  return `返答は終わりました。裏で動いている${parts.join("と")}の終わりを待っています`;
}

/** 裏で動いている作業の数を、種類ごとに数える（止める前の確かめに使う） */
export function countBackground(state: BackgroundState | null): { agents: number; workflows: number; commands: number } {
  const tasks = state?.tasks ?? [];
  const [agents, workflows] = (["agent", "workflow"] as const).map((kind) => tasks.filter((t) => t.kind === kind).length);
  return { agents, workflows, commands: tasks.length - agents - workflows };
}

/** 裏の作業 1 件だけを止める前の確かめの文（止めると報告が届かなくなるものだけ。null = 聞かずに止める）。run: ワークフローの記録（なければ、再開できるとは書かない） */
export function stopTaskText(task: BackgroundTask, run?: WorkflowRunData): { title: string; message: string } | null {
  if (task.kind === "agent") {
    return { title: `サブエージェント「${task.description}」を止めます`, message: "止めると、このサブエージェントの報告は届きません。ほかの作業とチャットは止まりません。" };
  }
  if (task.kind === "workflow") {
    return {
      title: `ワークフロー「${task.description}」を止めます`,
      message: `止めると、動いているサブエージェントも止まり、このワークフローの報告は届きません。${run && hasResumeKeys(run) ? "止めたあとは、会話の中の「再開」で続きから戻せます。" : ""}ほかの作業とチャットは止まりません。`,
    };
  }
  return null;
}

/**
 * 作業を止める前の確かめの文（裏で動いているサブエージェント・ワークフロー・コマンドがなければ null = 聞かずに止める）。
 * runningAgents: サブエージェントの一覧の行から数えた動いている数（裏の作業の一覧の知らせがまだないときに使う。
 * Claude Code は手前で動かすサブエージェントを裏の作業の一覧に出さないため）
 */
export function stopAgentsText(background: BackgroundState | null, runningAgents: number, action: string): { title: string; message: string; confirmLabel: string } | null {
  const counted = countBackground(background);
  const agents = background ? counted.agents : runningAgents;
  const { workflows } = counted;
  const what = [agents > 0 ? `サブエージェント ${agents} 件` : null, workflows > 0 ? `ワークフロー ${workflows} 件` : null, counted.commands > 0 ? `コマンド ${counted.commands} 件` : null].filter(Boolean).join("・");
  if (!what) return null;
  return {
    title: `裏で動いている${what}も止まります`,
    message: `${action}と、いまの作業と一緒に、裏で動いている${what}も止まり、サブエージェント${workflows > 0 ? "とワークフロー" : ""}の報告は届きません。終わるまで待つときは、キャンセルして「あとで」で送ってください。`,
    confirmLabel: action,
  };
}
