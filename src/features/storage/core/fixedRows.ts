// 名前の決まった行（キャッシュ・モデルなど）を、確かめて完全に消す登録。中身のある行だけを出し、消せない理由は、一覧に出すときと消す直前の両方で見る
import { listMeasured, storageRow, type StorageSource } from "./sources";

export interface FixedRow {
  label: string;
  /** 確かめに出す、消すとどうなるか */
  note: string;
  /** いま消せない理由（省けば、いつでも消せる） */
  blocked?(): string | null | Promise<string | null>;
  purge(): Promise<void>;
}

/** Electron のない起動で、メインに頼む消し方ができないときの理由 */
export const APP_ONLY = "Kickoff のアプリからだけ消せます";

export function removableRows(rows: Readonly<Record<string, FixedRow>>): Required<Pick<StorageSource, "list" | "check" | "remove">> {
  const present = listMeasured(Object.fromEntries(Object.entries(rows).map(([id, { label }]) => [id, label]))).list;
  return {
    async list(sizes) {
      const { items } = await present(sizes);
      return { items: await Promise.all(items.map(async ({ id, label }) => storageRow(id, label, { blocked: (await rows[id]!.blocked?.()) ?? null }))) };
    },
    check: (ids) => ({ notes: [...new Set(ids.flatMap((id) => rows[id]?.note ?? []))].map((text) => ({ tone: "info", text, items: [] })) }),
    async remove(id, _how, { onPurging }) {
      const row = rows[id];
      if (!row) return { kind: "gone" };
      const reason = (await row.blocked?.()) ?? null;
      if (reason !== null) return { kind: "kept", reason };
      onPurging();
      await row.purge();
      return { kind: "purged" };
    },
  };
}
