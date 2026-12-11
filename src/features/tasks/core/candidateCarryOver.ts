// 前の呼び名の置き場「タスク/受け箱/」を「タスク/タスク候補/」へ引き継ぐ（中の候補・見出し・控えごと）。
// 候補の状態の行・記録・確かめは置き場からの相対パスで持つので、同じ相対パスへ動かせば DB はそのまま当たる（structure の noteMoved も消さずに通す）。
// 中のものはノートの操作の道（notes の move）で動かす（ノートのチャット・外の画像の許可・参考資料のノートが付いていく）。
// どの手順も、終わったところから流し直せる形にする（途中で止まっても、次に流せば続きから進む）。新しい置き場に同じ名前があるものは上書きせず前の置き場に残す
import fs from "node:fs/promises";
import path from "node:path";
import { joinPath } from "@shared/foundation/path";
import type { Project } from "@shared/projects/types";
import { CANDIDATE_BACKUP_FILE, CANDIDATE_FOLDER, TASK_ROOT } from "@shared/tasks/names";

/** 前の呼び名の置き場（タスクの置き場の直下） */
const LEGACY_FOLDER = "受け箱";
/** 前の呼び名の控え（置き場の直下） */
const LEGACY_BACKUP_FILE = ".kickoff-inbox.json";

/** ノートのフォルダからの相対パスが前の置き場の中なら、置き場からの相対（置き場そのものは ""。外なら null。candidateRelOf と同じ形） */
export function legacyCandidateRelOf(notePath: string): string | null {
  const root = `${TASK_ROOT}/${LEGACY_FOLDER}`;
  if (notePath === root) return "";
  return notePath.startsWith(`${root}/`) ? notePath.slice(root.length + 1) : null;
}

export interface CarryOverDeps {
  /** ノートの操作の道で動かす（from・to はノートのフォルダからの相対） */
  move(project: Project, from: string, to: string): Promise<unknown>;
}

/** リンクはたどらずに読む（ない・読めないなら null） */
const lstat = (file: string) => fs.lstat(file).catch(() => null);

/**
 * 前の置き場の控えを、新しい置き場の控えにする（新しい控えがもうあれば、DB から書いた新しいほうを残し、前のものは消す。控えは DB の写しで、正は DB）
 */
async function carryBackup(legacyBackup: string, candidateDir: string): Promise<void> {
  if (!(await lstat(legacyBackup))?.isFile()) return;
  const target = path.join(candidateDir, CANDIDATE_BACKUP_FILE);
  if (await lstat(target)) await fs.rm(legacyBackup, { force: true });
  else await fs.rename(legacyBackup, target);
}

/**
 * root（ノートのフォルダの「タスク/」）の前の置き場を新しい置き場へ引き継ぐ。新しい置き場がなければフォルダごと名前を変え、
 * あれば中のものを 1 つずつ動かす（同じ名前のフォルダは中へ入って続け、同じ名前のファイルは残す）。空になった前のフォルダは消す
 */
export async function carryOverLegacyCandidates(deps: CarryOverDeps, project: Project, root: string): Promise<void> {
  const legacyDir = path.join(root, LEGACY_FOLDER);
  const candidateDir = path.join(root, CANDIDATE_FOLDER);
  const legacy = await lstat(legacyDir);
  if (legacy?.isDirectory()) {
    const current = await lstat(candidateDir);
    if (!current) await deps.move(project, `${TASK_ROOT}/${LEGACY_FOLDER}`, `${TASK_ROOT}/${CANDIDATE_FOLDER}`);
    else if (current.isDirectory()) await merge(deps, project, legacyDir, candidateDir, "");
  }
  // フォルダごと名前を変えたあとに止まっても、次に流したときに控えの名前を変える
  if ((await lstat(candidateDir))?.isDirectory()) await carryBackup(path.join(candidateDir, LEGACY_BACKUP_FILE), candidateDir);
}

/** 前の置き場の rel（置き場からの相対。"" は置き場そのもの）の中のものを、新しい置き場の同じ場所へ動かす */
async function merge(deps: CarryOverDeps, project: Project, legacyDir: string, candidateDir: string, rel: string): Promise<void> {
  const from = path.join(legacyDir, rel);
  for (const entry of await fs.readdir(from, { withFileTypes: true })) {
    const child = joinPath(rel, entry.name);
    if (rel === "" && entry.name === LEGACY_BACKUP_FILE) {
      await carryBackup(path.join(from, entry.name), candidateDir);
      continue;
    }
    const there = await lstat(path.join(candidateDir, child));
    if (!there) {
      // 「.」で始まるものはノートではない（ノートの一覧と見張りに出ない）ので、ノートの操作を通さずに動かす
      if (entry.name.startsWith(".")) await fs.rename(path.join(from, entry.name), path.join(candidateDir, child));
      else await deps.move(project, `${TASK_ROOT}/${LEGACY_FOLDER}/${child}`, `${TASK_ROOT}/${CANDIDATE_FOLDER}/${child}`);
    } else if (there.isDirectory() && entry.isDirectory() && !entry.isSymbolicLink()) await merge(deps, project, legacyDir, candidateDir, child);
  }
  // 残したものがあれば消えない（rmdir は空のフォルダだけを消す）
  await fs.rmdir(from).catch(() => undefined);
}
