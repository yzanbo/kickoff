import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expandHomeWith } from "@shared/foundation/path";

// パスの判定（リポジトリの中か・~ の展開・リンクの解決）。各所で同じ形を書かない

/** その場所があるか（リンクは先をたどる。読めない場所はないとみなす） */
export const pathExists = (p: string): Promise<boolean> => fs.promises.stat(p).then(() => true, () => false);

/** その場所がフォルダか（リンクは先をたどる。ない・読めない場所はフォルダでないとみなす） */
export const isDirectory = (p: string): Promise<boolean> => fs.promises.stat(p).then((s) => s.isDirectory(), () => false);

/** "~" と "~/..." をホームフォルダに展開する（それ以外はそのまま） */
export const expandHome = (p: string): string => expandHomeWith(p, os.homedir());

/**
 * target が dir の中（dir 自身を含む）か。どちらも絶対パスにそろえてから比べる。
 * "..x" のような名前のフォルダは外と見なさない（".." で始まるかではなく、".." そのものか ".."/ で始まるかで見る）
 */
export function isInside(dir: string, target: string): boolean {
  const rel = path.relative(path.resolve(dir), path.resolve(target));
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

/**
 * API・SSE・DB に出す相対パスの形にする（区切りはいつも「/」。OS の区切り sep を置き換える）。
 * 画面・スマホは区切りを OS で読み分けないので、コアが外に出す相対パスはこれを通す（受けたパスは path.join がどちらの区切りも読む）
 */
export function toApiPath(rel: string, sep: string = path.sep): string {
  return sep === "/" ? rel : rel.split(sep).join("/");
}

/** from から to への相対パスを、API の形（区切りは「/」）で */
export const relativeApiPath = (from: string, to: string): string => toApiPath(path.relative(from, to));

/** パスの実体（シンボリックリンクを解いたもの）。見つからなければそのまま */
export function realPathOrSelf(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
}

/** 字面の絶対パスと、リンクを解いた実体（同じなら 1 つ）。リンクで別の名前を付けた場所も同じ場所として比べるため */
export const pathAndReal = (p: string): string[] => [...new Set([path.resolve(p), realPathLoose(p)])];

/** target がどれかのフォルダの中（そのものも）か。字面とリンクを解いた実体の両方で比べる（pathAndReal） */
export function isInsideAnyLoose(dirs: readonly string[], target: string): boolean {
  const targets = pathAndReal(target);
  return dirs.some((dir) => pathAndReal(dir).some((root) => targets.some((t) => isInside(root, t))));
}

/** 実体の番号（ない・読めなければ null） */
function entryOf(p: string, read: (p: string) => fs.Stats): string | null {
  try {
    const { dev, ino } = read(p);
    return `${dev}:${ino}`;
  } catch {
    return null;
  }
}

/**
 * パスを含む（そのものも）いちばん内側の dirs のフォルダを返す関数（どれにも入っていなければ null）。dirs の実体は、作るときに 1 回だけ読む。
 * 大文字・小文字や Unicode の正規化を区別しないディスクでは、違う綴りでも同じフォルダを指すので、パスから上へたどって実体で比べる。
 * 初めはリンクの先をたどらずに比べる: dirs のどれかが、ほかの dirs の中へのリンクに替わっていると、先をたどって比べたのでは、その中のものを替わったほうのものと取り違える
 */
export function holderFinder(dirs: readonly string[]): (target: string) => string | null {
  const known = dirs.map((dir) => ({ dir, own: entryOf(dir, fs.lstatSync), real: realPathOrSelf(dir), end: entryOf(dir, fs.statSync) }));
  const climb = (from: string, read: (p: string) => fs.Stats, holds: (k: (typeof known)[number], current: string, entry: string | null) => boolean): string | null => {
    for (let current = path.resolve(from); ; current = path.dirname(current)) {
      const entry = entryOf(current, read);
      const found = known.find((k) => holds(k, current, entry));
      if (found) return found.dir;
      if (path.dirname(current) === current) return null;
    }
  };
  // 実体のないもの（フォルダが消えている）は綴りで比べる
  const asWritten = (from: string) => climb(from, fs.lstatSync, (k, current, entry) => k.dir === current || (k.own !== null && k.own === entry));
  return (target) => {
    const real = realPathOrSelf(target);
    return asWritten(target) ?? asWritten(real) ?? climb(real, fs.statSync, (k, current, entry) => k.real === current || (k.end !== null && k.end === entry));
  };
}

/** シンボリックリンクを解決した実体のパス（ない・読めない場所は、たどれる親から組み立てる） */
export function realPathLoose(p: string): string {
  let current = path.resolve(p);
  const rest: string[] = [];
  for (;;) {
    try {
      return path.join(fs.realpathSync(current), ...rest);
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return path.join(current, ...rest);
      rest.unshift(path.basename(current));
      current = parent;
    }
  }
}
