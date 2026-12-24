// レビューで見ていたものの記録（中断した回を続けるか新しい回にするかを、次に始めるときに比べて決めるため）。
// 仕様レビューはタスクのフォルダの .md と HTML の仕様書、実装後レビューはそれと作業場所の Git の記録（HEAD と、まだコミットしていない変更）。
// AI がまとめるレビューのファイルと、タスクを変えるたびに書き直す控え（.kickoff-task.json）は除く（☑ を付けただけで新しい回にしないため）。
// 更新の時刻ではなく中身のハッシュで比べる（同じ中身を書き戻しただけのファイルを、変わったとみなさないため）
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { isHtmlSpecFile, isTaskReviewPath, REVIEW_DIRS, TASK_BACKUP_FILE } from "@shared/tasks/names";
import type { ReviewSide } from "@shared/tasks/reviews";
import { headSha } from "@/foundation/core/workplace/reads";
import { workplaceStatus, type FileChange } from "@/foundation/core/workplace/status";

const sha = (data: string | Buffer): string => createHash("sha256").update(data).digest("hex");
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** 前の名前のレビューのファイルか（前の指示が残るチャットは直下にこの名前で書く。比べると、中断のたびに新しい回になってしまう） */
const isOldReviewFile = (name: string): boolean => /^(仕様|実装後)?レビュー( [1-9]\d*)?\.md$/.test(name);
/** レビューで見る文書か（.md と、直下の HTML の仕様書） */
const isReviewedDoc = (name: string, atTop: boolean): boolean =>
  name.toLowerCase().endsWith(".md") ? !(atTop && isOldReviewFile(name)) : atTop && isHtmlSpecFile(name);
/** 見ないフォルダ（タスクのフォルダからの相対。AI がまとめるレビューのファイルの置き場） */
const SKIPPED_DIRS: readonly string[] = Object.values(REVIEW_DIRS);

/** フォルダの中のレビューで見る文書（「.」で始まる名前とその中は除く）の、相対パスと中身のハッシュ（パスの順） */
async function docHashes(dir: string): Promise<string[][]> {
  const out: string[][] = [];
  const walk = async (rel: string): Promise<void> => {
    for (const e of await fs.readdir(path.join(dir, rel), { withFileTypes: true })) {
      if (e.name.startsWith(".")) continue;
      const child = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!SKIPPED_DIRS.includes(child)) await walk(child);
      } else if (e.isFile() && isReviewedDoc(e.name, rel === "")) out.push([child, sha(await fs.readFile(path.join(dir, child)))]);
    }
  };
  await walk("");
  return out.sort(([a], [b]) => byText(a!, b!));
}

/** 比べない変更（控えと、AI がまとめるレビューのファイル。ノートのフォルダが作業場所の Git の中にあると、変更に出るため） */
const ignored = (p: string): boolean => {
  const name = path.posix.basename(p);
  return name === TASK_BACKUP_FILE || isTaskReviewPath(p) || isOldReviewFile(name);
};

/** いまの中身のハッシュ（消した・読めないものは「-」。変更のあるファイルをさらに直したことも見分けるため） */
const contentOf = (dir: string, rel: string): Promise<string> =>
  fs.readFile(path.join(dir, rel)).then(
    (data) => sha(data),
    () => "-",
  );

/** 作業場所の Git の記録（HEAD と、まだコミットしていない変更の組・種類・パス・いまの中身）。Git でなければ null */
async function gitRecord(dir: string): Promise<{ head: string | null; changes: string[][] } | null> {
  const status = await workplaceStatus(dir);
  if (status === null) return null;
  const groups: [string, FileChange[]][] = [
    ["staged", status.staged],
    ["unstaged", status.unstaged],
    ["conflicts", status.conflicts],
  ];
  const changes = await Promise.all(
    groups.flatMap(([group, list]) =>
      list.filter((c) => !ignored(c.path)).map(async (c) => [group, c.kind, c.path, c.old_path ?? "", await contentOf(dir, c.path)]),
    ),
  );
  return { head: await headSha(dir), changes: changes.sort((a, b) => byText(a.join("\0"), b.join("\0"))) };
}

/**
 * 見ていたものの記録（1 つの文字列）。比べられないとき（タスクのフォルダや作業場所がない・Git でない・Git が失敗した）は null で、
 * 次に始めるときは見ていたものが変わったとみなす（変わっていないと言い切れないため）
 */
export async function reviewSnapshot(input: { side: ReviewSide; taskDir: string; workDir: string | null }): Promise<string | null> {
  try {
    const md = await docHashes(input.taskDir);
    if (input.side === "spec") return sha(JSON.stringify({ md }));
    if (input.workDir === null) return null;
    const git = await gitRecord(input.workDir);
    return git === null ? null : sha(JSON.stringify({ md, git }));
  } catch {
    return null;
  }
}
