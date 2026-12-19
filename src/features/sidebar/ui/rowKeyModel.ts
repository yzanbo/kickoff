// サイドバーの行のキーと行の置き場（純粋）。同じチャットが何か所に出ても（要対応と一覧・絞り込みで親の外に並べた行と親の下・2 か所に出る親の下）、
// 行を 1 つずつ指せるように、行は「置き場/チャット ID」、子の行は「親の行のキー/子のチャット ID」の道筋で指す

/**
 * 行の置き場: inbox = 一覧の上の要対応（「要対応だけ × 状態順」で一覧の代わりに出す要対応も。一覧と同時には出ないので、キーはぶつからない）/
 * waiting = プロジェクト内の要対応 / list = プロジェクトの一覧
 */
export const ROW_PLACES = ["inbox", "waiting", "list"] as const;
export type RowPlace = (typeof ROW_PLACES)[number];

/** 行のキー（文字を手で組まず rowKeyOf・childRowKeyOf で作る） */
export type RowKey = `${RowPlace}/${number}` | `${RowPlace}/${number}/${string}`;

export const rowKeyOf = (place: RowPlace, chatId: number): RowKey => `${place}/${chatId}`;
export const childRowKeyOf = (parent: RowKey, chatId: number): RowKey => `${parent}/${chatId}`;

/** 行の落とし先の種類: child = 子にする・親から外す落とし先だけ / reorder = 手動の並べ替えと child（受けない行は null） */
export const ROW_DROP_KINDS = ["child", "reorder"] as const;
export type RowDropKind = (typeof ROW_DROP_KINDS)[number];
