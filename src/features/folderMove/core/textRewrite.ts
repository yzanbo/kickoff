// 文の中に書かれた前のパスを、いまのパスにする。全部の単位を動かし終えてから、動かせた分だけで行う（先に書き換えると、ほかの単位が元に戻ったときにパスが切れるため）。
// あとから動かせた単位があれば、全体にもう一度流す（直した文に当てても変わらない）。失敗してもフォルダは戻さず、次の起動で続ける
import fs from "node:fs/promises";
import path from "node:path";
import { errorMessage } from "@shared/foundation/errors";
import type { TextMoves } from "@shared/foundation/pathMoves";
import { movedPromptFileNames } from "@shared/folderMove/promptNames";
import { tx } from "@/foundation/core/db/tx";
import { hashOf as noteHashOf } from "@/foundation/core/files/folderFiles";
import type { Kernel } from "@/foundation/core/kernel";
import { rewriteChatTexts } from "@/features/chat/core/index";
import { rewriteProjectTexts } from "@/features/projects/core/index";
import { rewriteSnippetTexts } from "@/features/snippets/core/index";
import { rewriteTaskTexts } from "@/features/tasks/core/index";
import { requireSpace, type MoveBackup } from "./backup";
import { readMark, writeMark } from "./marks";
import { readOldPlaces, type OldPlaces } from "./places";
import type { RecordFile } from "./record";
import { keepsOldNames } from "./keepsOldNames";
import { runSteps } from "./steps";
import { movedNoteText } from "./textLinks";
import type { MoveUnit } from "./units";

interface TextRewriteDeps {
  k: Pick<Kernel, "db" | "log" | "settings">;
  record: RecordFile;
  backup: MoveBackup;
  now(): number;
  /** 書いてよい場所か（開発版は、製品版と同じノートの文を直さない） */
  mayTouch(target: string): boolean;
  /** 区切りのたびに呼ぶ（テストが途中で落とすのに使う） */
  point(name: string): void;
}

interface NoteFile {
  file: string;
  /** 置き場のフォルダからの相対 */
  rel: string;
}

/** 置き場の中のノート（隠しファイル・リンクの先・別の置き場は見ない） */
async function listNotes(root: string, others: ReadonlySet<string>, head = ""): Promise<NoteFile[]> {
  const out: NoteFile[] = [];
  for (const entry of await fs.readdir(path.join(root, head), { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const rel = head ? `${head}/${entry.name}` : entry.name;
    const file = path.join(root, rel);
    if (entry.isDirectory()) {
      if (!others.has(file)) out.push(...(await listNotes(root, others, rel)));
    } else if (entry.isFile() && /\.(?:md|html)$/i.test(entry.name)) out.push({ file, rel });
  }
  return out;
}

interface Change {
  file: string;
  text: string;
  /** ノートの指紋（画面の書きかけが、開いたときの中身として覚えている値） */
  hashes: [before: string, after: string];
}

async function changedNotes(places: OldPlaces, writable: (area: OldPlaces["areas"][number]) => boolean): Promise<Change[]> {
  const roots = new Set(places.areas.map((a) => a.root));
  const changes: Change[] = [];
  for (const area of places.areas.filter(writable)) {
    const notes = await listNotes(area.root, roots).catch((e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT") return [];
      throw e;
    });
    const own = places.textPlaces(area);
    for (const { file, rel } of notes) {
      if (keepsOldNames(rel)) continue;
      const data = await fs.readFile(file);
      const text = data.toString("utf8");
      // UTF-8 でないファイルは、書き戻すと中身が変わるので触らない
      if (!Buffer.from(text, "utf8").equals(data)) continue;
      const next = movedNoteText(text, { kind: /\.html$/i.test(file) ? "html" : "markdown", from: path.join(area.root, area.before(rel)), to: file }, own);
      if (next !== text) changes.push({ file, text: next, hashes: [noteHashOf(data), noteHashOf(Buffer.from(next, "utf8"))] });
    }
  }
  return changes;
}

/** 書き込めないと分かったファイル（次の起動でも同じなので、あとに残さない） */
const UNWRITABLE = new Set(["EACCES", "EPERM", "EROFS"]);

/** ノートを書き換える。読んだあとに中身が変わったものは飛ばして、残りがある（true）と返す */
async function rewriteNotes(d: TextRewriteDeps, changes: readonly Change[]): Promise<boolean> {
  await requireSpace(d.backup.dir, changes.reduce((sum, c) => sum + Buffer.byteLength(c.text) * 2, 0));
  const steps = [];
  for (const c of changes) steps.push(await d.backup.rewrite(c.file, c.file, c.text));
  // 書いている途中で落ちても、書き終えた分の組が残るように、先に記録する
  await d.record.addNoteHashes(changes.map((c) => c.hashes));
  let left = false;
  for (const [i, step] of steps.entries()) {
    d.point("text");
    try {
      if (step.op === "rewrite" && noteHashOf(await fs.readFile(step.before)) !== changes[i].hashes[0]) throw new Error("読んだあとに、中身が変わりました");
      await runSteps([step]);
    } catch (e) {
      if (!UNWRITABLE.has((e as NodeJS.ErrnoException).code ?? "")) left = true;
      d.k.log.warn(`ノートの中のパスを直せませんでした（${changes[i].file}）: ${errorMessage(e)}`);
    }
  }
  return left;
}

/** DB の文を直す関数。相対のリンクは、ノートのフォルダから書いたものとして読む */
function textMovesOf(places: OldPlaces): TextMoves {
  const text = (projectId: number | null, value: string): string => {
    const file = path.join(places.rootOf(projectId) ?? "/", "text.md");
    return movedNoteText(value, { kind: "markdown", from: file, to: file }, places.projectPlaces(projectId));
  };
  return { text, prompt: (projectId, value) => movedPromptFileNames(text(projectId, value)), keepsOldNames };
}

function rewriteRows(d: TextRewriteDeps, moves: TextMoves, projectIds: readonly number[], finished: boolean): void {
  const { db, settings } = d.k;
  tx(
    db,
    () => {
      rewriteChatTexts(db, moves);
      rewriteTaskTexts(db, moves);
      rewriteProjectTexts(db, moves);
      rewriteSnippetTexts(db, moves);
      const { pre_compact_prompt: pre, post_compact_prompt: post } = settings.get();
      const next = { pre: pre && moves.text(null, pre), post: post && moves.text(null, post) };
      if (next.pre !== pre || next.post !== post) settings.update({ pre_compact_prompt: next.pre, post_compact_prompt: next.post });
      d.point("textRows");
      if (!finished) return;
      const at = new Date(d.now()).toISOString();
      for (const id of projectIds) writeMark(db, id, { folders: readMark(db, id)?.folders ?? at, texts: at });
    },
    "immediate",
  );
  d.point("textMarked");
}

/** 文を直す（投げたら、済んだ印を付けないまま次の起動で続ける） */
export async function rewriteTexts(d: TextRewriteDeps, units: readonly MoveUnit[]): Promise<void> {
  const { db } = d.k;
  const done = (unit: MoveUnit) => unit.projects.every((p) => readMark(db, p.id));
  const projectIds = units.filter(done).flatMap((u) => u.projects.map((p) => p.id));
  if (projectIds.every((id) => readMark(db, id)?.texts)) return;
  const moved = units.some((u) => done(u) && d.record.unit(u.key));
  if (!moved) {
    // 1 つも動かしていないなら、直すパスもない
    const at = new Date(d.now()).toISOString();
    for (const id of projectIds) writeMark(db, id, { folders: readMark(db, id)?.folders ?? at, texts: at });
    return;
  }
  const places = await readOldPlaces(units, d.record, done);
  await d.backup.database();
  const changes = await changedNotes(places, (area) => done(area.unit) && d.mayTouch(area.root));
  const left = changes.length > 0 && (await rewriteNotes(d, changes));
  rewriteRows(d, textMovesOf(places), projectIds, !left);
}
