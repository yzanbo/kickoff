// もうないチャットを、チャットの一覧と比べて探す（切れていた間に消えたチャットの書きかけを、つながったときに片付ける。Mac の画面とスマホ）

/**
 * ids のうち、もうない（完全に消えた・ゴミ箱に入れた）チャット。ids は一覧を読む前に控えたものを渡す
 * （読んでいる間に作ったチャットを、ないものと取り違えない）。一覧を読めなければ投げる（ないものとしない）
 */
export async function findGoneChats(ids: readonly number[], list: (archived: boolean) => Promise<readonly { id: number }[]>): Promise<number[]> {
  let left = [...ids];
  // アーカイブ済みは数が多いので、アーカイブしていないものだけでは足りないときに読む
  for (const archived of [false, true]) {
    if (left.length === 0) return [];
    const alive = new Set((await list(archived)).map((c) => c.id));
    left = left.filter((id) => !alive.has(id));
  }
  return left;
}
