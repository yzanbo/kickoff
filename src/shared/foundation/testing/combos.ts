// 見え方の組を作る（表のテスト・snap-all・e2e が同じ組を使う。テストからだけ使う）。Node・DOM に依存しない
// （snap-all・e2e は画面のページで、開発の Vite から import して読む）。
// 値の一覧の表（項目 → 選べる値）から、基準から 1 項目ずつ変えた組・選んだ項目の掛け合わせ・すべての組を作る。
// 組の名前は基準と違う項目を表の項目の順に「項目=値」で並べたもの（値や組を足しても、前からある組の名前は変わらない）

/** 項目ごとの選べる値（表の項目の順が、組を作る順と名前の順） */
export type ValueTable<S> = { readonly [K in keyof S]: readonly S[K][] };

/** 名前の付いた組 */
export interface Combo<S> {
  name: string;
  state: S;
}

/** 基準と同じ組の名前 */
export const BASE_COMBO = "base";

const keysOf = <S>(table: ValueTable<S>) => Object.keys(table) as (keyof S & string)[];

/** 組の名前（基準と違う項目を、表の項目の順に「項目=値」で並べる。違いがなければ base） */
export function comboName<S>(table: ValueTable<S>, base: S, state: S): string {
  const parts = keysOf(table)
    .filter((k) => state[k] !== base[k])
    .map((k) => `${k}=${String(state[k])}`);
  return parts.length ? parts.join(",") : BASE_COMBO;
}

/** 基準から 1 項目だけを、ほかの値に変えた組（表の項目の順・値の順） */
export function eachOneChanged<S>(table: ValueTable<S>, base: S): Combo<S>[] {
  return keysOf(table).flatMap((k) =>
    table[k]
      .filter((v) => v !== base[k])
      .map((v) => {
        const state = { ...base, [k]: v };
        return { name: comboName(table, base, state), state };
      }),
  );
}

/** 基準の上で、選んだ項目の値をすべて掛け合わせた組（基準と同じ組も含む。前の項目ほど外側で回す） */
export function crossed<S>(table: ValueTable<S>, base: S, keys: readonly (keyof S & string)[]): Combo<S>[] {
  let states: S[] = [base];
  for (const k of keys) states = states.flatMap((s) => table[k].map((v) => ({ ...s, [k]: v })));
  return states.map((state) => ({ name: comboName(table, base, state), state }));
}

/** 表のすべての組（すべての項目の掛け合わせ。基準は表の各項目の最初の値） */
export function allCombos<S>(table: ValueTable<S>): Combo<S>[] {
  const keys = keysOf(table);
  const base = Object.fromEntries(keys.map((k) => [k, table[k][0]])) as S;
  return crossed(table, base, keys);
}

/**
 * 同じとみなす組を除く（前に出た組を残す）。seen は初めから出たことにする組（基準を渡すと、基準と同じになる組も除く）。
 * same は見え方が同じか（効かない項目を変えただけの組を重なりとして除くため）
 */
export function distinctCombos<S>(combos: readonly Combo<S>[], same: (a: S, b: S) => boolean, seen: readonly S[] = []): Combo<S>[] {
  const kept: S[] = [...seen];
  return combos.filter((c) => {
    if (kept.some((s) => same(s, c.state))) return false;
    kept.push(c.state);
    return true;
  });
}

/** 名前を付けた組を、基準に重ねて作る（手で書く組。項目と値の名前だけを書く） */
export function namedCombo<S>(table: ValueTable<S>, base: S, patch: Partial<S>): Combo<S> {
  const state = { ...base, ...patch };
  return { name: comboName(table, base, state), state };
}
