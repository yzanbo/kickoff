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
import { isInside } from "@/foundation/core/system/paths";
import { rewriteChatTexts } from "@/features/chat/core/index";
import { rewriteProjectTexts } from "@/features/projects/core/index";
import { rewriteSnippetTexts } from "@/features/snippets/core/index";
import { rewriteRequestGate, rewriteTaskTexts } from "@/features/tasks/core/index";
import { requireSpace, type MoveBackup } from "./backup";
import { readMark, writeMark } from "./marks";
import { readOldPlaces, type OldPlaces } from "./places";
import type { RecordFile } from "./record";
import { keepsOldNames } from "./keepsOldNames";
import { runSteps, type MoveStep } from "./steps";
import { movedNoteText } from "./textLinks";
import { exists } from "./tops";
import { isUnitSettled, type MoveUnit } from "./units";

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

type Area = OldPlaces["areas"][number];

interface NoteFile {
  file: string;
  area: Area;
}

/** ノートを読む間に分かったこと */
interface Reading {
  log: Kernel["log"];
  /** 直せなかったノートと、読めなかったフォルダ（次の起動で、これだけを直す） */
  left: Set<string>;
}

/** 読めないものは、その 1 つだけ飛ばす（1 つのために、全部の文を直せないままにしない）。権限がないものは次の起動でも同じなので、あとに残さない */
const skipUnreadable =
  <T>({ log, left }: Reading, file: string, instead: T) =>
  (e: NodeJS.ErrnoException): T => {
    // 一覧を作ったあとに消えたもの
    if (e.code === "ENOENT") return instead;
    if (e.code !== "EACCES" && e.code !== "EPERM") left.add(file);
    log.warn(`読めないので、中のパスを直しませんでした（${file}）: ${errorMessage(e)}`);
    return instead;
  };

const isNote = (name: string): boolean => /\.(?:md|html)$/i.test(name);

/** フォルダの中のノート（隠しファイル・リンクの先・別の置き場は見ない） */
async function listNotes(r: Reading, area: Area, others: ReadonlySet<string>, dir = area.root): Promise<NoteFile[]> {
  const out: NoteFile[] = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true }).catch(skipUnreadable(r, dir, []))) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!others.has(file)) out.push(...(await listNotes(r, area, others, file)));
    } else if (entry.isFile() && isNote(entry.name)) out.push({ file, area });
  }
  return out;
}

/** 前の起動で直せなかったもの 1 つの、いまのノート（フォルダなら、その中） */
async function leftNotes(r: Reading, area: Area, others: ReadonlySet<string>, target: string): Promise<NoteFile[]> {
  const st = await fs.stat(target).catch(skipUnreadable(r, target, null));
  if (st === null) return [];
  return st.isDirectory() ? listNotes(r, area, others, target) : [{ file: target, area }];
}

/** 書き込みを止めてあるノート（Finder の「読み出しのみ」など）は、中のパスも直さない。入れ替えるだけなら書けてしまうので、先に見る */
const isWritable = (file: string): Promise<boolean> => fs.access(file, fs.constants.W_OK).then(() => true, () => false);

interface Change {
  file: string;
  text: string;
  /** ノートの指紋（画面の書きかけが、開いたときの中身として覚えている値） */
  hashes: [before: string, after: string];
}

/** ノート 1 つを直した中身（変わらない・直さないなら null） */
async function changeOf(r: Reading, { file, area }: NoteFile, places: OldPlaces): Promise<Change | null> {
  const rel = path.relative(area.root, file).split(path.sep).join("/");
  if (keepsOldNames(rel)) return null;
  const data = await fs.readFile(file).catch(skipUnreadable(r, file, null));
  if (data === null) return null;
  const text = data.toString("utf8");
  // UTF-8 でないファイルは、書き戻すと中身が変わるので触らない
  if (!Buffer.from(text, "utf8").equals(data)) return null;
  const next = movedNoteText(text, { kind: /\.html$/i.test(file) ? "html" : "markdown", from: path.join(area.root, area.before(rel)), to: file }, places.textPlaces(area));
  if (next === text) return null;
  if (!(await isWritable(file))) {
    r.log.warn(`書き込みを止めてあるので、中のパスを直しませんでした（${file}）`);
    return null;
  }
  return { file, text: next, hashes: [noteHashOf(data), noteHashOf(Buffer.from(next, "utf8"))] };
}

/** 書き込めないと分かったファイル（次の起動でも同じなので、あとに残さない） */
const UNWRITABLE = new Set(["EACCES", "EPERM", "EROFS"]);

/** ノートを書き換える。直せなかったもの（読んだあとに中身が変わった・控えを取れないなど）は r.left に入れて、残りを続ける */
async function rewriteNotes(d: TextRewriteDeps, r: Reading, changes: readonly Change[]): Promise<void> {
  const failed = (file: string, e: unknown, keep: boolean) => {
    if (keep) r.left.add(file);
    r.log.warn(`ノートの中のパスを直せませんでした（${file}）: ${errorMessage(e)}`);
  };
  const ready: { change: Change; step: MoveStep }[] = [];
  if (changes.length > 0) await fs.mkdir(d.backup.dir, { recursive: true });
  for (const change of changes) {
    try {
      await requireSpace(d.backup.dir, Buffer.byteLength(change.text) * 2);
      ready.push({ change, step: await d.backup.rewrite(change.file, change.file, change.text) });
    } catch (e) {
      failed(change.file, e, true);
    }
  }
  // 書いている途中で落ちても、書き終えた分の組が残るように、先に記録する
  if (ready.length > 0) await d.record.addNoteHashes(ready.map(({ change }) => change.hashes));
  for (const { change, step } of ready) {
    d.point("text");
    try {
      if (step.op === "rewrite" && noteHashOf(await fs.readFile(step.before)) !== change.hashes[0]) throw new Error("読んだあとに、中身が変わりました");
      await runSteps([step]);
    } catch (e) {
      failed(change.file, e, !UNWRITABLE.has((e as NodeJS.ErrnoException).code ?? ""));
    }
  }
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
function markTexts(d: TextRewriteDeps, units: readonly MoveUnit[]): void {
  const { db } = d.k;
  const now = new Date(d.now()).toISOString();
  for (const { key, projects } of units) {
    for (const { id } of projects) {
      const mark = readMark(db, id);
      if (mark && !mark.texts[key]) writeMark(db, id, { ...mark, texts: { ...mark.texts, [key]: now } });
    }
  }
}

function rewriteRows(d: TextRewriteDeps, moves: TextMoves, units: readonly MoveUnit[]): void {
  const { db, settings } = d.k;
  tx(
    db,
    () => {
      rewriteChatTexts(db, moves, rewriteRequestGate);
      rewriteTaskTexts(db, moves);
      rewriteProjectTexts(db, moves);
      rewriteSnippetTexts(db, moves);
      const { pre_compact_prompt: pre, post_compact_prompt: post } = settings.get();
      const next = { pre: pre && moves.text(null, pre), post: post && moves.text(null, post) };
      if (next.pre !== pre || next.post !== post) settings.update({ pre_compact_prompt: next.pre, post_compact_prompt: next.post });
      d.point("textRows");
      markTexts(d, units);
    },
    "immediate",
  );
  d.point("textMarked");
}

/** 文を直す（投げたら、済んだ印を付けないまま次の起動で続ける。直せないノートがあるだけなら、それを覚えて済みにする） */
export async function rewriteTexts(d: TextRewriteDeps, units: readonly MoveUnit[]): Promise<void> {
  const { db } = d.k;
  const settled = new Set(units.filter((u) => isUnitSettled(db, u)));
  const done = (unit: MoveUnit) => settled.has(unit);
  const rewritten = (unit: MoveUnit, projectId: number) => Boolean(readMark(db, projectId)?.texts[unit.key]);
  // 1 つも動かしていないなら、直すパスもない
  markTexts(d, units.filter((u) => done(u) && !d.record.unit(u.key)));
  /** 動かした単位のうち、いま見えるもの（見えない間は印を付けず、つないだあとの起動で直す） */
  const moved: MoveUnit[] = [];
  for (const unit of units) if (done(unit) && d.record.unit(unit.key) && (await exists(unit.key))) moved.push(unit);
  /** 文を直していないプロジェクト（同じフォルダに、あとから足したものも） */
  const waiting = new Set(moved.flatMap((u) => u.projects.map((p) => p.id).filter((id) => !rewritten(u, id))));
  const leftBefore = d.record.record.textsLeft ?? [];
  /** ノートの文をまだ直していない単位（DB を前の控えに戻したときは、DB の文だけを直す） */
  const isNewNotes = (unit: MoveUnit) => !d.record.unit(unit.key)?.notesDone;
  const isNewRows = (unit: MoveUnit) => unit.projects.every((p) => waiting.has(p.id));
  const newNotes = moved.filter(isNewNotes).map((u) => u.key);
  if (waiting.size === 0 && leftBefore.length === 0) return;

  const all = await readOldPlaces(units, d.record, done);
  /** 直すのが初めての単位を指すパスだけの引き方 */
  const placesFor = async (isNew: (unit: MoveUnit) => boolean) => (moved.every(isNew) ? all : await readOldPlaces(units, d.record, (unit) => done(unit) && isNew(unit)));
  const onlyNewNotes = await placesFor(isNewNotes);
  const onlyNewRows = await placesFor(isNewRows);
  const roots = new Set(all.areas.map((a) => a.root));
  const areas = all.areas.filter((a) => moved.includes(a.unit) && d.mayTouch(a.root)).sort((a, b) => b.root.length - a.root.length);
  const areaOf = (target: string) => areas.find((a) => isInside(a.root, target));
  // いまは見えない・使っていない置き場のものは、見えるようになるまで持ち続ける
  const r: Reading = { log: d.k.log, left: new Set(leftBefore.filter((target) => !areaOf(target))) };
  /** 直すノートと、その引き方（onlyNewNotes も、同じ単位から作ったので、置き場の並びが同じ） */
  const targets = new Map<string, { note: NoteFile; places: OldPlaces }>();
  if (newNotes.length > 0) {
    for (const area of areas) {
      const places = isNewNotes(area.unit) ? all : onlyNewNotes;
      const own = places.areas[all.areas.indexOf(area)];
      for (const note of await listNotes(r, own, roots)) targets.set(note.file, { note, places });
    }
  }
  for (const target of leftBefore) {
    const area = areaOf(target);
    if (area) for (const note of await leftNotes(r, area, roots, target)) targets.set(note.file, { note, places: all });
  }
  const changes: Change[] = [];
  for (const { note, places } of targets.values()) {
    const change = await changeOf(r, note, places);
    if (change) changes.push(change);
  }
  if (waiting.size > 0) await d.backup.database();
  await rewriteNotes(d, r, changes);
  // DB の印より先に覚える（印だけが付いて落ちると、残りを二度と直せない）
  await d.record.finishNotes(newNotes, [...r.left]);
  if (waiting.size > 0) rewriteRows(d, textMovesOf((id) => (id !== null && waiting.has(id) ? all : onlyNewRows)), moved);
}
