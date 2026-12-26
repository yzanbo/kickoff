// 使用容量の画面の計算（色・合計・横棒・測った時刻と大きさの文）
import { formatBytes } from "@shared/foundation/text/bytes";
import { storageKindOf, type StorageItem, type StorageItemGroup, type StorageKind, type StorageKindDetail, type StorageKindSummary, type StorageRemovalProgress } from "@shared/storage/types";

/** 色のまとまり（CSS の data-tone）。見分けられる色は 8 つまでなので、近いものは同じ色にし、見るだけの残りは灰にする */
export type StorageTone = "chats" | "worktrees" | "backups" | "trash" | "files" | "notes" | "aiTools" | "rebuildable" | "rest";
export const KIND_TONES: Record<StorageKind, StorageTone> = {
  chats: "chats",
  worktrees: "worktrees",
  backups: "backups",
  updateBackup: "backups",
  replaced: "backups",
  folderMove: "backups",
  database: "rest",
  trash: "trash",
  uploads: "files",
  snapshots: "files",
  notes: "notes",
  aiTools: "aiTools",
  caches: "rebuildable",
  voiceModels: "rebuildable",
  app: "rest",
  other: "rest",
};

export interface StorageTotal {
  bytes: number;
  /** まだ 1 度も測っていない種類がある（合計はこれから増える） */
  partial: boolean;
  /** ほかのディスクの分（合計に入れない） */
  external: { disk: string; bytes: number }[];
}

export function totalOf(kinds: readonly StorageKindSummary[]): StorageTotal {
  const external = new Map<string, number>();
  for (const e of kinds.flatMap((k) => k.external)) external.set(e.disk, (external.get(e.disk) ?? 0) + e.bytes);
  return { bytes: kinds.reduce((sum, k) => sum + (k.bytes ?? 0), 0), partial: kinds.some((k) => k.bytes === null), external: [...external].map(([disk, bytes]) => ({ disk, bytes })) };
}

/** 測った時刻の文。測っている間は、まだ測り直していないものの前回の時刻を添える（at は時刻の書き方） */
export function measuredText(kinds: readonly StorageKindSummary[], measured_at: string | null, at: (iso: string) => string): string {
  if (kinds.some((k) => k.measuring)) return measured_at === null ? "計算中…" : `再計測中…（前回: ${at(measured_at)}）`;
  return measured_at === null ? "まだ計測していません" : `${at(measured_at)} に計測`;
}

/** 種類の行の、大きさに添える文 */
export function kindNotes({ measuring, bytes, failed, errors, external }: StorageKindSummary): string[] {
  return [
    ...external.map((e) => `ほかに外付け（${e.disk}）に ${formatBytes(e.bytes)}`),
    ...(measuring && bytes !== null ? ["再計測中"] : []),
    ...(!measuring && failed ? ["計測できませんでした"] : []),
    ...(!measuring && errors > 0 ? ["一部を読めませんでした"] : []),
  ];
}

export const kindSizeText = ({ bytes, measuring }: Pick<StorageKindSummary, "bytes" | "measuring">): string => (bytes !== null ? formatBytes(bytes) : measuring ? "計算中…" : "—");

/** 並べる・足す大きさ（消すと空く量が分かれば、そちら） */
const weightOf = ({ size }: Pick<StorageItem, "size">): number => (size === null || size.disk !== null ? 0 : (size.freeable ?? size.bytes));

/** 一覧の行の大きさ（main は消すと空く量、sub は添える文）。ぴったりは分からないものに「約」を付ける */
export function itemSizeText(kind: StorageKind, size: StorageItem["size"]): { main: string; sub: string | null } {
  if (size === null) return { main: "—", sub: null };
  const outside = size.disk === null ? [] : [`外付け（${size.disk}）`];
  if (size.freeable === null) return { main: `${kind === "chats" ? "約 " : ""}${formatBytes(size.bytes)}`, sub: outside[0] ?? null };
  return { main: `約 ${formatBytes(size.freeable)}`, sub: [`使用量 ${formatBytes(size.bytes)}`, ...outside].join("・") };
}

export const itemKey = ({ source, id }: Pick<StorageItem, "source" | "id">): string => `${source}\n${id}`;

/** 選んだもの（一覧から消えた・消せなくなったものは、選んだ中から外れる） */
export const chosenOf = (items: readonly StorageItem[], picked: ReadonlySet<string>): StorageItem[] => items.filter((i) => i.blocked === null && picked.has(itemKey(i)));
/** 選んだものの大きさ（消すと空く量。ほかのディスクの分は入れない） */
export const chosenBytes = (items: readonly StorageItem[]): number => items.reduce((sum, i) => sum + weightOf(i), 0);
/** 見出しの［すべて選ぶ］で選ぶもの */
export const selectableIn = (items: readonly StorageItem[]): StorageItem[] => items.filter((i) => i.blocked === null && !i.select_alone);

/** 消している途中の文 */
export const removalText = ({ kind, total, finished }: StorageRemovalProgress): string => `${storageKindOf(kind).label}: ${total} 件中 ${Math.min(finished + 1, total)} 件を消しています…`;

export interface StorageItemSection {
  group: StorageItemGroup | null;
  items: StorageItem[];
  /** 消すと空く量の合計（ほかのディスクの分は入れない） */
  bytes: number;
}

/** 見出しごとに分ける（分けない種類は 1 つ。空の見出しは出さない） */
export function sectionsOf({ groups, items }: Pick<StorageKindDetail, "groups" | "items">): StorageItemSection[] {
  const section = (group: StorageItemGroup | null): StorageItemSection => {
    const mine = items.filter((i) => i.group === (group?.id ?? null));
    return { group, items: mine, bytes: mine.reduce((sum, i) => sum + weightOf(i), 0) };
  };
  return [...groups.map(section), section(null)].filter((s) => s.items.length > 0);
}
