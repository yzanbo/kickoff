// DB を控えに戻したあとの、置き場の直し。覚え書き（表）だけが控えの時点に戻り、中身は戻す前のまま残るので、
// 覚え書きのないもの（控えのあとに入れた）をよけ、中身のない覚え書き（控えのあとに戻した・消した）を外す。
// 途中で落ちたら初めから流し直すので、どの手も済んだものを飛ばす
import type { Dirent } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import type { TrashKind } from "@shared/trash/types";
import type { RestoreContext, RestoreLeftover } from "@/foundation/core/feature";
import type { StoredTrashItem, TrashStore } from "./db/trash";
import { TRASH_ITEM_DIR, unknownFolders } from "./inbox";
import type { TrashKindHandler } from "./kinds";
import { exists, move } from "./trashFiles";

interface TrashRepairDeps {
  items: Pick<TrashStore, "all" | "get" | "remove">;
  /** 置き場（保存先の trash/） */
  dir: string;
  placeOf(item: StoredTrashItem): string;
  handlerOf(kind: TrashKind): TrashKindHandler | undefined;
  /** 中身の名前から、いまの DB がまだ使っているものの元の場所（なければ null） */
  homeOf(name: string): string | null;
}

/** 中身を置き場に持ち、戻すときは置き場から元の場所へ移すだけの種類（ワークツリーは、外付けから写す途中の件があり、起動したときの後片付けが直す） */
const FILE_KINDS: readonly TrashKind[] = ["file", "session", "ai_hidden_note"];

/** フォルダの中（ないときだけ空。読めないときは投げる = 中身がないと取り違えて覚え書きを外さない） */
async function entriesOf(dir: string): Promise<Dirent[]> {
  return fs.readdir(dir, { withFileTypes: true }).catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return [];
    throw e;
  });
}

/** 入れ物に中身がないか（直下のファイルは元の場所などの印なので数えない。item/ の中の空のフォルダは、入れた中身そのものなので「ある」に数える） */
async function isEmpty(holder: string): Promise<boolean> {
  for (const part of await entriesOf(holder)) {
    if (!part.isDirectory()) continue;
    for (const e of await entriesOf(path.join(holder, part.name))) {
      if (part.name === TRASH_ITEM_DIR || !e.isDirectory()) return false;
      if ((await entriesOf(path.join(holder, part.name, e.name))).length > 0) return false;
    }
  }
  return true;
}

/** 覚え書きのない入れ物 1 つ: いまの DB が使っている会話記録なら元の場所へ戻し、ほかは残す所 kept へよける */
async function setAside(deps: TrashRepairDeps, id: string, kept: string): Promise<void> {
  const holder = path.join(deps.dir, id);
  for (const { name } of await entriesOf(path.join(holder, TRASH_ITEM_DIR))) {
    const home = deps.homeOf(name);
    if (!home || (await exists(home))) continue;
    await fs.mkdir(path.dirname(home), { recursive: true });
    await move(path.join(holder, TRASH_ITEM_DIR, name), home);
  }
  if (await isEmpty(holder)) return fs.rm(holder, { recursive: true, force: true });
  await fs.mkdir(kept, { recursive: true });
  await fs.rename(holder, path.join(kept, id));
}

/** 控えに戻したあとの置き場の直し。利用者に知らせるもの（よけた場所）を返す */
export async function repairTrash(deps: TrashRepairDeps, ctx: RestoreContext): Promise<RestoreLeftover[]> {
  const kept = path.join(path.dirname(deps.dir), `trash-kept-${ctx.id}`);
  for (const id of await unknownFolders(deps.dir, (id) => deps.items.get(id) !== null)) await setAside(deps, id, kept);
  for (const item of deps.items.all()) {
    if (item.origin === null || !FILE_KINDS.includes(item.kind)) continue;
    const place = deps.placeOf(item);
    // 置き場ごと見えないとき（つながっていないディスクなど）は、中身がないとは決めない
    if (!(await exists(place)) || !(await isEmpty(path.join(place, item.id)))) continue;
    // 控えのあとに戻したものとみなし、一緒に入れたノートのチャットも戻す（残すと、期限が来たときにそのチャットを消すため）
    await deps.handlerOf(item.kind)?.restore?.(item, item.origin);
    await fs.rm(path.join(place, item.id), { recursive: true, force: true });
    deps.items.remove(item.id);
  }
  // 前に途中で落ちて、よけ終えていたときも知らせる
  return (await exists(kept)) ? [{ text: "控えを取ったあとにゴミ箱へ入れたものは、ゴミ箱の一覧に出せないので、別のフォルダに残しました。", path: kept }] : [];
}
