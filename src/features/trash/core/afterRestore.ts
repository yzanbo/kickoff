// DB を控えに戻したあとの、置き場の直し。覚え書き（表）だけが控えの時点に戻り、中身は戻す前のまま残るので、
// 覚え書きのないもの（控えのあとに入れた）をよけ、中身のない覚え書き（控えのあとに戻した・消した）を外す。
// 途中で落ちたら初めから流し直すので、どの手も済んだものを飛ばす
import fs from "node:fs/promises";
import path from "node:path";
import type { TrashKind } from "@shared/trash/types";
import type { RestoreContext, RestoreLeftover } from "@/foundation/core/feature";
import type { StoredTrashItem, TrashStore } from "./db/trash";
import { entriesOf, TRASH_ITEM_DIR, unknownFolders } from "./inbox";
import type { TrashKindHandler } from "./kinds";
import { exists, move, TRASH_COMPANION_DIR } from "./trashFiles";

/** 置き場の外にあって、動かさずに場所だけを知らせるもの（外付けのディスクの隠しフォルダなど） */
export interface OutsidePlaces {
  /** 探すフォルダ（なくてよい） */
  dirs(): Promise<string[]>;
  /** 覚え書きのないものがあったときに知らせる文 */
  text: string;
}

/** 控えに戻したあとの直しのために、上の機能が登録するもの */
export function createRepairSources() {
  let homeOf: (name: string) => string | null = () => null;
  const outside: OutsidePlaces[] = [];
  return {
    /** 覚え書きのないものの元の場所を、中身の名前から引く関数（chat が登録する: まだ使っている会話記録。分からなければ null） */
    useOrphanHomes: (fn: (name: string) => string | null): void => void (homeOf = fn),
    addOutside: (places: OutsidePlaces): void => void outside.push(places),
    homeOf: (name: string): string | null => homeOf(name),
    outside: (): readonly OutsidePlaces[] => outside,
  };
}

interface TrashRepairDeps {
  items: Pick<TrashStore, "all" | "get" | "remove">;
  /** 置き場（保存先の trash/） */
  dir: string;
  /** 種類ごとに登録した、別の置き場（AI に見せないノートなど） */
  otherDirs: readonly string[];
  sources: Pick<ReturnType<typeof createRepairSources>, "homeOf" | "outside">;
  placeOf(item: StoredTrashItem): string;
  handlerOf(kind: TrashKind): TrashKindHandler | undefined;
}

/** 中身を置き場に持ち、戻すときは置き場から元の場所へ移すだけの種類（ワークツリーは、外付けから写す途中の件があり、起動したときの後片付けが直す） */
const FILE_KINDS: readonly TrashKind[] = ["file", "session", "ai_hidden_note"];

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

/** 入れ物の中身のうち、いまの DB が使っている会話記録（一緒に入れたサブエージェントの記録も）を元の場所へ戻す */
async function sendHome({ sources }: TrashRepairDeps, holder: string): Promise<void> {
  const extras = path.join(holder, TRASH_COMPANION_DIR);
  const folders = [path.join(holder, TRASH_ITEM_DIR), ...(await entriesOf(extras)).map((e) => path.join(extras, e.name))];
  for (const folder of folders) {
    for (const { name } of await entriesOf(folder)) {
      const home = sources.homeOf(name);
      if (!home || (await exists(home))) continue;
      await fs.mkdir(path.dirname(home), { recursive: true });
      await move(path.join(folder, name), home);
    }
  }
}

/** 置き場 1 つの、覚え書きのない入れ物を、残す所 kept へよける。よけた（前に途中で落ちて、よけ終えていた）なら kept を返す */
async function setAside(deps: TrashRepairDeps, dir: string, kept: string): Promise<string | null> {
  for (const id of await unknownFolders(dir, (id) => deps.items.get(id) !== null)) {
    const holder = path.join(dir, id);
    await sendHome(deps, holder);
    if (await isEmpty(holder)) {
      await fs.rm(holder, { recursive: true, force: true });
      continue;
    }
    await fs.mkdir(kept, { recursive: true });
    await fs.rename(holder, path.join(kept, id));
  }
  return (await exists(kept)) ? kept : null;
}

/** 置き場の外に残っているものの場所（読めない所は、直しを止めずに飛ばす: 外付けのディスクが外れている・許可がない） */
async function outsideLeftovers({ items, sources }: TrashRepairDeps): Promise<RestoreLeftover[]> {
  const left: RestoreLeftover[] = [];
  for (const { dirs, text } of sources.outside()) {
    for (const dir of new Set(await dirs())) {
      const found = await unknownFolders(dir, (id) => items.get(id) !== null).catch(() => []);
      if (found.length > 0) left.push({ text, path: dir });
    }
  }
  return left;
}

/** 控えに戻したあとの置き場の直し。利用者に知らせるもの（よけた場所）を返す */
export async function repairTrash(deps: TrashRepairDeps, ctx: RestoreContext): Promise<RestoreLeftover[]> {
  const kept = [await setAside(deps, deps.dir, path.join(path.dirname(deps.dir), `trash-kept-${ctx.id}`))];
  // 別の置き場のものは、その中でよける（AI に見せないノートを、AI が読める保存先へ出さない）
  for (const dir of deps.otherDirs) kept.push(await setAside(deps, dir, path.join(dir, `kept-${ctx.id}`)));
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
  const text = "控えを取ったあとにゴミ箱へ入れたものは、ゴミ箱の一覧に出せないので、別のフォルダに残しました。";
  return [...kept.flatMap((dir): RestoreLeftover[] => (dir === null ? [] : [{ text, path: dir }])), ...(await outsideLeftovers(deps))];
}
