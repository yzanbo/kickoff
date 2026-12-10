// タスクのフォルダの名前を変える（名前を変える操作と、取り込むときに名前の頭の印を外すので同じ）。
// ノートの操作の道を通すので、ノートのチャットが付いていき、知らせ notes も出る
import fs from "node:fs/promises";
import type { Project } from "@shared/projects/types";
import { taskFolderPath } from "@shared/tasks/names";
import type { TaskNotes } from "./service";

/**
 * フォルダ（タスクの置き場の中の名前 from。dir はその場所）を to にする。先に中の、名前（拡張子を除く）が fromName のファイルを toName に変える
 * （拡張子は問わない。「.」で始まるものとほかのファイルは変えない）。フォルダを先に変えると、中のファイルを変えられなかったときに元の名前が分からなくなるため
 */
export async function moveTaskFolder(notes: TaskNotes, project: Project, m: { dir: string; from: string; to: string; fromName: string; toName: string }): Promise<void> {
  const entries = await fs.readdir(m.dir, { withFileTypes: true });
  for (const e of entries) {
    if (!e.isFile() || e.name.startsWith(".")) continue;
    const dot = e.name.lastIndexOf(".");
    const [stem, ext] = dot > 0 ? [e.name.slice(0, dot), e.name.slice(dot)] : [e.name, ""];
    if (stem === m.fromName && m.fromName !== m.toName) await notes.move(project, taskFolderPath(m.from, e.name), taskFolderPath(m.from, `${m.toName}${ext}`));
  }
  if (m.to !== m.from) await notes.move(project, taskFolderPath(m.from), taskFolderPath(m.to));
}
