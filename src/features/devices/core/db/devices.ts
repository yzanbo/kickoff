import type { DatabaseSync } from "node:sqlite";
import type { Device, DevicePush } from "@shared/devices/types";
import { NOW } from "@/foundation/core/db/db";
import type { RowOf } from "@/foundation/core/db/table";
import { hashToken } from "@/features/devices/core/token";
import { devicesTable } from "@/features/devices/core/schema";

/** 最後に使った時刻を書き直す間隔（API を呼ぶたびに書かない） */
const TOUCH_INTERVAL_SEC = 60;

const toDevice = (r: RowOf<typeof devicesTable.columns>): Device => ({
  id: r.id,
  name: r.name,
  created_at: r.created_at,
  last_used_at: r.last_used_at,
  has_push: r.push !== null,
});

/** 宛先の見分け（同じなら、同じスマホの同じアプリ・ブラウザに届く） */
const destinationOf = (push: DevicePush): string => (push.kind === "expo" ? push.token : push.endpoint);

export type DeviceStore = ReturnType<typeof createDeviceStore>;

/**
 * スマホ連携の端末（devices の表）。トークンは hash にして置き、hash で引く（本物は持たない）。プッシュの宛先は push で読むだけで、Device には出さない
 */
export function createDeviceStore(db: DatabaseSync) {
  const rows = devicesTable.on(db);
  /** あれば変えて端末を返す（なければ null） */
  const change = (id: number, patch: Partial<Record<string, unknown>>) => (rows.get(id) ? rows.update(id, patch) : null);
  return {
    /** つないだ順 */
    list: (): Device[] => rows.list().map(toDevice),
    get(id: number): Device | null {
      const r = rows.get(id);
      return r ? toDevice(r) : null;
    },
    /** トークンで引く（hash で比べる。取り消した・知らないトークンなら null） */
    byToken(token: string): Device | null {
      const r = rows.one("token_hash = ?", [hashToken(token)]);
      return r ? toDevice(r) : null;
    },
    create: (name: string, token: string): Device => toDevice(rows.insert({ name, token_hash: hashToken(token) })),
    /** 最後に使った時刻を進める（前に書いてから TOUCH_INTERVAL_SEC 経っていなければ書かない） */
    touch(id: number): void {
      db.prepare(
        `UPDATE devices SET last_used_at = ${NOW} WHERE id = ? AND (last_used_at IS NULL OR last_used_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-${TOUCH_INTERVAL_SEC} seconds'))`,
      ).run(id);
    },
    /** プッシュの宛先（なければ null） */
    push: (id: number): DevicePush | null => rows.get(id)?.push ?? null,
    /**
     * プッシュの宛先を登録する・外す（null）。同じ宛先は、あとからつないだ端末だけが持つ（同じスマホを登録し直すと、前の端末の分も届いて 2 通になる。
     * 登録し直す前に出した頼みが遅れて届いても、前の端末には戻さない）
     */
    setPush(id: number, push: DevicePush | null): void {
      const same = push ? rows.list().filter((r) => r.id !== id && r.push && destinationOf(r.push) === destinationOf(push)) : [];
      const taken = same.some((r) => r.id > id);
      for (const r of same) if (r.id < id) change(r.id, { push: null });
      change(id, { push: taken ? null : push });
    },
    /** 取り消す（あったか） */
    remove: (id: number): boolean => rows.remove(id),
  };
}
