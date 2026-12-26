// Finder から落としたファイル・フォルダを、ノートの置き場のフォルダへ入れる（POST …/notes/import）。
// 先にすべてを確かめ（絶対パス・あるか・ノートのフォルダの中でないか・自分の中へ入れないか）、だめなら何も動かさずに断る。
// 同じ名前は、扱い（conflict）がなければ何も入れずに名前を返し、画面が聞いてから頼み直す。「.」で始まる名前は入れずに返す（隠しファイルは見るだけ）。
// 移すのは同じディスクなら名前の変更。別のディスク・元の場所を書き換えられないときは写して確かめ、元はコアで消さずに返す（画面が macOS のゴミ箱へ入れる。
// 途中で失敗しても元が残り、ゴミ箱からなら戻せるように）。1 つずつ入れ、失敗したものは飛ばして返す
import fs from "node:fs/promises";
import path from "node:path";
import type { Actor } from "@shared/foundation/actors";
import { errorMessage } from "@shared/foundation/errors";
import { joinPath, numberedName } from "@shared/foundation/path";
import { areaOrNotes, type NoteArea } from "@shared/notes/areas";
import type { NoteImportBody, NoteImportConflict } from "@shared/notes/api";
import { isHiddenNotePath } from "@shared/notes/fileKinds";
import type { NoteImportResult } from "@shared/notes/types";
import type { Project } from "@shared/projects/types";
import { Invalid, NotFound } from "@/foundation/core/errors";
import type { FolderFiles } from "@/foundation/core/files/folderFiles";
import { isInside, isInsideAnyLoose, realPathLoose } from "@/foundation/core/system/paths";
import { copyVerified } from "./importCopy";
import { noteFiles, type NoteService, type NoteTrash } from "./service";

export interface NoteImportDeps {
  notes: Pick<NoteService, "writableDir" | "refuseTarget" | "imported" | "trash">;
  /** 人が入れたとき、置き換える前のノートをゴミ箱へ入れる */
  trashByUser: NoteTrash;
  /** ノートのフォルダ（どのプロジェクトのも・共通のも）と AI に見せないノートの場所。その中のもの・それを中に持つものは入れない（中の移動は一覧の中で。ノートのチャットが付いていくように） */
  noteRoots(): string[];
  /** 名前の変更で移す（テストが別のディスクの道を通す） */
  rename?: (from: string, to: string) => Promise<void>;
}

/** 入れる関数（パスは置き場のフォルダからの相対で返す。by は入れたのが人か AI か） */
export type NoteImport = (project: Project, body: NoteImportBody, by: Actor) => Promise<NoteImportResult>;

/** 名前の変更で移せないとき、写して入れる失敗（別のディスク・元の場所を書き換えられない。元を消せるかは macOS のゴミ箱へ入れるときに分かる） */
const COPY_INSTEAD = new Set(["EXDEV", "EACCES", "EPERM", "EROFS"]);

/** 名前の見分け（macOS のふつうのディスクと同じく、大文字・小文字と濁点の書き方の違いを同じとみなす） */
const keyOf = (name: string) => name.normalize("NFC").toLowerCase();

/** 確かめた元 */
interface Source {
  abs: string;
  name: string;
  dir: boolean;
}

/** 元を確かめる（ないものは 404、リンク・ファイルでもフォルダでもないもの・ノートのフォルダの中・それを持つもの・入れる先を中に持つものは 400） */
async function checkSource(raw: string, roots: readonly string[], destination: string): Promise<Source> {
  const abs = path.resolve(raw);
  const stat = await fs.lstat(abs).catch(() => null);
  if (!stat) throw new NotFound(`ファイルが見つかりません: ${abs}`);
  // リンクを入れても一覧に出ず、たどった先は動かないので断る
  if (stat.isSymbolicLink()) throw new Invalid(`リンク（シンボリックリンク）は入れられません: ${abs}`);
  if (!stat.isFile() && !stat.isDirectory()) throw new Invalid(`ファイルでもフォルダでもありません: ${abs}`);
  if (isInsideAnyLoose(roots, abs)) throw new Invalid(`ノートのフォルダの中のものは、ノートの一覧の中で動かしてください: ${abs}`);
  const real = realPathLoose(abs);
  if (isInside(real, destination)) throw new Invalid(`フォルダを、その中へは入れられません: ${abs}`);
  if (roots.some((root) => isInside(real, realPathLoose(root)))) throw new Invalid(`ノートのフォルダを中に持つフォルダは入れられません: ${abs}`);
  return { abs, name: path.basename(abs), dir: stat.isDirectory() };
}

/** 入れる先のフォルダ（置き場のフォルダからの相対。"" はいちばん上）の絶対パス（実体の上で。外・隠しフォルダ・ファイルは 400。まだなければ入れるときに作る） */
async function checkFolder(files: FolderFiles, folder: string): Promise<string> {
  if (!folder) return fs.realpath(files.root);
  if (isHiddenNotePath(folder)) throw new Invalid("「.」で始まるフォルダには入れられません（隠しファイルは見るだけです）");
  const abs = await files.inside(folder);
  const stat = await fs.stat(abs).catch(() => null);
  if (stat && !stat.isDirectory()) throw new Invalid(`フォルダではありません: ${folder}`);
  return abs;
}

/** 移す（copy なら写す）。写して入れたら "copied"（元は残っている） */
async function put(source: string, target: string, copy: boolean, rename: (from: string, to: string) => Promise<void>): Promise<"moved" | "copied"> {
  if (copy) {
    await copyVerified(source, target);
    return "copied";
  }
  try {
    await rename(source, target);
    return "moved";
  } catch (e) {
    if (!COPY_INSTEAD.has((e as NodeJS.ErrnoException).code ?? "")) throw e;
    await copyVerified(source, target);
    return "copied";
  }
}

export function createNoteImport(d: NoteImportDeps): NoteImport {
  const rename = d.rename ?? fs.rename;
  return async (project, body, by) => {
    const area: NoteArea = areaOrNotes(body.area);
    const conflict: NoteImportConflict = body.conflict ?? "ask";
    const root = await d.notes.writableDir(project, area);
    const files = noteFiles(root);
    const folder = body.dir ?? "";
    const destination = await checkFolder(files, folder);
    const roots = [root, ...d.noteRoots()];
    const sources: Source[] = [];
    for (const raw of new Set(body.sources)) sources.push(await checkSource(raw, roots, destination));
    const skipped = sources.filter((s) => s.name.startsWith(".")).map((s) => s.abs);
    const wanted = sources.filter((s) => !s.name.startsWith("."));
    // 入れる先にいまある名前（見分けの形 → いまの名前。置き換えるときは、いまの名前でゴミ箱へ入れる）
    const existing = new Map((await fs.readdir(destination).catch(() => [] as string[])).map((name) => [keyOf(name), name]));
    const result: NoteImportResult = { imported: [], conflicts: [], skipped, failed: [], trash_sources: [] };
    if (conflict === "ask") {
      // 落としたものどうしで同じ名前のときも、ぶつかったとして聞く
      const seen = new Set<string>();
      for (const s of wanted) {
        if (existing.has(keyOf(s.name)) || seen.has(keyOf(s.name))) result.conflicts.push(s.name);
        seen.add(keyOf(s.name));
      }
      if (result.conflicts.length > 0) return result;
    }
    // この回で入れた名前（落としたものどうしで同じ名前なら、置き換えるときも番号を付ける。入れたばかりのものをゴミ箱へ入れない）
    const placed = new Set<string>();
    const taken = (name: string) => existing.has(keyOf(name)) || placed.has(keyOf(name));
    for (const s of wanted) {
      try {
        let name = s.name;
        const current = existing.get(keyOf(name));
        const replaced = placed.has(keyOf(name)) || conflict !== "replace" ? undefined : current;
        if (replaced === undefined && taken(name)) name = numberedName(s.name, taken);
        const rel = joinPath(folder, name);
        // 置き換える前のものをゴミ箱へ入れる前に、行き先を確かめる
        d.notes.refuseTarget(project, rel, area);
        if (replaced !== undefined) await (by === "user" ? d.trashByUser : d.notes.trash.bind(d.notes))(project, joinPath(folder, replaced), area);
        placed.add(keyOf(name));
        const how = await put(s.abs, await files.placeFor(rel), body.copy, rename);
        if (how === "copied" && !body.copy) result.trash_sources.push(s.abs);
        result.imported.push({ path: rel, dir: s.dir });
      } catch (e) {
        result.failed.push({ source: s.abs, message: errorMessage(e) });
      }
    }
    if (result.imported.length > 0) d.notes.imported(project, result.imported, area, by);
    return result;
  };
}
