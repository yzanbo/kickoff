// ⌘R（いま見ているものを取り直す）で押す取り直すボタンの選び方（純粋。DOM は refreshKey.ts）

/**
 * ピントのある所（anchor）にいちばん近い候補の番号。道のりは範囲の根の下からその要素までの祖先の並び（要素を含む）で、
 * 先頭から anchor の道のりと同じものが長いほど近い（同じ入れ物の奥で並んでいる）。同じ近さなら前のもの（DOM の順。見出しにある範囲全体のボタンが先に来る）。
 * 候補がなければ null
 */
export function nearestIndex<T>(anchorPath: readonly T[], candidatePaths: readonly (readonly T[])[]): number | null {
  let best: number | null = null;
  let bestShared = -1;
  candidatePaths.forEach((path, i) => {
    let shared = 0;
    while (shared < path.length && shared < anchorPath.length && path[shared] === anchorPath[shared]) shared++;
    if (shared > bestShared) {
      best = i;
      bestShared = shared;
    }
  });
  return best;
}
