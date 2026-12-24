/**
 * ボードごとに選んだ値（作業場所・検索の語。鍵はプロジェクトの ID で、全プロジェクトのボードは "all"）。
 * ボードの部品はプロジェクトを移っても作り直されないので、1 つの値で持つと、前のプロジェクトのワークツリーや語で絞ったままになる
 */
export type BoardPicks = Readonly<Record<string, string>>;

const boardKey = (projectId: number | undefined) => String(projectId ?? "all");

/** そのボードの値（まだ選んでいなければ undefined） */
export const pickOf = (picks: BoardPicks, projectId: number | undefined): string | undefined => picks[boardKey(projectId)];

/** そのボードの値を変える */
export const withPick = (picks: BoardPicks, projectId: number | undefined, value: string): BoardPicks => ({ ...picks, [boardKey(projectId)]: value });
