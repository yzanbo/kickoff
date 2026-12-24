// タスクの一覧のまとまりの開閉の計算。覚えている開閉（ui:fold）に、目立たせる行のあるまとまりの一時的な開きと、押して畳んだ印を重ねる。
// 一時的な開きと印の覚え（FoldMemo）はウィンドウごとに 1 つ（./foldMemo.ts）で、新しいチャットが見えたときだけ作り直す
import { hasStateHeads, taskPhaseOf, type TaskPhase } from "@shared/chat/chatTask";
import { isUnder, remapPrefix } from "@shared/foundation/path";
import type { TaskState, TaskSummary } from "@shared/tasks/types";
import type { CandidateMove } from "@/features/tasks/ui/candidateMoveModel";

/** まとまりの開閉の覚え（ui:fold の place "tasks" の中のキー。プロジェクトごとに覚える） */
export const foldKey = {
  pending: (projectId: number) => `${projectId}:pending`,
  closed: (projectId: number) => `${projectId}:candidates-closed`,
  heading: (projectId: number, heading: string) => `${projectId}:heading:${heading}`,
  phase: (projectId: number, phase: TaskPhase) => `${projectId}:phase:${phase}`,
  /** 状態の小見出し（小見出しを出す大グループの状態だけ。完了・取消は大グループの見出しのキー） */
  state: (projectId: number, state: TaskState) => `${projectId}:state:${state}`,
};

/** フォルダが動いたあとの覚えのキー（中のフォルダも。関係なければ同じキー・なくなったら null）。候補 1 件の動きでは、どのキーも変わらない */
export function movedFoldKey(key: string, { projectId, from, to, toProjectId }: CandidateMove): string | null {
  const head = foldKey.heading(projectId, "");
  const heading = key.startsWith(head) ? key.slice(head.length) : null;
  if (heading === null || !isUnder(heading, from)) return key;
  return to === null ? null : foldKey.heading(toProjectId, remapPrefix(heading, from, to));
}

/** 一時的な開きと押して畳んだ印の覚え（キーは foldKey。プロジェクトを含むので、ほかのプロジェクトの一覧には効かない） */
export interface FoldMemo {
  /** 作り直したときに見えていたチャット（中央のチャット＋右の欄の子チャット）。この中にないチャットが見えたら作り直す */
  seen: readonly number[];
  /** 作り直してから、目立たせる行が入ったまとまり（行が出ていっても、作り直すまで開いたまま） */
  opened: readonly string[];
  /** 作り直してから押して畳んだまとまり（目立たせる行があっても開かない） */
  pressed: readonly string[];
}

export const EMPTY_FOLD_MEMO: FoldMemo = { seen: [], opened: [], pressed: [] };

/**
 * 見えているチャットに、作り直したときに見えていなかったチャットがあれば作り直す（一時的な開きと印を捨てる）。
 * 減っただけ（右の欄を閉じた・ボードを開いた）・同じなら前の覚えのまま。A → B → A は、戻った A が B のときに見えていないので作り直す
 */
export function rebuildFoldMemo(memo: FoldMemo, visible: readonly number[]): FoldMemo {
  return visible.some((id) => !memo.seen.includes(id)) ? { seen: visible, opened: [], pressed: [] } : memo;
}

/**
 * 目立たせる行のあるまとまり（大グループの見出しと、その下に出す状態の小見出し）。検索で絞る前のタスクから求める
 * （検索で絞っても開き方を変えない）。並びは文字の順（同じまとまりなら同じ並びにして、足すかどうかを並びの文字で比べる）
 */
export function highlightFoldKeys(tasks: readonly Pick<TaskSummary, "number" | "state">[], highlighted: ReadonlySet<number>, projectId: number): string[] {
  const keys = new Set<string>();
  for (const task of tasks) {
    if (!highlighted.has(task.number)) continue;
    const phase = taskPhaseOf(task.state);
    keys.add(foldKey.phase(projectId, phase));
    if (hasStateHeads(phase)) keys.add(foldKey.state(projectId, task.state));
  }
  return [...keys].sort();
}

/** 覚えに、一時的に開いたまとまりを足す（どれももうあれば同じ覚え） */
export function addOpened(memo: FoldMemo, keys: readonly string[]): FoldMemo {
  const added = keys.filter((key) => !memo.opened.includes(key));
  return added.length > 0 ? { ...memo, opened: [...memo.opened, ...added] } : memo;
}

/** 見出しを押したあとの覚え（shown = 押す前に見えていた開閉。畳んだら押して畳んだ印を付け、開いたら外す） */
export function pressFold(memo: FoldMemo, key: string, shown: boolean): FoldMemo {
  const marked = memo.pressed.includes(key);
  if (shown) return marked ? memo : { ...memo, pressed: [...memo.pressed, key] };
  return marked ? { ...memo, pressed: memo.pressed.filter((k) => k !== key) } : memo;
}

/**
 * 見える開閉: 検索の間はいつも開く。ほかは、覚えている開閉が開くか、押して畳んだ印がなく一時的に開いていれば開く。
 * 印が止めるのは一時的な開きだけ（覚え ui:fold はほかのウィンドウの書き込みでもそろうので、ほかのウィンドウで開いた見出しはここでも開く。
 * このウィンドウで押して畳むと覚えにも「閉じる」を書くので、印があって覚えが開くのは、ほかのウィンドウが開いたときだけ）
 */
export function foldShownOpen(fold: { searching: boolean; pressed: boolean; remembered: boolean; temporary: boolean }): boolean {
  return fold.searching || fold.remembered || (!fold.pressed && fold.temporary);
}
