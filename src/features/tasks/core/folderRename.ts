// タスクのフォルダの名前を変える（名前を変える操作と、取り込むときに名前の頭の印を外すので同じ）。
// ノートの操作の道を通すので、ノートのチャットが付いていき、知らせ notes も出る
import fsSync from "node:fs";
import path from "node:path";
import { splitExtension } from "@shared/foundation/path";
import type { Project } from "@shared/projects/types";
import { SPEC_DIR, taskFolderPath } from "@shared/tasks/names";
import { Conflict } from "@/foundation/core/errors";
import type { TaskNotes } from "./service";

/** 仕様書のフォルダのすぐ下のファイル（「.」で始まるものは除く。フォルダがなければ・読めなければ空） */
function specNames(taskDir: string): string[] {
  try {
    return fsSync
      .readdirSync(path.join(taskDir, SPEC_DIR), { withFileTypes: true })
      .filter((e) => e.isFile() && !e.name.startsWith("."))
      .map((e) => e.name);
  } catch {
    return [];
  }
}

/** 同じ名前か（macOS のふつうのディスクと同じく、大文字・小文字と濁点の書き方の違いを同じとみなす） */
const keyOf = (name: string): string => name.normalize("NFC").toLowerCase();
const isNamed = (file: string, name: string): boolean => splitExtension(file)[0].normalize("NFC") === name.normalize("NFC");

const inodeOf = (target: string): number | null => fsSync.lstatSync(target, { throwIfNoEntry: false })?.ino ?? null;

/** タスクのフォルダ dir の仕様書のフォルダに、名前（拡張子を除く）が name のファイルがあるか */
export const hasSpecNamed = (dir: string, name: string): boolean => specNames(dir).some((file) => isNamed(file, name));

/**
 * フォルダ（タスクの置き場の中の名前 from。dir はその場所）を to にする。先に仕様書のフォルダの中の、名前（拡張子を除く）が fromName のファイルを toName に変える
 * （拡張子は問わない。直下の資料は変えない）。フォルダを先に変えると、中のファイルを変えられなかったときに元の名前が分からなくなるため。
 * 途中で止まって半分だけ変わらないように、行き先が空いているかを、動かす前に全部確かめる（空いていなければ 409）
 */
export async function moveTaskFolder(notes: TaskNotes, project: Project, m: { dir: string; from: string; to: string; fromName: string; toName: string }): Promise<void> {
  const files = m.fromName === m.toName ? [] : specNames(m.dir);
  const renames = files.filter((file) => isNamed(file, m.fromName)).map((file) => ({ file, to: m.toName + splitExtension(file)[1] }));
  for (const { file, to } of renames) if (files.some((other) => other !== file && keyOf(other) === keyOf(to))) throw new Conflict(`仕様書のフォルダに「${to}」がもうあります`);
  // 大文字・小文字だけを変えるときは、同じフォルダに当たる
  const taken = m.to === m.from ? null : inodeOf(path.join(path.dirname(m.dir), m.to));
  if (taken !== null && taken !== inodeOf(m.dir)) throw new Conflict(`「${m.to}」のフォルダがもうあります`);
  for (const { file, to } of renames) await notes.move(project, taskFolderPath(m.from, `${SPEC_DIR}/${file}`), taskFolderPath(m.from, `${SPEC_DIR}/${to}`));
  if (m.to !== m.from) await notes.move(project, taskFolderPath(m.from), taskFolderPath(m.to));
}
