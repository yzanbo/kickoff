// フォルダの引っ越し（features/folderMove）が呼ぶ、自分の表のパスの付け替え（引っ越しのプログラムと一緒に消す）
import type { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { entriesOf, storedPathOf } from "./inbox";
import { companionPath } from "./holder";
import { isTrashId } from "./names";
import { readText } from "./trashFiles";
import { trashItemsTable } from "./schema";

/** 元の場所を持つ、置き場の 1 件 */
export interface StoredTrash {
  id: string;
  project_id: number | null;
  origin: string;
  /** 中身（<folder>/item/<名前>）。なければ null */
  item: string | null;
  note: string | null;
  companions: { origin: string; stored: string }[];
  /** AI の kickoff-trash が書いた origin のファイル（なければ null） */
  originFile: string | null;
}

/** ゴミ箱の行の、新しい値（note・companions は、もともとなければ null） */
export interface MovedTrash {
  id: string;
  origin: string;
  note: string | null;
  companions: string[] | null;
}

/** 元の場所を持つもの全部（まだ表に取り込んでいない、AI の kickoff-trash が入れたばかりのものも）。dirOf は種類ごとの置き場 */
export async function storedTrash(db: DatabaseSync, dirOf: (kind: string) => string): Promise<StoredTrash[]> {
  const rows = trashItemsTable.on(db).raw.list();
  const out: StoredTrash[] = [];
  const known = new Set<string>();
  const add = async (id: string, place: string, origin: string, more: Pick<StoredTrash, "project_id" | "note"> & { companions: string[] }) => {
    const originFile = path.join(place, id, "origin");
    out.push({
      id,
      project_id: more.project_id,
      origin,
      item: await storedPathOf(place, id),
      note: more.note,
      companions: more.companions.map((c, i) => ({ origin: c, stored: companionPath(place, id, i, c) })),
      originFile: (await readText(originFile)) === null ? null : originFile,
    });
  };
  for (const row of rows) {
    known.add(row.id);
    if (row.origin === null) continue;
    const details = row.details as { note?: string; companions?: string[]; place?: string | null };
    await add(row.id, details.place ?? dirOf(row.kind), row.origin, { project_id: row.project_id, note: details.note ?? null, companions: details.companions ?? [] });
  }
  const inbox = dirOf("file");
  for (const { name: id } of await entriesOf(inbox)) {
    if (!isTrashId(id) || known.has(id)) continue;
    const origin = await readText(path.join(inbox, id, "origin"));
    if (origin) await add(id, inbox, origin, { project_id: null, note: null, companions: [] });
  }
  return out;
}

/** 戻す先・ノートの情報・一緒に入れたものの元の場所（表にまだないものは、origin のファイルだけを直してある） */
export function moveTrashPaths(db: DatabaseSync, moved: readonly MovedTrash[]): void {
  const rows = trashItemsTable.on(db);
  for (const m of moved) {
    const row = rows.get(m.id);
    if (!row) continue;
    const details = { ...row.details, ...(m.note === null ? {} : { note: m.note }), ...(m.companions === null ? {} : { companions: m.companions }) };
    rows.update(m.id, { origin: m.origin, details });
  }
}
