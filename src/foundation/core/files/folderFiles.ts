// フォルダの中のファイルの操作（読む・保存・作る・名前の変更・動かす・ゴミ箱へ・中身をそのまま）。ファイルのタブとノートが同じ関数を使う。
// パスは root からの相対（区切りは /）で受け、外を指さないか（リンクの先も）必ず確かめる
import { createHash } from "node:crypto";
import type { Stats } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import type { FileContent, SavedFile } from "@shared/foundation/fileTypes";
import { baseName, isSameFileName, isUnder } from "@shared/foundation/path";
import { Conflict, Invalid, NotFound } from "@/foundation/core/errors";
import { isInside, relativeApiPath } from "@/foundation/core/system/paths";
import { copyTree, type CopyProgress } from "./copyTree";

export interface FolderFilesOptions {
  /** 外を指したときの文（「リポジトリの外のファイルです」「ノートのフォルダの外のファイルです」） */
  outsideMessage: string;
  /** asset で読む上限（バイト） */
  maxAssetBytes: number;
  /** 「.」で始まる名前を作る・保存する・動かす・ゴミ箱へ入れる・名前に使うのを断る（ノート。読むのは断らない） */
  rejectDotNames?: boolean;
}

export interface FolderFiles {
  readonly root: string;
  /** 中のパスか（字面）。中の絶対パスを返す。外・root そのものは Invalid */
  inside(rel: string): Promise<string>;
  /** リンクをたどった実体も中か（実体のパスを返す）。なければ NotFound */
  resolve(rel: string): Promise<string>;
  exists(rel: string): Promise<boolean>;
  /** from を動かす先 to に、from とは別のものがあるか（大文字・小文字や濁点の分け方だけを変えるときの from 自身は数えない） */
  taken(from: string, to: string): Promise<boolean>;
  /** 中身（MAX_FILE_BYTES まで。NUL があればバイナリ） */
  read(rel: string): Promise<FileContent>;
  /**
   * いまあるファイルを保存する（文字は UTF-8、バイトはそのまま）。baseHash（開いたときの指紋）といまの中身が違えば Conflict（null なら確かめない）。
   * beforeWrite は確かめたあと・書く前に、ファイルの実体のパスで呼ぶ（元を控えるなど。投げたら書かない）
   */
  write(rel: string, content: string | Uint8Array, baseHash: string | null, o?: { beforeWrite?: (real: string) => Promise<unknown> }): Promise<SavedFile>;
  /** 作る。beforeCreate を渡した場合は親を作らず、名前と境界を確認してから作成直前に呼ぶ。 */
  create(rel: string, kind: { dir: boolean; content?: string | Uint8Array }, beforeCreate?: () => Promise<void>): Promise<void>;
  /** 同じフォルダの中で名前を変える（大文字・小文字や濁点の分け方だけの変更は許す）。変えたあとの相対パスを返す */
  rename(rel: string, name: string): Promise<string>;
  /** ほかのフォルダへ動かす（フォルダをその中へは動かさない。行き先に同じ名前があれば Conflict。同じフォルダの中で、大文字・小文字や濁点の分け方だけを変えるなら動かす。行き先の途中のフォルダのリンクが外を指せば Invalid） */
  move(from: string, to: string): Promise<void>;
  /** ほかのフォルダ（dest）の中へ動かす（名前の決まりは move と同じ。行き先に同じ名前があれば Conflict。片方がもう片方の中なら Invalid。別のディスクなら写してから消す） */
  moveTo(from: string, dest: FolderFiles, to: string): Promise<void>;
  /** 動かす先の用意: 名前を確かめ、同じ名前があれば Conflict、いまある途中のフォルダのリンクが外を指せば Invalid。途中のフォルダを作り、絶対パスを返す（moveTo が行き先の側で呼ぶ） */
  placeFor(rel: string): Promise<string>;
  /** 中身をそのまま（実体も中・上限まで。ファイルでなければ NotFound） */
  asset(rel: string): Promise<Buffer>;
  /** ファイルの実体のパスと大きさ（実体も中・上限なし。流して返すルートが読む。ファイルでなければ NotFound） */
  rawFile(rel: string): Promise<{ path: string; size: number }>;
  /** ゴミ箱へ（なければ NotFound。入れ方は put に任せる） */
  trash<T>(rel: string, put: (abs: string) => Promise<T>): Promise<T>;
}

/** 中身を返す上限（バイト） */
export const MAX_FILE_BYTES = 1_000_000;

/** 中身の指紋（保存の前に、開いたあとでほかで変わっていないか比べる） */
export const hashOf = (data: Uint8Array) => createHash("sha1").update(data).digest("hex");

/** なければ NotFound にする（ほかの失敗はそのまま） */
const notFound = (rel: string) => (e: unknown) => {
  if ((e as { code?: unknown }).code === "ENOENT") throw new NotFound(`ファイルが見つかりません: ${rel}`);
  throw e;
};

const lstatOrNull = (abs: string) => fs.lstat(abs).catch(() => null);

/** 同じフォルダの中で、大文字・小文字や濁点の分け方だけを変えるか（フォルダは文字のまま比べる: 親の書き方だけを変えて動かしても、ディスクの親の名前は変わらないため） */
const changesSpelling = (from: string, to: string) => path.dirname(from) === path.dirname(to) && isSameFileName(path.basename(from), path.basename(to));

/** ディスクの中の実体（ファイル・フォルダ・リンクそのもの）の見分け */
type Entity = Pick<Stats, "ino" | "dev">;

/**
 * from の名前を to に変えるとき、to で見つかったもの there は from 自身 self か（macOS では、書き方だけが違う名前でも from 自身が見つかる）。
 * 名前と実体の両方で比べる: 名前の違うハードリンクも同じ実体になり、大文字・小文字を区別するディスクでは、書き方だけが違う別のものがある
 */
export const isRenamedSelf = (from: string, to: string, self: Entity | null, there: Entity): boolean => changesSpelling(from, to) && self !== null && self.ino === there.ino && self.dev === there.dev;

/** 動かす先 to に、動かす元 from とは別のものがあるか（どちらも絶対パス。from が null なら、新しく作るとき） */
export async function takenByOther(from: string | null, to: string): Promise<boolean> {
  const there = await lstatOrNull(to);
  return there !== null && (from === null || !isRenamedSelf(from, to, await lstatOrNull(from), there));
}

/**
 * 名前を変える。書き方だけを変えたとき、ディスクの名前がそのままなら断る（区別するディスクでは、濁点の分け方だけの変更が、変わらないまま成功になる）。
 * 確かめる一覧を読めないだけなら成功とする（名前はもう変わっているので、失敗にすると、状態や記録が前のパスに残る）
 */
async function renamePath(from: string, to: string): Promise<void> {
  await fs.rename(from, to);
  if (!changesSpelling(from, to)) return;
  const names = await fs.readdir(path.dirname(to)).catch(() => null);
  if (names === null) return;
  if (names.includes(path.basename(from)) && !names.includes(path.basename(to))) throw new Invalid(`このディスクでは「${path.basename(to)}」に変えられません（濁点の書き方だけの違いのため）`);
}

/** 移す（同じディスクなら名前の変更、別のディスクなら写してから消す。onProgress を渡すと、写すときに写した量を知らせる） */
export async function movePath(from: string, to: string, opts: { onProgress?: CopyProgress } = {}): Promise<void> {
  try {
    await fs.rename(from, to);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e;
    if (opts.onProgress) await copyTree(from, to, opts.onProgress);
    else await fs.cp(from, to, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true, errorOnExist: true, force: false });
    await fs.rm(from, { recursive: true, force: true });
  }
}

/** 区切り・「.」「..」・空の階層は名前に使えない */
const badSegment = (part: string) => !part.trim() || part === "." || part === ".." || /[\\\0]/.test(part);

export function folderFiles(root: string, opts: FolderFilesOptions): FolderFiles {
  const realRoot = () => fs.realpath(root);
  const inside = async (rel: string) => {
    const top = await realRoot();
    const target = path.resolve(top, rel);
    if (path.isAbsolute(rel) || target === top || !isInside(top, target)) throw new Invalid(opts.outsideMessage);
    return target;
  };
  /** 作る・動かす・ゴミ箱へ入れる名前（ノートは「.」で始まる名前を断る） */
  const checkDots = (rel: string) => {
    if (opts.rejectDotNames && rel.split("/").some((part) => part.startsWith("."))) throw new Invalid("「.」で始まる名前は使えません");
  };
  /** 名前を確かめてから、中の絶対パスにする */
  const named = (rel: string) => {
    checkDots(rel);
    return inside(rel);
  };
  const resolve = async (rel: string) => {
    const real = await fs.realpath(await inside(rel)).catch(notFound(rel));
    await inside(path.relative(await realRoot(), real));
    return real;
  };
  /** いまある途中のフォルダが、リンクで外を指していないか（作ったものが外に出ないように） */
  const assertParentsInside = async (target: string) => {
    let existing = path.dirname(target);
    while (!(await lstatOrNull(existing))) existing = path.dirname(existing);
    if (!isInside(await realRoot(), await fs.realpath(existing))) throw new Invalid(opts.outsideMessage);
  };
  /** ファイルの実体（ファイルでなければ Invalid） */
  const fileOf = async (rel: string) => {
    const real = await resolve(rel);
    const stat = await fs.stat(real);
    if (!stat.isFile()) throw new Invalid("ファイルではありません");
    return { real, size: stat.size };
  };
  /** そのまま返すファイル（ページ・画面の <img> などが読むものなので、フォルダを指したときも「ない」にする） */
  const rawFile = async (rel: string) => {
    const real = await resolve(rel);
    const stat = await fs.stat(real);
    if (!stat.isFile()) throw new NotFound(`ファイルが見つかりません: ${rel}`);
    return { path: real, size: stat.size };
  };
  return {
    root,
    inside,
    resolve,
    exists: async (rel) => (await lstatOrNull(await inside(rel))) !== null,
    taken: async (from, to) => takenByOther(await inside(from), await inside(to)),
    async read(rel) {
      const { real, size } = await fileOf(rel);
      const handle = await fs.open(real, "r");
      try {
        const buffer = Buffer.alloc(Math.min(size, MAX_FILE_BYTES));
        await handle.read(buffer, 0, buffer.length, 0);
        // 先頭に NUL があればバイナリとみなす（git と同じ考え方）
        const binary = buffer.subarray(0, 8000).includes(0);
        const truncated = size > MAX_FILE_BYTES;
        return { content: binary ? "" : buffer.toString("utf8"), hash: binary || truncated ? "" : hashOf(buffer), binary, truncated };
      } finally {
        await handle.close();
      }
    },
    async write(rel, content, baseHash, o = {}) {
      checkDots(rel);
      const { real } = await fileOf(rel);
      // 開いたあとで、ほかで（エージェントなどが）変えていたら上書きしない（エージェントの作業を消さないため）
      if (baseHash !== null && hashOf(await fs.readFile(real)) !== baseHash) throw new Conflict("開いたあとで、ほかでファイルが変わりました");
      await o.beforeWrite?.(real);
      const data = typeof content === "string" ? Buffer.from(content, "utf8") : content;
      await fs.writeFile(real, data);
      return { hash: hashOf(data) };
    },
    async create(rel, kind, beforeCreate) {
      checkDots(rel);
      if (rel.split("/").some(badSegment)) throw new Invalid("その名前は使えません");
      const target = await inside(rel);
      if (await lstatOrNull(target)) throw new Conflict(`「${baseName(rel)}」はもうあります`);
      await assertParentsInside(target);
      if (beforeCreate) await beforeCreate();
      else await fs.mkdir(path.dirname(target), { recursive: true });
      if (kind.dir) await fs.mkdir(target);
      else await fs.writeFile(target, kind.content ?? "", { flag: "wx" });
    },
    async rename(rel, name) {
      const trimmed = name.trim();
      if (badSegment(trimmed) || trimmed.includes("/")) throw new Invalid("その名前は使えません");
      checkDots(trimmed);
      const from = await named(rel);
      await fs.lstat(from).catch(notFound(rel));
      const to = path.join(path.dirname(from), trimmed);
      if (to === from) return rel;
      if (await takenByOther(from, to)) throw new Conflict(`「${trimmed}」はもうあります`);
      await renamePath(from, to);
      return relativeApiPath(await realRoot(), to);
    },
    async move(from, to) {
      const source = await named(from);
      const target = await named(to);
      if (!(await lstatOrNull(source))) throw new NotFound(`ファイルが見つかりません: ${from}`);
      const top = await realRoot();
      const [fromRel, toRel] = [relativeApiPath(top, source), relativeApiPath(top, target)];
      if (toRel !== fromRel && isUnder(toRel, fromRel)) throw new Invalid("フォルダを、その中へは動かせません");
      if (await takenByOther(source, target)) throw new Conflict(`行き先に同じ名前の「${baseName(to)}」があります`);
      await assertParentsInside(target);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await renamePath(source, target);
    },
    async placeFor(rel) {
      const target = await named(rel);
      if (await lstatOrNull(target)) throw new Conflict(`行き先に同じ名前の「${baseName(rel)}」があります`);
      await assertParentsInside(target);
      await fs.mkdir(path.dirname(target), { recursive: true });
      return target;
    },
    async moveTo(from, dest, to) {
      const source = await named(from);
      if (!(await lstatOrNull(source))) throw new NotFound(`ファイルが見つかりません: ${from}`);
      // 2 つのフォルダが重なっている（片方がもう片方の中にある）と、フォルダをその中へ写すことになる
      const target = path.resolve(await fs.realpath(dest.root), to);
      const realSource = path.resolve(await realRoot(), from);
      if (isInside(realSource, target) || realSource === target) throw new Invalid("フォルダを、その中へは動かせません");
      await movePath(source, await dest.placeFor(to));
    },
    async asset(rel) {
      const { path: real, size } = await rawFile(rel);
      if (size > opts.maxAssetBytes) throw new Invalid(`ファイルが大きすぎます（上限 ${opts.maxAssetBytes / 1024 / 1024} MB）`);
      return fs.readFile(real);
    },
    rawFile,
    async trash(rel, put) {
      const target = await named(rel);
      await fs.lstat(target).catch(notFound(rel));
      return put(target);
    },
  };
}

/** 作業場所のファイルの asset で読む上限（HTML のファイルのプレビューが読むページ・CSS・画像） */
const WORKPLACE_ASSET_BYTES = 30 * 1024 * 1024;

/** 作業場所（本体・ワークツリー）の中のファイル（ファイルの機能と、Git の差分・記録のパスの確かめが同じ関数を使う） */
export function workplaceFiles(dir: string): FolderFiles {
  return folderFiles(dir, { outsideMessage: "リポジトリの外のファイルです", maxAssetBytes: WORKPLACE_ASSET_BYTES });
}
