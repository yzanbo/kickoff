// 記録に残した片付けの結果の文。片付けた直後の知らせ（closingResultLines）と違い、あとで読むので「裏で消しています」のような途中の言い方をしない
import type { ClosingResult } from "@shared/tasks/closing";
import type { TaskEvent } from "@shared/tasks/history";
import { archivedLines, closingFailureLine, keptChatsLines, removedLines } from "./closingModel";

/** 片付けの 1 回分の文（済んだこと → できなかったこと → 残したチャット）。GitHub 側は裏で消すので、消し終えたとは言わない */
export function closingRecordLines(result: ClosingResult): { done: string[]; left: string[] } {
  const { removed, remotes_started, archived, dropped, failures, kept_chats } = result;
  return {
    done: [
      ...removedLines(removed),
      ...(remotes_started.length > 0 ? [`GitHub 側のブランチを消し始めました: ${remotes_started.join("・")}`] : []),
      ...archivedLines(archived),
      ...(dropped > 0 ? [`${dropped} 件の再開を取り消しました`] : []),
    ],
    left: [...failures.map(closingFailureLine), ...keptChatsLines(kept_chats)],
  };
}

/** 「完了」「取消」の欄に出すもの（at = その状態になった日時。done・left は片付けの文で、片付けの記録がなければ空） */
export interface TaskOutcome {
  at: string;
  done: string[];
  left: string[];
}

/** 何回かに分けた片付けをまとめた結果。済んだことは全部の分、できなかったことと残したチャットは最後の分だけ（やり直して片付いたものを「できなかった」と出さない） */
function mergedClosing(results: readonly ClosingResult[], last: ClosingResult): ClosingResult {
  const removed = new Map(results.flatMap((r) => r.removed).map((item) => [`${item.kind}:${item.name}`, item]));
  return {
    removed: [...removed.values()],
    remotes_started: [...new Set(results.flatMap((r) => r.remotes_started))],
    dropped: results.reduce((n, r) => n + r.dropped, 0),
    archived: results.reduce((n, r) => n + r.archived, 0),
    kept_chats: last.kept_chats,
    failures: last.failures,
  };
}

/**
 * 「完了」「取消」の欄の日時と、片付けの文。出すのは、最後に完了確認（取消なら取消）へ入ってからの片付けだけ（前の回のものは「記録」の欄で見る）。
 * 完了の片付けの記録は状態を移したあとに書かれるので、「完了へ移した記録まで」では選ばない。始まりの記録がなければ（控えから取り込んだタスクなど）日時だけ
 */
export function outcomeOf(events: readonly TaskEvent[], state: "done" | "cancelled", stateChangedAt: string): TaskOutcome {
  // 取消から完了へ戻すと stateChangedAt は戻した時刻になるので、完了にした記録があればその日時を出す
  const finished = state === "done" ? events.findLast(({ detail: d }) => d.kind === "state" && d.from === "done_checking" && d.to === "done") : undefined;
  const at = finished?.created_at ?? stateChangedAt;
  const start = events.findLastIndex(({ detail: d }) => d.kind === "state" && d.to === (state === "done" ? "done_checking" : "cancelled"));
  const results = start < 0 ? [] : events.slice(start).flatMap(({ detail: d }) => (d.kind === "closing" && d.to === state ? [d.result] : []));
  const last = results.at(-1);
  if (last === undefined) return { at, done: [], left: [] };
  const merged = mergedClosing(results, last);
  // 状態を移せなかった失敗は、いま完了している欄には出さない
  const failures = merged.failures.filter((f) => state !== "done" || f.kind !== "state");
  return { at, ...closingRecordLines({ ...merged, failures }) };
}
