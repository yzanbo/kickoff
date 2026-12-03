// ゴミ箱の置き場の中身を元の場所へ戻す（本体と、一緒に入れたもの）。置き場は種類ごと（TrashService.dirOf）なので受け取る
import fs from "node:fs/promises";
import path from "node:path";
import { TRASH_RESTORE_EXISTS } from "@shared/trash/types";
import { numberedName } from "@shared/foundation/path";
import type { StoredTrashItem } from "@/features/trash/core/db/trash";
import { Conflict, NotFound } from "@/foundation/core/errors";
import { storedPathOf } from "./inbox";
import { exists, move, TRASH_COMPANION_DIR } from "./trashFiles";

/**
 * 置き場 place の中身を元の場所へ戻し、置き場のフォルダを消して、戻した場所を返す。元の場所に同じ名前があれば、rename でなければ 409 と
 * TRASH_RESTORE_EXISTS、rename なら「名前 2」などで戻す（途中のフォルダがなければ作る）
 */
export async function restoreStored(place: string, item: StoredTrashItem & { origin: string }, rename: boolean): Promise<string> {
  const stored = await storedPathOf(place, item.id);
  if (!stored) throw new NotFound("ゴミ箱の中身が見つかりません");
  let target = item.origin;
  if (await exists(target)) {
    if (!rename) throw new Conflict(`元の場所に同じ名前があります: ${target}`, TRASH_RESTORE_EXISTS);
    const dir = path.dirname(target);
    const taken = new Set(await fs.readdir(dir).catch(() => [] as string[]));
    target = path.join(dir, numberedName(path.basename(target), (name) => taken.has(name)));
  }
  await fs.mkdir(path.dirname(target), { recursive: true });
  await move(stored, target);
  await restoreCompanions(place, item);
  await fs.rm(path.join(place, item.id), { recursive: true, force: true });
  return target;
}

/** 一緒に入れたものを元の場所へ戻す（元の場所にもう何かあれば戻さない = 消える） */
async function restoreCompanions(place: string, item: StoredTrashItem): Promise<void> {
  const companions = "companions" in item.details ? (item.details.companions ?? []) : [];
  for (const [i, origin] of companions.entries()) {
    const from = path.join(place, item.id, TRASH_COMPANION_DIR, String(i), path.basename(origin));
    if (!(await exists(from)) || (await exists(origin))) continue;
    await fs.mkdir(path.dirname(origin), { recursive: true });
    await move(from, origin).catch(() => {});
  }
}
