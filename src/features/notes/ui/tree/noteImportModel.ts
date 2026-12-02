// Finder から落としたファイル・フォルダをノートの欄へ入れるときの決まり（純粋）: 落とせる所・移すか写すか・同じ名前の聞き方・入れたあとの知らせ・開くもの・見せるフォルダ
import { ancestorsOf, baseName } from "@shared/foundation/path";
import { isHiddenNotePath } from "@shared/notes/fileKinds";
import type { NoteImportResult } from "@shared/notes/types";
import { TRASH_KEEP_DAYS } from "@shared/trash/types";

/** そのフォルダ（"" は欄の根）へ落とせるか（隠しフォルダの中へは入れない。隠しファイルは見るだけで、コアも断る） */
export const canImportInto = (folder: string): boolean => !isHiddenNotePath(folder);

/** 運んできた側が移すのを許す effectAllowed（ほかは写すだけ。読み取り専用のディスクなど） */
const MOVE_ALLOWED: ReadonlySet<string> = new Set(["move", "copyMove", "linkMove", "all", "uninitialized"]);

/**
 * 落とすときの印（⌥ を押していれば写す。Finder と同じくカーソルに「＋」が付く）。運んできた側が移すのを許さなければ写すの印にする
 * （許さない印を付けると落とせなくなるため。そのときも移すつもりで頼み、元を消せなければ写しただけと知らせる）
 */
export const importDropEffect = (altKey: boolean, effectAllowed: string): "copy" | "move" => (altKey || !MOVE_ALLOWED.has(effectAllowed) ? "copy" : "move");

/** 一度に並べる名前の数（多ければ残りは数だけ） */
const MAX_LISTED = 10;

/** 名前を「・名前」の行にして並べる（多ければ「ほか n 件」） */
function listed(names: readonly string[]): string {
  const lines = names.slice(0, MAX_LISTED).map((n) => `・${n}`);
  if (names.length > lines.length) lines.push(`ほか ${names.length - lines.length} 件`);
  return lines.join("\n");
}

/** 行き先に同じ名前があったときの問い（1 つなら題に名前、いくつもなら名前を並べる） */
export function importConflictQuestion(conflicts: readonly string[], copy: boolean): { title: string; message: string } {
  const only = conflicts.length === 1 ? conflicts[0] : undefined;
  const how = `両方残すと、${copy ? "写す" : "入れる"}ほうに「名前 2」のような番号を付けます。置き換えると、いまあるほうは Kickoff のゴミ箱に入ります（${TRASH_KEEP_DAYS} 日は戻せます）。`;
  if (only !== undefined) return { title: `「${only}」はもうあります`, message: how };
  return { title: `同じ名前が ${conflicts.length} 件あります`, message: `${listed(conflicts)}\n\n${how}` };
}

/**
 * 入れたあとの知らせの文（なければ null）: いくつも入れたら件数（1 つなら開くので出さない）・macOS のゴミ箱へ入れられなかった元の数（kept。写しは残る）・
 * 「.」で始まる名前で入れなかった数
 */
export function importSummary(result: Pick<NoteImportResult, "imported" | "skipped">, copy: boolean, kept: number): string | null {
  const parts: string[] = [];
  const count = result.imported.length;
  if (count > 1) parts.push(`${count} 件をノートに${copy ? "写しました" : "入れました"}`);
  if (kept > 0) parts.push(`元を消せなかったので、${count > 1 ? `${kept} 件は` : ""}写しました（元はそのまま残っています）`);
  if (result.skipped.length > 0) parts.push(`「.」で始まる名前の ${result.skipped.length} 件は入れませんでした`);
  return parts.length > 0 ? `${parts.join("。")}。` : null;
}

/** 入れられなかったものの行（名前: 理由） */
export const importFailureLines = (failed: NoteImportResult["failed"]): string[] => failed.map((f) => `${baseName(f.source)}: ${f.message}`);

/** 入れたあとに開くファイル（最初のファイル。フォルダは開かず、木で広げる） */
export const firstImportedFile = (imported: NoteImportResult["imported"]): string | null => imported.find((i) => !i.dir)?.path ?? null;

/** 入れたものを見せるために開くフォルダ（入れた先の親と、入れたフォルダそのもの。重ねない） */
export const foldersShowingImported = (imported: NoteImportResult["imported"]): string[] => [...new Set(imported.flatMap((i) => [...ancestorsOf(i.path), ...(i.dir ? [i.path] : [])]))];
