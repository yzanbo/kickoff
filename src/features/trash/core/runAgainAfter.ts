/**
 * 動いている間に頼まれたら、終わってからもう 1 回だけ流す（待っている頼みは 1 つにまとめる）。動いている分は頼まれる前の様子で数えているので、
 * その結果で済ませると、頼んだときの分を取りこぼす
 */
export function runAgainAfter(run: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | null = null;
  let again: Promise<void> | null = null;
  const start = (): Promise<void> => {
    if (running) {
      const rerun = () => {
        again = null;
        return start();
      };
      // 動いている分が失敗しても、待っている頼みは流す
      again ??= running.then(rerun, rerun);
      return again;
    }
    running = run().finally(() => {
      running = null;
    });
    return running;
  };
  return start;
}
