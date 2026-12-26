// 初めて使うときに 1 回だけ読み込む関数を作る（大きな部品・ライブラリ）。同時に頼まれても 1 回にまとめる。
// 失敗は覚えない: 覚えると、たまたま 1 回読めなかっただけで、開き直すまで使えなくなる
export function loadOnce<T>(load: () => Promise<T>): () => Promise<T> {
  let loading: Promise<T> | undefined;
  return () => {
    if (loading) return loading;
    const mine = load();
    loading = mine;
    mine.catch(() => {
      if (loading === mine) loading = undefined;
    });
    return mine;
  };
}
