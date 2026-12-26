// 画面に返す形（全体・種類の一覧・消す前の確かめ）を、登録と前の結果から作る
import { STORAGE_KINDS, storageKindOf, type StorageCheck, type StorageItem, type StorageKind, type StorageKindDetail, type StorageKindSummary, type StorageOverview, type StorageTarget } from "@shared/storage/types";
import { addPlace, type StorageSource, type StorageSources } from "./sources";
import type { StorageMeasurer } from "./measurer";
import type { StorageRemover } from "./remover";
import type { StorageStore } from "./store";

export interface StorageParts {
  sources: StorageSources;
  store: StorageStore;
  measurer: StorageMeasurer;
  remover: StorageRemover;
}

const FREES = {
  trash: "3 日の間は戻せます。空くのは、ゴミ箱から消える 3 日後です。",
  purge: "待たずに消します。元には戻せません。",
};

/** 測った時刻。測っている間は、まだ測り直していないものの時刻だけを見る（済んだ分の「いま」を「前回」と出さない） */
function measuredAt(sources: readonly StorageSource[], { store, measurer }: Pick<StorageParts, "store" | "measurer">): string | null {
  const waiting = sources.filter((s) => measurer.measuring(s.id));
  const measured = (waiting.length > 0 ? waiting : sources).flatMap((s) => store.results.get(s.id)?.measured_at ?? []);
  return measured.toSorted().at(-1) ?? null;
}

export function overviewOf({ sources, store, measurer, remover }: StorageParts): StorageOverview {
  return {
    kinds: STORAGE_KINDS.flatMap(({ id, whenPresent }) => {
      const mine = sources.ofKind(id);
      if (mine.length === 0) return [];
      const summary = summaryOf(id, mine, store, measurer);
      const present = (summary.bytes ?? 0) > 0 || summary.external.length > 0;
      return whenPresent && !present ? [] : [summary];
    }),
    measured_at: measuredAt(sources.all(), { store, measurer }),
    removal: remover.progress(),
    notice: store.notice(),
  };
}

function summaryOf(kind: StorageKind, sources: readonly StorageSource[], store: StorageStore, measurer: StorageMeasurer): StorageKindSummary {
  const rows = sources.flatMap((s) => store.results.get(s.id) ?? []);
  const results = rows.flatMap((r) => r.result ?? []);
  const sum: Pick<StorageKindSummary, "external" | "errors"> & { bytes: number } = { bytes: 0, external: [], errors: 0 };
  for (const { bytes, external, errors } of results) {
    addPlace(sum, { bytes, errors, disk: null });
    for (const e of external) addPlace(sum, { ...e, errors: 0 });
  }
  return {
    ...sum,
    kind,
    bytes: results.length > 0 ? sum.bytes : null,
    measured_at: measuredAt(sources, { store, measurer }),
    measuring: sources.some((s) => measurer.measuring(s.id)),
    failed: rows.some((r) => r.failed),
    freeable_unknown: results.some((r) => r.freeable_unknown),
  };
}

export async function detailOf({ sources, store }: Pick<StorageParts, "sources" | "store">, kind: StorageKind): Promise<StorageKindDetail> {
  const { note } = storageKindOf(kind);
  const detail: StorageKindDetail = { kind, groups: [], items: [], notes: note === null ? [] : [note] };
  for (const source of sources.ofKind(kind)) {
    const sizes = store.results.get(source.id)?.result?.items ?? {};
    const listing = await source.list?.(sizes);
    if (!listing) continue;
    detail.groups.push(...(listing.groups ?? []));
    detail.notes.push(...(listing.notes ?? []));
    detail.items.push(...listing.items.map((item): StorageItem => ({ ...item, source: source.id, size: sizes[item.id] ?? null })));
  }
  detail.items.sort((a, b) => weight(b) - weight(a));
  return detail;
}

/** 並べる大きさ（消すと空く量が分かれば、そちら） */
const weight = ({ size }: StorageItem): number => (size ? (size.freeable ?? size.bytes) : 0);

/** 選んだものを消すと失うもの（もうないものは除く） */
export async function checkOf({ sources, store }: Pick<StorageParts, "sources" | "store">, targets: readonly StorageTarget[]): Promise<StorageCheck> {
  const check: StorageCheck = { notes: [], options: [], frees: { ...FREES }, seen: [] };
  for (const source of sources.all()) {
    const wanted = new Set(targets.filter((t) => t.source === source.id).map((t) => t.id));
    if (wanted.size === 0) continue;
    const sizes = store.results.get(source.id)?.result?.items ?? {};
    const items = (await source.list?.(sizes))?.items.filter((i) => wanted.has(i.id)) ?? [];
    const own = await source.check?.(items.map((i) => i.id), sizes);
    check.notes.push(...(own?.notes ?? []));
    check.options.push(...(own?.options ?? []));
    Object.assign(check.frees, own?.frees);
    check.seen.push(...items.map(({ id, label }) => ({ source: source.id, id, label, mark: own?.marks?.[id] ?? null })));
  }
  return check;
}
