// 作業場所（ワークツリー）での絞り込み。値は "all" がすべて、"" が本体、それ以外はワークツリーのフォルダ（選択欄の値）

/**
 * ボードごとに選んだ値（鍵はプロジェクトの ID。全プロジェクトのボードは "all"）。
 * ボードの部品はプロジェクトを移っても作り直されないので、1 つの値で持つと、ほかのプロジェクトのワークツリーで絞ったままになる
 */
export type WorktreePicks = Readonly<Record<string, string>>;

const boardKey = (projectId: number | undefined) => String(projectId ?? "all");

/** そのボードの選びを変える */
export const pickWorktree = (picks: WorktreePicks, projectId: number | undefined, value: string): WorktreePicks => ({ ...picks, [boardKey(projectId)]: value });

/**
 * 効いている値（選択欄に出す値と、チャットを絞る値は、どちらもこれ）。選んだワークツリーが候補にないとき（片付けた・そこで動くチャットがなくなった）は「すべて」とみなす
 * （候補がなければ選択欄も出ないので、1 件も出ないまま外せなくなる）。選びそのものは消さない（一覧の読み直しの間も候補がなくなるため。候補に戻ればまた効く）
 */
export function shownWorktree(picks: WorktreePicks, projectId: number | undefined, choices: readonly { path: string }[]): string {
  const picked = picks[boardKey(projectId)] ?? "all";
  return picked === "" || choices.some((c) => c.path === picked) ? picked : "all";
}
