// 使用容量の登録先。種類ごとの「測る・一覧・失うもの・消す」は、データを持つ機能が登録する（storage は中身を知らない）。
// 登録のないものは、保存先の残りとして「その他」に必ず出るので、登録を忘れても合計から漏れない
import type { StorageCheckNote, StorageItem, StorageItemGroup, StorageItemSize, StorageKind, StorageRemoveHow, StorageRemoveOption } from "@shared/storage/types";
import type { DiskUsage } from "@/foundation/core/system/diskUsage";

/** 測った結果（そのまま保存する） */
export interface StorageMeasured {
  /** 保存先と同じディスクの分 */
  bytes: number;
  external: { disk: string; bytes: number }[];
  errors: number;
  /** 消すと空く量を測れず、使用量で数えた */
  freeable_unknown: boolean;
  /** 一覧に出す 1 件ごとの大きさ（登録の中の ID → 大きさ） */
  items: Record<string, StorageItemSize>;
}

/** 1 つの場所の大きさと、保存先と違うディスクにあるならその名前 */
export interface PlaceUsage extends DiskUsage {
  disk: string | null;
}

/** measure に渡す、測る手段 */
export interface Measuring {
  /**
   * フォルダ・ファイル（ないものは 0）。中にあるほかの登録（自分のほかの分も）の場所は自動で除くので、2 回数えない。
   * id = その場所だけで大きさの決まる一覧の 1 件。外付けのディスクが外れていれば、前に測ったその大きさを返す（省けば 0）
   */
  folder(root: string, id?: string): Promise<PlaceUsage>;
  /** 前に測った 1 件ごとの大きさ（いま読めないものを、0 とせずに引き継ぐ） */
  before(): Readonly<Record<string, StorageItemSize>>;
  /** DB を別のスレッドで読む（大きな表を数えてもコアを止めない） */
  read<Row>(sql: string): Promise<Row[]>;
  /** 同じ測りの中で、何人かの登録が使う答えを 1 回だけ作る（測り直しを頼まれたら作り直す） */
  once<T>(key: string, make: () => Promise<T>): Promise<T>;
}

export interface StorageListing {
  groups?: StorageItemGroup[];
  items: Omit<StorageItem, "source" | "size">[];
  notes?: string[];
}

export interface StorageSourceCheck {
  notes: StorageCheckNote[];
  options?: StorageRemoveOption[];
  /** 見せた様子（ID → 印）。消すときに seen で戻る */
  marks?: Record<string, string>;
  /** 「いつ空くか」の文（省けば共通の文） */
  frees?: Partial<Record<StorageRemoveHow, string>>;
}

export interface RemovalOptions {
  /** 確かめで見せたときの様子（marks の値） */
  seen: string | null;
  /** 選んだ足し（StorageSourceCheck.options の id） */
  options: readonly string[];
  /** ゴミ箱に入れた（trashId = その行。完全に消すなら、このあと消し始める） */
  onTrashed(trashId: string): void;
  /** ゴミ箱を通さずに、完全に消し始める（ここから先で終わったら、消えかけていることがある） */
  onPurging(): void;
}

/** 途中で終わったものの、いまの実物。whole = そのまま / partial = 消えかけ / gone = もうない */
export type StorageLeft = "whole" | "partial" | "gone";

/** ゴミ箱の登録の ID（途中で終わったあと、ゴミ箱に入れたものがどうなったかを聞く） */
export const TRASH_SOURCE_ID = "trash.items";

/** 残ったが、途中まで消えている。resuming = 残りはゴミ箱の片付けが消す / stopped = 自動では消えない（もう一度選んで消す） */
export type PartlyRemoved = "resuming" | "stopped";

/** 1 件を消した結果。note と kept の reason は利用者に見せる文。gone = もうなかった */
export type StorageRemoveOutcome = { kind: "purged"; note?: string } | { kind: "trashed"; note?: string } | { kind: "kept"; reason: string; partly?: PartlyRemoved } | { kind: "gone" };

/** 測る順（速いものから。済んだ種類から画面に出る） */
export const MEASURE_COST = { quick: 0, data: 1, large: 2, slowest: 3 } as const;

export interface StorageSource {
  /** 前の結果を引く鍵（付けたら変えない） */
  readonly id: string;
  readonly kind: StorageKind;
  readonly cost: (typeof MEASURE_COST)[keyof typeof MEASURE_COST];
  /** 自分が数える場所（外側の登録と「その他」から除く） */
  roots?(): string[] | Promise<string[]>;
  measure(m: Measuring): Promise<StorageMeasured>;
  /** 一覧（いまの名前・状態・消せない理由。大きさは storage が足す）。sizes は前に測った分 */
  list?(sizes: Readonly<Record<string, StorageItemSize>>): StorageListing | Promise<StorageListing>;
  /** 確かめに出すもの。sizes は前に測った分 */
  check?(ids: string[], sizes: Readonly<Record<string, StorageItemSize>>): StorageSourceCheck | Promise<StorageSourceCheck>;
  /** 消す順（入れ子のものを内側から消すなど。省けば選んだ順） */
  order?(ids: string[]): string[] | Promise<string[]>;
  remove?(id: string, how: StorageRemoveHow, opts: RemovalOptions): Promise<StorageRemoveOutcome>;
  /**
   * 1 件ずつでは消せない組があるとき（互いに参照し合う会話など）に、remove の代わりに全部を 1 度に受ける。1 件済むたびに onDone を呼び、
   * signal で止められたら、手を付けていないものは答えに入れない。seen は、確かめで見せたときの様子（marks の値）
   */
  removeMany?(ids: string[], opts: { signal: AbortSignal; seen(id: string): string | null; onDone(id: string, outcome: StorageRemoveOutcome): void }): Promise<ReadonlyMap<string, StorageRemoveOutcome>>;
  /** 途中で終わったあとの起動で、その 1 件がどうなっているか（省けば、一覧にあればそのまま・なければもうない） */
  leftOf?(id: string): StorageLeft;
  /** まとめて消す間、1 件ごとの重い片付けをためる。返した関数を最後に 1 回呼ぶ（途中で終わったら、次の起動でためて流す） */
  holdCleanup?(): () => Promise<void>;
  /** 完全に消したあとに、自分の種類のほかに測り直す種類（ゴミ箱は storage が足す） */
  readonly affects?: readonly StorageKind[];
}

export class StorageSources {
  private readonly byId = new Map<string, StorageSource>();

  register = (source: StorageSource): void => {
    if (this.byId.has(source.id)) throw new Error(`使用容量の登録 ${source.id} が 2 つあります`);
    this.byId.set(source.id, source);
  };
  all = (): StorageSource[] => [...this.byId.values()];
  get = (id: string): StorageSource | undefined => this.byId.get(id);
  ofKind = (kind: StorageKind): StorageSource[] => this.all().filter((s) => s.kind === kind);
}

/** 何もない結果 */
export const emptyMeasured = (): StorageMeasured => ({ bytes: 0, external: [], errors: 0, freeable_unknown: false, items: {} });

/** 一覧の 1 行（分けず・そのまま消せる行。違うところだけ渡す） */
export const storageRow = (id: string, label: string, more: Partial<StorageListing["items"][number]> = {}): StorageListing["items"][number] => ({ id, label, facts: [], group: null, blocked: null, command: null, select_alone: false, ...more });

/** 名前の決まった行を、中身のあるものだけ出す一覧（キャッシュ・モデルなど。ID → 名前） */
export const listMeasured = (labels: Readonly<Record<string, string>>): Required<Pick<StorageSource, "list">> => ({
  list: (sizes) => ({ items: Object.entries(labels).flatMap(([id, label]) => ((sizes[id]?.bytes ?? 0) > 0 ? [storageRow(id, label)] : [])) }),
});

/** 1 つの場所を合計に足す（ほかのディスクの分は external へ） */
export function addPlace(sum: Pick<StorageMeasured, "bytes" | "external" | "errors">, { bytes, errors, disk }: Omit<PlaceUsage, "freeable">): void {
  sum.errors += errors;
  if (disk === null) {
    sum.bytes += bytes;
    return;
  }
  const found = sum.external.find((e) => e.disk === disk);
  if (found) found.bytes += bytes;
  else if (bytes > 0) sum.external.push({ disk, bytes });
}

/** 一覧の 1 件ごとの場所（ID → 場所）を足していくだけの測り方 */
export function measurePlaces(places: () => Record<string, string[]> | Promise<Record<string, string[]>>): Required<Pick<StorageSource, "roots">> & Pick<StorageSource, "measure"> {
  return {
    roots: async () => Object.values(await places()).flat(),
    async measure(m) {
      const sum = emptyMeasured();
      for (const [id, roots] of Object.entries(await places())) {
        const one: StorageItemSize = { bytes: 0, freeable: null, disk: null };
        for (const root of roots) {
          // 何か所もあるものは、前の大きさを場所ごとに分けられない
          const usage = await m.folder(root, roots.length === 1 ? id : undefined);
          addPlace(sum, usage);
          one.bytes += usage.bytes;
          one.disk ??= usage.disk;
        }
        sum.items[id] = one;
      }
      return sum;
    },
  };
}
