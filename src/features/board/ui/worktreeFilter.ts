// 作業場所（ワークツリー）での絞り込み。値は "all" がすべて、"" が本体、それ以外はワークツリーのフォルダ（選択欄の値）

/**
 * 効いている値（選択欄に出す値と、チャットを絞る値は、どちらもこれ）。picked はそのボードで選んだ値（まだ選んでいなければ undefined）。選んだワークツリーが候補にないとき（片付けた・そこで動くチャットがなくなった）は「すべて」とみなす
 * （候補がなければ選択欄も出ないので、1 件も出ないまま外せなくなる）。選びそのものは消さない（一覧の読み直しの間も候補がなくなるため。候補に戻ればまた効く）
 */
export function shownWorktree(picked: string | undefined, choices: readonly { path: string }[]): string {
  return picked !== undefined && (picked === "" || choices.some((c) => c.path === picked)) ? picked : "all";
}
