// 仮の名前でタスク候補・フォルダを作るときの番号付け（「無題のタスク候補」「無題のタスク候補-2」…）。
// 画面の一覧には .md でないファイルや、外で足したばかりのものが出ていないので、番号はディスクを見るコアが決める
import fs from "node:fs/promises";
import { uniqueNoteName } from "@shared/notes/names";
import { Conflict } from "@/foundation/core/errors";

/** 名前を読んでから作るまでに、ほか（AI・ノートの一覧・Finder）が同じ名前で作ったとき、読み直して作り直す回数の上限（初めの 1 回も数える） */
const MAX_TRIES = 3;

/** その名前がもうある、という失敗か（ノートを作る道の確かめと、その確かめのあとで重なったときの OS のエラー） */
const isTaken = (e: unknown): boolean => e instanceof Conflict || (e as NodeJS.ErrnoException | null)?.code === "EEXIST";

/**
 * フォルダ dir の中の、ext で終わる名前（ext を除く。ext が "" ならすべて）。dir がまだなければ空。
 * Finder で付けた「ダ」などは濁点を分けた形で入っていることがあるので、比べる前に合わせた形（NFC）にそろえる
 */
async function takenNames(dir: string, ext: string): Promise<string[]> {
  const names = await fs.readdir(dir).catch((e: NodeJS.ErrnoException) => (e.code === "ENOENT" ? [] : Promise.reject(e)));
  return names
    .map((n) => n.normalize("NFC"))
    .filter((n) => n.toLowerCase().endsWith(ext))
    .map((n) => n.slice(0, n.length - ext.length));
}

/** dir の中で base ＋ ext と重ならない名前（base・base-2 …）を決め、create に渡して作る。作った名前を返す */
export async function createNumbered(dir: string, base: string, ext: "" | ".md", create: (name: string) => Promise<unknown>): Promise<string> {
  for (let tries = 1; ; tries += 1) {
    const name = `${uniqueNoteName(base.normalize("NFC"), await takenNames(dir, ext))}${ext}`;
    try {
      await create(name);
      return name;
    } catch (e) {
      if (tries >= MAX_TRIES || !isTaken(e)) throw e;
    }
  }
}
