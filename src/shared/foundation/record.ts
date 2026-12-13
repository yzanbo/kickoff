// 鍵で引くものの確かめと片付け（純粋）: ID をキーにした表（JSON のオブジェクト。画面とスマホが残す書きかけの表で同じものを使う）と、鍵の重ならない一覧

/** 配列でないオブジェクトか（JSON の表として読めるか） */
export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 表として読む（表でなければ空の表。外から届いた形の欄を、ないものとして読み進められるように） */
export const asRecord = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {});

/** 表の項目を parseItem で読み直す（表でなければ undefined。null の項目 = 形の合わない項目は捨てる） */
export function parseRecord<T>(value: unknown, parseItem: (item: unknown) => T | null): Record<string, T> | undefined {
  if (!isRecord(value)) return undefined;
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, item]) => {
      const parsed = parseItem(item);
      return parsed === null ? [] : [[key, parsed] as const];
    }),
  );
}

/** keep にあるキーの項目だけを残す（一覧から消えたものの書きかけを片付ける。変わらなければ同じ表を返し、書き戻しを省けるように） */
export function keepKeys<T>(table: Readonly<Record<string, T>>, keep: ReadonlySet<string>): Readonly<Record<string, T>> {
  const keys = Object.keys(table);
  if (keys.every((key) => keep.has(key))) return table;
  return Object.fromEntries(keys.filter((key) => keep.has(key)).map((key) => [key, table[key]] as const));
}

/** 鍵が同じものは先にあるほうだけを残す（並びは保つ。鍵は文字か数で比べる） */
export function uniqueBy<T>(items: Iterable<T>, keyOf: (item: T) => string | number): T[] {
  const seen = new Set<string | number>();
  const out: T[] = [];
  for (const item of items) {
    const key = keyOf(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}
