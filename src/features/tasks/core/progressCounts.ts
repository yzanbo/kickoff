// 進みに数える数を選ぶ（純粋）: タスクの一覧の行（summaries.ts）とチャットに添える進み（chatProgress.ts）が同じ数を出すように、選び方をここに 1 つだけ置く
import type { TaskState } from "@shared/chat/chatTask";
import type { FindingCounts } from "@shared/tasks/findings";
import { progressCountsList, progressKindOf } from "@shared/tasks/steps";
import type { StepCount } from "./db/steps";
import type { ViewpointCount } from "./db/viewpoints";

/** 数の読み方（その状態で数えるもの 1 つだけを読む） */
export interface ProgressReads {
  /** いまのリストのステップ */
  list(): StepCount | undefined;
  /** レビュー中の側のレビューの観点 */
  viewpoints(): ViewpointCount | undefined;
  /** 仕様レビュー修正中の、修正の記録の対象の指摘 */
  fixTargets(): Pick<FindingCounts, "fixTotal" | "fixDone">;
}

export interface ProgressCounts {
  checked: number;
  total: number;
  /** 数えたリスト（リストを数えない状態は null） */
  list: StepCount["list"] | null;
}

/** その状態で進みに数える数（数えない状態・数えるものがまだないときは null） */
export function progressCountsOf(state: TaskState, read: ProgressReads): ProgressCounts | null {
  switch (progressKindOf(state)) {
    case "viewpoints": {
      const found = read.viewpoints();
      return found ? { checked: found.checked, total: found.total, list: null } : null;
    }
    case "fix_targets": {
      const { fixTotal, fixDone } = read.fixTargets();
      return { checked: fixDone, total: fixTotal, list: null };
    }
    case "list": {
      // いまのリストが、その状態で AI が進めている作業のリストと違う種類なら数えない（progressCountsList）
      const found = read.list();
      return found && progressCountsList(state, found.list.kind) ? { checked: found.checked, total: found.total, list: found.list } : null;
    }
    case null:
      return null;
  }
}
