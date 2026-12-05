// 同時に流す仕事の数を絞る関数（全部のプロジェクトに git などの外部コマンドを流すとき、プロジェクトの数だけ一度に起こさないため）

/** 同時に limit 個まで fn を流す関数（空くまで待たせ、待たせた順に流す。空いた枠は待っているものにそのまま渡す。失敗しても枠を空ける） */
export function limiter(limit: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    if (active < limit) active++;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await fn();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}
