// 資料のウィンドウ（タスクの資料のノートをタブで並べる、プロジェクトごとの別ウィンドウ）の決まり（純粋。つなぐのは docsWindow.ts）

/** タブがあった欄が空になったか（最後のタブを閉じたらウィンドウごと閉じる。開いたばかりでまだタブが届いていない間は閉じない） */
export const emptiedOut = (before: number, after: number): boolean => before > 0 && after === 0;

/** ウィンドウの名前（プロジェクトの名前が分からなければ「資料」だけ） */
export const docsWindowTitle = (projectName: string | undefined): string => (projectName ? `資料 — ${projectName}` : "資料");
