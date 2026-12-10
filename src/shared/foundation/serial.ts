/** キーごとに 1 つずつ流す仕事（返すのは仕事の結果。失敗もそのまま返す） */
export type Serial<K> = <T>(key: K, work: () => Promise<T>) => Promise<T>;

/**
 * キーごとに 1 つずつ流す（前の仕事が終わってから — 失敗でも — 次を始める）。同じものへの書き込みで古い中身があとから書かれない・
 * 同じ番号を 2 つに付けないなど、重ねると壊れる仕事を並べる
 */
export function createSerial<K>(): Serial<K> {
  const tails = new Map<K, Promise<unknown>>();
  return (key, work) => {
    const run = (tails.get(key) ?? Promise.resolve()).then(() => work());
    const tail = run.catch(() => undefined);
    tails.set(key, tail);
    // 待つ仕事がなくなったキーは覚えておかない（キーが増え続けないように）
    void tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    return run;
  };
}
