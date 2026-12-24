// AI に見せる完了待ちの行（純粋な関数）。指示に添える文脈は粗く（まだ・完了・取消・見つからない）、read_task は相手の名前と状態まで出す。
// 文脈に細かい状態を書くと、相手の状態が動くたびに文が変わり、待つ側の文脈を丸ごと送り直すことになるため（turnParts.ts）
import { formatTaskNumber } from "@shared/chat/chatTask";
import { openWaitsOf, waitText } from "@shared/chat/chatWaits";
import { WAITS_BEFORE_MERGE } from "@shared/tasks/promptRules";
import type { TaskSummary } from "@shared/tasks/types";
import type { TaskWait } from "@shared/tasks/waits";

const roughState = (w: TaskWait): string => (w.state === null ? "見つからない" : w.state === "done" ? "完了" : w.state === "cancelled" ? "取消" : "まだ");

/** 待ちの行（付いていなければ空）。済んでいない相手がいれば、main に入れない決まりを添える */
export function waitLines(t: Pick<TaskSummary, "state" | "waits">, use: "context" | "read"): string[] {
  if (t.waits.length === 0) return [];
  const lineOf = (w: TaskWait): string => {
    const target = use === "read" ? waitText(w) : `${formatTaskNumber(w.number)}（${roughState(w)}）`;
    return `  - ${target}${w.reason === null ? "" : ` — ${w.reason.replace(/\s*\n\s*/g, " ")}`}`;
  };
  return ["- 完了待ち（このタスクが完了を待っているタスク）:", ...t.waits.map(lineOf), ...(openWaitsOf(t).length > 0 ? [`- ${WAITS_BEFORE_MERGE}`] : [])];
}
