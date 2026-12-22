// このウィンドウで GitHub に書いた（コメント・ラベル・閉じる・マージなど）回数をプロジェクトごとに数え、同じ PR・Issue の状態を別に出している所
// （タスク関連ウィンドウの一覧）が聞き直せるようにする。ほかのウィンドウで書いた分は、ウィンドウに戻ったときの取り直しが拾う
import { createCell, useCell } from "@/foundation/ui/store";

const writes = createCell<ReadonlyMap<number, number>>(new Map());

/** 書いたことを数える */
export const noteGitHubWrite = (projectId: number): void => writes.set((m) => new Map(m).set(projectId, (m.get(projectId) ?? 0) + 1));

/** 書いた回数（取り直しのキーに入れる） */
export const useGitHubWrites = (projectId: number): number => useCell(writes, (m) => m.get(projectId) ?? 0);
