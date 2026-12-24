// 記録に残した片付けの結果の文。片付けた直後の知らせ（closingResultLines）と違い、あとで読むので「裏で消しています」のような途中の言い方をしない
import type { ClosingResult } from "@shared/tasks/closing";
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
