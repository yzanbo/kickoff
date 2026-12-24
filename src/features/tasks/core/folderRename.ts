// タスクのフォルダの名前を変える（名前を変える操作と、取り込むときに名前の頭の印を外すので同じ）。
// ノートの操作の道を通すので、ノートのチャットが付いていき、知らせ notes も出る
import fsSync from "node:fs";
import path from "node:path";
import { splitExtension } from "@shared/foundation/path";
import type { Project } from "@shared/projects/types";
import { SPEC_DIR, taskFolderPath } from "@shared/tasks/names";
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

/** タスクのフォルダ dir の仕様書のフォルダに、名前（拡張子を除く）が name のファイルがあるか */
export const hasSpecNamed = (dir: string, name: string): boolean => specNames(dir).some((file) => splitExtension(file)[0] === name);

/**
 * フォルダ（タスクの置き場の中の名前 from。dir はその場所）を to にする。先に仕様書のフォルダの中の、名前（拡張子を除く）が fromName のファイルを toName に変える
 * （拡張子は問わない。直下の資料は変えない）。フォルダを先に変えると、中のファイルを変えられなかったときに元の名前が分からなくなるため
 */
export async function moveTaskFolder(notes: TaskNotes, project: Project, m: { dir: string; from: string; to: string; fromName: string; toName: string }): Promise<void> {
  for (const file of m.fromName === m.toName ? [] : specNames(m.dir)) {
    const [stem, ext] = splitExtension(file);
    if (stem === m.fromName) await notes.move(project, taskFolderPath(m.from, `${SPEC_DIR}/${file}`), taskFolderPath(m.from, `${SPEC_DIR}/${m.toName}${ext}`));
  }
  if (m.to !== m.from) await notes.move(project, taskFolderPath(m.from), taskFolderPath(m.to));
}
