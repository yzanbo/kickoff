// Finder から落としたファイル・フォルダを、ノートの欄のフォルダへ入れる（移す。⌥ を押しながらなら写す）。行き先に同じ名前があれば、
// 両方残す / 置き換える / やめるを聞いてから頼み直す。コアが写して入れた元（別のディスク・元の場所を書き換えられない）は、ここで macOS のゴミ箱へ入れる
// （コアは別のプロセスなので、メインに頼む）。入れられなければ写しは残したまま知らせる
import { joinPath } from "@shared/foundation/path";
import { areaField } from "@shared/notes/areas";
import { NOTE_IMPORT_CONFLICT_LABELS, type NoteImportConflict } from "@shared/notes/api";
import type { NoteImportResult } from "@shared/notes/types";
import { alert, choose, reportFailure } from "@/foundation/ui/kit/ask";
import { showToast } from "@/foundation/ui/kit/toast";
import { filePathOf } from "@/foundation/ui/lib/desktopApp";
import { moveToMacTrash } from "@/foundation/ui/external/native";
import { notesApi } from "@/features/notes/ui/api";
import { invalidateNoteList } from "@/features/notes/ui/store";
import { confirmLeaveNotesUnder } from "@/features/notes/ui/noteLeave";
import { showAiHiddenIntro } from "@/features/notes/ui/aiHiddenNotes";
import { importConflictQuestion, importFailureLines, importSummary } from "./noteImportModel";
import type { NoteSectionRef } from "./noteMoveModel";

/** 同じ名前があったときに選んだ扱い（やめたら null）。置き換えるなら、置き換えられるノートの書きかけも先に聞く */
async function askConflict(section: NoteSectionRef, folder: string, conflicts: readonly string[], copy: boolean): Promise<Exclude<NoteImportConflict, "ask"> | null> {
  const { title, message } = importConflictQuestion(conflicts, copy);
  const picked = await choose<Exclude<NoteImportConflict, "ask">>({
    title,
    message,
    choices: [
      { value: "keep_both", label: NOTE_IMPORT_CONFLICT_LABELS.keep_both, primary: true },
      { value: "replace", label: NOTE_IMPORT_CONFLICT_LABELS.replace },
    ],
  });
  if (!picked) return null;
  if (picked.value === "replace") {
    for (const name of conflicts) if (!(await confirmLeaveNotesUnder(section.projectId, section.area, joinPath(folder, name)))) return null;
  }
  return picked.value;
}

/** 写して入れた元を macOS のゴミ箱へ入れ、入れられなかった数を返す（読み取り専用の場所・Mac のアプリでない画面では入れられない） */
async function trashSources(sources: readonly string[]): Promise<number> {
  let kept = 0;
  for (const source of sources) if (!(await moveToMacTrash(source).catch(() => false))) kept++;
  return kept;
}

/**
 * 落としたファイル（files）を欄 section のフォルダ folder（"" は根）へ入れる（copy なら写す）。1 つでも入れたら onImported（欄が開いて見せ、最初のファイルを開く）。
 * 件数・入れなかったもの・元を消せなかったものは知らせ、入れられなかったものはまとめて出す
 */
export async function importDroppedFiles(section: NoteSectionRef, files: readonly File[], folder: string, copy: boolean, onImported: (result: NoteImportResult) => void): Promise<void> {
  const sources = files.map(filePathOf).filter((p): p is string => p !== null);
  // ページの画像などのドラッグは、ディスクの場所がない
  if (sources.length === 0) return showToast("ディスクのファイル・フォルダだけをノートに入れられます");
  if (section.area === "ai_hidden") await showAiHiddenIntro();
  const send = (conflict?: NoteImportConflict) =>
    notesApi("POST /api/projects/:projectId/notes/import", {
      params: { projectId: section.projectId },
      body: { sources, dir: folder || null, copy, ...areaField(section.area), ...(conflict ? { conflict } : {}) },
    });
  const run = async () => {
    let result = await send();
    if (result.conflicts.length > 0) {
      const conflict = await askConflict(section, folder, result.conflicts, copy);
      if (!conflict) return;
      result = await send(conflict);
    }
    // 知らせを待たずに取り直す
    invalidateNoteList(section.projectId, section.area);
    const kept = await trashSources(result.trash_sources);
    const summary = importSummary(result, copy, kept);
    if (summary) showToast(summary);
    if (result.imported.length > 0) onImported(result);
    if (result.failed.length > 0) await alert("ノートに入れられなかったものがあります", importFailureLines(result.failed).join("\n"));
  };
  await run().catch(reportFailure("ノートに入れられませんでした"));
}
