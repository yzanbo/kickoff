// 置き場の 1 件（<置き場>/<id>/item/<名前> と、一緒に入れたもの with/<i>/<名前>）を作る・中身の場所を引く・大きさを数える
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { StoredTrashItem, TrashStore } from "@/features/trash/core/db/trash";
import { storedPathOf, TRASH_ITEM_DIR } from "./inbox";
import { exists, measure, move, TRASH_COMPANION_DIR } from "./trashFiles";

/** 一緒に入れたもの（i 番目。元の場所 origin）の置き場所 */
export const companionPath = (place: string, id: string, i: number, origin: string) => path.join(place, id, TRASH_COMPANION_DIR, String(i), path.basename(origin));

/** 置き場 place に新しい入れ物（<id>/item/）を作り、put で中へ入れる（入れられなければ入れ物ごと消して投げる） */
export async function hold(place: string, abs: string, put: (dest: string) => Promise<void>): Promise<string> {
  const id = randomUUID();
  const holder = path.join(place, id, TRASH_ITEM_DIR);
  await fs.mkdir(holder, { recursive: true });
  try {
    await put(path.join(holder, path.basename(abs)));
  } catch (e) {
    await fs.rm(path.join(place, id), { recursive: true, force: true });
    throw e;
  }
  return id;
}

/** 一緒に入れるもの（あるものだけ）を with/<i>/ へ移し、移せたものの元の場所を返す（入れられなくても本体は入れたまま） */
export async function moveCompanions(place: string, id: string, extras: readonly string[]): Promise<string[]> {
  const moved: string[] = [];
  for (const extra of extras) {
    const abs = path.resolve(extra);
    if (!(await exists(abs))) continue;
    const to = companionPath(place, id, moved.length, abs);
    await fs.mkdir(path.dirname(to), { recursive: true });
    if (await move(abs, to).then(() => true, () => false)) moved.push(abs);
  }
  return moved;
}

/**
 * target を名前の変更だけで place/<id>/item/ へ移し、一緒に入れるもの companions を with/<i>/ へ移す。どれかを移せなければ、移したものを元へ戻して投げる
 * （戻せないものが残れば、中身を消さないよう入れ物は残す）。本体は違うディスクへ写さない（大きいフォルダを写して待たせない。呼ぶ側が本体と同じディスクの place を選ぶ）。
 * 一緒に入れるものは小さい前提で、違うディスクなら写す
 */
export async function moveTogether(place: string, id: string, target: string, companions: readonly string[]): Promise<void> {
  const done: [from: string, to: string][] = [];
  try {
    const dest = path.join(place, id, TRASH_ITEM_DIR, path.basename(target));
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.rename(target, dest);
    done.push([target, dest]);
    for (const [i, origin] of companions.entries()) {
      const to = companionPath(place, id, i, origin);
      await fs.mkdir(path.dirname(to), { recursive: true });
      await move(origin, to);
      done.push([origin, to]);
    }
  } catch (e) {
    let stuck = false;
    for (const [from, to] of done.reverse()) await move(to, from).catch(() => void (stuck = true));
    if (!stuck) await fs.rm(path.join(place, id), { recursive: true, force: true });
    throw e;
  }
}

/** 置き場の 1 件の中身の場所（本体 = item/ の中のただ 1 つ。無ければ null）と、一緒に入れたものの置き場所と元の場所 */
export interface StoredParts {
  item: string | null;
  companions: { stored: string; origin: string }[];
}

export async function storedParts(place: string, item: StoredTrashItem): Promise<StoredParts> {
  const origins = "companions" in item.details ? (item.details.companions ?? []) : [];
  return { item: await storedPathOf(place, item.id), companions: origins.map((origin, i) => ({ stored: companionPath(place, item.id, i, origin), origin })) };
}

/**
 * 中身の大きさを待たずに数えて書く（place はその件の置き場）。node_modules を含むワークツリー（約 6 万ファイル）でも 4 秒ほどで、
 * 1 つずつ順に読むので待ち受けを止めない（試して 7ms 未満）。ディスクの複製（APFS）で写したものは、実際に取る容量より大きく出る
 */
export function measureLater(items: Pick<TrashStore, "setSize">, place: string, id: string): void {
  void Promise.all([measure(path.join(place, id, TRASH_ITEM_DIR)), measure(path.join(place, id, TRASH_COMPANION_DIR))]).then(([size, extra]) => {
    if (size !== null) items.setSize(id, size + (extra ?? 0));
  });
}
