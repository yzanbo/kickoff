// メインが受け取られるまで持つ「画面に開かせたいもの」（src/foundation/desktop/app/openRequest.ts）を引いて開く。
// ウィンドウを作り直したばかりの画面は知らせを受け損ねるので、始めたときと知らせのたびに引く（引いたら消える）

/**
 * 頼みを受け始める（やめるときは返り値を呼ぶ。やめたあとに届いた答えは開かない）。take はまだ受け取っていない行き先（なければ null）、
 * onRequested は「引きに来て」の知らせ（やめる関数を返す）
 */
export function startOpenRequest<T>(take: () => Promise<T | null>, onRequested: (fn: () => void) => (() => void) | undefined, open: (target: T) => void): () => void {
  let alive = true;
  const pull = () =>
    void take().then((target) => {
      if (alive && target !== null) open(target);
    });
  pull();
  const off = onRequested(pull);
  return () => {
    alive = false;
    off?.();
  };
}
