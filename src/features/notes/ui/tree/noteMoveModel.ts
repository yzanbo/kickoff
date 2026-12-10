// ノートを運ぶ・欄の間で動かすときの決まり（純粋）。ドラッグの落とせる所（noteDrag.ts）と、欄の間で動かす組・動かしたあとの開いているフォルダ（noteTransfer.ts・useNoteActions.ts）
import { ancestorsOf, baseName, isUnder, joinPath, remapPrefix } from "@shared/foundation/path";
import { projectPathsOf } from "@/foundation/ui/kit/drag/dragKind";
import { topLevelPaths } from "@/foundation/ui/kit/list/treeModel";
import { noteKeyPath, noteOfKeyPath, readNoteArea, type NoteArea } from "@shared/notes/areas";
import { isHiddenNotePath } from "@shared/notes/fileKinds";
import { parentOf } from "@/features/notes/ui/notePaths";

/** 運んでいるノート・フォルダ（どの欄 = プロジェクトと置き場の、どのパス。一覧で選んだものをまとめて運ぶこともある） */
export interface NoteDragData {
  projectId: number;
  area: NoteArea;
  paths: readonly string[];
}

/** ドラッグの中身（JSON を読んだもの）を運んでいるノートとして読む（パスのない・形が合わないものは undefined。置き場が分からなければふつうのノート） */
export function noteDragOf(value: unknown): NoteDragData | undefined {
  const picked = projectPathsOf(value);
  return picked && { ...picked, area: readNoteArea((value as { area?: unknown }).area) };
}

/** ノートの欄（プロジェクトと置き場） */
export interface NoteSectionRef {
  projectId: number;
  area: NoteArea;
}

/** 欄の見分け（選んでいる欄・欄の部品のキー） */
export const sectionKey = (projectId: number, area: NoteArea) => `${projectId}:${area}`;

/** 同じ欄か */
export const sameSection = (a: NoteSectionRef, b: NoteSectionRef) => a.projectId === b.projectId && a.area === b.area;

/**
 * 欄の間で動かせるか: ふつうのノートどうしはどの欄へも（共通のノート ⇔ プロジェクトなど。ノートのチャットも移す）。AI に見せないノートが関わるのは
 * 同じプロジェクトの中だけ（ふつうのノート ⇔ AI に見せないノート。AI に見せないノートをほかのプロジェクトへは動かさない）
 */
export function canTransferNotes(from: NoteSectionRef, to: NoteSectionRef): boolean {
  return from.projectId === to.projectId || (from.area === "notes" && to.area === "notes");
}

/**
 * 運んでいるものを、その欄（section）のフォルダ folder（"" は欄の根）へ落とせるか。同じ欄なら、自分自身・自分の中のフォルダには入れられず
 * （まとめて運んでいれば、どれか 1 つでも）、どれもいまあるフォルダなら何も変わらないので落とせない。ほかの欄からは、動かせる欄（canTransferNotes）なら
 * どのフォルダへも落とせる（同じ名前はコアが断る）。何を運んでいるか分からないとき（ほかのウィンドウから運んできたなど）は落とせることにする。
 * 隠しフォルダの中へはいつも落とせない（隠しファイルは見るだけ。コアも「.」で始まる名前の中へ動かすのを断る）
 */
export function canDropNotes(dragging: NoteDragData | null, section: NoteSectionRef, folder: string): boolean {
  if (isHiddenNotePath(folder)) return false;
  if (!dragging || dragging.paths.length === 0) return true;
  if (!sameSection(dragging, section)) return canTransferNotes(dragging, section);
  if (dragging.paths.some((p) => folder === p || isUnder(folder, p))) return false;
  return dragging.paths.some((p) => parentOf(p) !== folder);
}

/** 欄の間で動かす組（フォルダとその中を両方選んでいればフォルダだけ。行き先は行き先の欄の folder の下の同じ名前） */
export const crossMoves = (paths: readonly string[], folder: string): { from: string; to: string }[] => topLevelPaths(paths).map((from) => ({ from, to: joinPath(folder, baseName(from)) }));

/** そのノート（置き場を含めた noteKeyPath）を見せるために開くフォルダ（同じく noteKeyPath。置き場の根は入れない） */
export function foldersShowing(keyPath: string): string[] {
  const { area, path } = noteOfKeyPath(keyPath);
  return ancestorsOf(path).map((p) => noteKeyPath(area, p));
}

/**
 * 欄の間で動かしたあとの開いているフォルダ（パスは置き場を含めた noteKeyPath。元の欄からは動かしたものとその中を外し、行き先の欄には付け替えたものと、動かした先を見せる親のフォルダを足す）
 */
export function foldersAfterTransfer(fromOpen: readonly string[], toOpen: readonly string[], from: string, to: string): { from: string[]; to: string[] } {
  const moved = fromOpen.filter((p) => isUnder(p, from)).map((p) => remapPrefix(p, from, to));
  return { from: fromOpen.filter((p) => !isUnder(p, from)), to: [...new Set([...toOpen, ...moved, ...foldersShowing(to)])] };
}

/** 動かした 1 回の名前（画面の操作のあとの付け替えと、コアの知らせ notes の moved を突き合わせる） */
export const noteMoveKey = (m: { projectId: number; from: string; to: string; toProjectId: number }): string => `${m.projectId}\n${m.from}\n${m.toProjectId}\n${m.to}`;

/**
 * 同じ 1 回の動かしを 2 つの道（画面の操作の直後と、コアの知らせ）から受けたとき、先に来た方だけを通す（後から来た方は覚えを消して通さない）。
 * AI が動かしたときは知らせだけが来る（覚えが残っても、次に同じ動かしをしたとき 1 回だけ通るだけ）
 */
export function createOncePerMove() {
  const seen = new Set<string>();
  return (key: string): boolean => {
    if (seen.delete(key)) return false;
    seen.add(key);
    return true;
  };
}
