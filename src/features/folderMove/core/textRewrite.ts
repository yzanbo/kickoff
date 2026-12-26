// 文の中に書かれた前のパスを、いまのパスにする。全部の単位を動かし終えてから、動かせた分だけで行う（先に書き換えると、ほかの単位が元に戻ったときにパスが切れるため）。
// あとから動かせた単位があれば、その単位の文は全部、ほかの単位の文はその単位を指すパスだけを直す（済んだあとに書いた文を、前の決まりで読み替えない）。失敗してもフォルダは戻さず、次の起動で続ける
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
import { isSettledAt, readMark, writeMark } from "./marks";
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

/** 読めないもの（権限がない・一覧を作ったあとに消えた）は、その 1 つだけ飛ばす（1 つのために、全部の文を直せないままにしない） */
const UNREADABLE = new Set(["EACCES", "EPERM", "ENOENT"]);
const skipUnreadable =
  <T>(log: Kernel["log"], file: string, instead: T) =>
  (e: NodeJS.ErrnoException): T => {
    if (!UNREADABLE.has(e.code ?? "")) throw e;
    if (e.code !== "ENOENT") log.warn(`読めないので、中のパスを直しませんでした（${file}）: ${errorMessage(e)}`);
    return instead;
  };

/** 置き場の中のノート（隠しファイル・リンクの先・別の置き場は見ない） */
async function listNotes(log: Kernel["log"], root: string, others: ReadonlySet<string>, head = ""): Promise<NoteFile[]> {
  const out: NoteFile[] = [];
  const dir = path.join(root, head);
  for (const entry of await fs.readdir(dir, { withFileTypes: true }).catch(skipUnreadable(log, dir, []))) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const rel = head ? `${head}/${entry.name}` : entry.name;
    const file = path.join(root, rel);
    if (entry.isDirectory()) {
      if (!others.has(file)) out.push(...(await listNotes(log, root, others, rel)));
    } else if (entry.isFile() && /\.(?:md|html)$/i.test(entry.name)) out.push({ file, rel });
  }
  return out;
}

/** 書き込みを止めてあるノート（Finder の「読み出しのみ」など）は、中のパスも直さない。入れ替えるだけなら書けてしまうので、先に見る */
const isWritable = (file: string): Promise<boolean> => fs.access(file, fs.constants.W_OK).then(() => true, () => false);

interface Change {
  file: string;
  text: string;
  /** ノートの指紋（画面の書きかけが、開いたときの中身として覚えている値） */
  hashes: [before: string, after: string];
}

type Area = OldPlaces["areas"][number];

/** placesOf は、その単位のノートを直すときの引き方（同じ単位から作ったので、置き場の並びは同じ） */
async function changedNotes(log: Kernel["log"], areas: readonly Area[], placesOf: (unit: MoveUnit) => OldPlaces, writable: (area: Area) => boolean): Promise<Change[]> {
  const roots = new Set(areas.map((a) => a.root));
  const changes: Change[] = [];
  for (const [i, { unit }] of areas.entries()) {
    const area = placesOf(unit).areas[i];
    if (!writable(area)) continue;
    const own = placesOf(unit).textPlaces(area);
    for (const { file, rel } of await listNotes(log, area.root, roots)) {
      if (keepsOldNames(rel) || !(await isWritable(file))) continue;
      const data = await fs.readFile(file).catch(skipUnreadable(log, file, null));
      if (data === null) continue;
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

/** DB の文を直す関数（placesOf は、そのプロジェクトの文の引き方）。相対のリンクは、ノートのフォルダから書いたものとして読む */
function textMovesOf(placesOf: (projectId: number | null) => OldPlaces): TextMoves {
  const text = (projectId: number | null, value: string): string => {
    const places = placesOf(projectId);
    const file = path.join(places.rootOf(projectId) ?? "/", "text.md");
    return movedNoteText(value, { kind: "markdown", from: file, to: file }, places.projectPlaces(projectId));
  };
  return { text, prompt: (projectId, value) => movedPromptFileNames(text(projectId, value)), keepsOldNames };
}

/** 文を直し終えた印（フォルダの済んだ印のあるプロジェクトだけに付ける） */
function markTexts(db: Kernel["db"], projectId: number, at: string): void {
  const mark = readMark(db, projectId);
  if (mark) writeMark(db, projectId, { ...mark, texts: at });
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
      for (const id of projectIds) markTexts(db, id, at);
    },
    "immediate",
  );
  d.point("textMarked");
}

/** 文を直す（投げたら、済んだ印を付けないまま次の起動で続ける） */
export async function rewriteTexts(d: TextRewriteDeps, units: readonly MoveUnit[]): Promise<void> {
  const { db } = d.k;
  const done = (unit: MoveUnit) => unit.projects.every((p) => isSettledAt(db, p.id, unit.key));
  const rewritten = (projectId: number) => Boolean(readMark(db, projectId)?.texts);
  const projectIds = units.filter(done).flatMap((u) => u.projects.map((p) => p.id));
  if (projectIds.every(rewritten)) return;
  const moved = units.filter((u) => done(u) && d.record.unit(u.key));
  /** 文を直していないプロジェクト（同じフォルダに、あとから足したものも） */
  const waiting = new Set(moved.flatMap((u) => u.projects.map((p) => p.id)).filter((id) => !rewritten(id)));
  if (waiting.size === 0) {
    // 1 つも動かしていないなら、直すパスもない
    const at = new Date(d.now()).toISOString();
    for (const id of projectIds) if (!rewritten(id)) markTexts(db, id, at);
    return;
  }
  const isNew = (unit: MoveUnit) => unit.projects.every((p) => waiting.has(p.id));
  const all = await readOldPlaces(units, d.record, done);
  const onlyNew = moved.every(isNew) ? all : await readOldPlaces(units, d.record, (unit) => done(unit) && isNew(unit));
  await d.backup.database();
  const changes = await changedNotes(d.k.log, all.areas, (unit) => (isNew(unit) ? all : onlyNew), (area) => done(area.unit) && d.mayTouch(area.root));
  const left = changes.length > 0 && (await rewriteNotes(d, changes));
  rewriteRows(d, textMovesOf((id) => (id !== null && waiting.has(id) ? all : onlyNew)), projectIds.filter((id) => !rewritten(id)), !left);
}
