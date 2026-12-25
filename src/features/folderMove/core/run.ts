// 前の名前のフォルダの引っ越し（runFolderMove）。DB を開いたあと、機能を組み立てる前に 1 回流す
// （チャットの機能は組み立てのときに送信待ちを読み込み、あとから書き戻すので、それより前に DB を直し終える）。
// 失敗は単位ごとの結果にして、起動は止めない
import fs from "node:fs/promises";
import type { DatabaseSync } from "node:sqlite";
import { errorMessage } from "@shared/foundation/errors";
import type { MovedArea } from "@shared/foundation/pathMoves";
import { MOVED_ROOTS } from "@shared/folderMove/pathMap";
import type { FolderMoveUnit } from "@shared/folderMove/types";
import { OLD_RECORDING_NOTE_FOLDER } from "@shared/meetingRecording/relocate";
import { RECORDING_NOTE_FOLDER } from "@shared/meetingRecording/transcript";
import type { Project } from "@shared/projects/types";
import { TASK_ROOT } from "@shared/tasks/names";
import { OLD_TASK_ROOT } from "@shared/tasks/oldNames";
import { tx } from "@/foundation/core/db/tx";
import type { Kernel } from "@/foundation/core/kernel";
import { isInside, realPathLoose } from "@/foundation/core/system/paths";
import { moveChatPaths } from "@/features/chat/core/index";
import { moveDatabasePaths } from "@/features/database/core/index";
import { hasOldRecordings, moveRecordingPaths } from "@/features/meetingRecording/core/index";
import { dismissMissingFolder } from "@/features/notes/core/index";
import { moveProjectPaths } from "@/features/projects/core/index";
import { moveNoteImagePaths } from "@/features/remoteImages/core/index";
import { hasTasks, moveTaskPaths } from "@/features/tasks/core/index";
import { moveTrashPaths } from "@/features/trash/core/index";
import { createBackup, type MoveBackup } from "./backup";
import { buildUnit, fixedTops } from "./build";
import { isAbsent, readMark, setAbsent, writeMark } from "./marks";
import { pathMovesOf } from "./moves";
import { openRecord, type RecordFile, type UnitRecord } from "./record";
import { runSteps, undoSteps } from "./steps";
import { rewriteTexts } from "./textRewrite";
import { collectUnits, projectInside, type MoveUnit } from "./units";

/** 続けて途中で止まったら飛ばす回数（控えに戻した直後は、起動が 3 回止まると戻すのをやめてしまうので、それより前に飛ばす） */
const MAX_STARTS = 2;

export interface FolderMoveOptions {
  /** ノートの親フォルダの既定 */
  defaultDir: string;
  /** all = 製品版 / devOnly = 開発版（既定の親フォルダと保存先の中だけを動かす。製品版のノートを指すプロジェクトは触らない） */
  scope: "all" | "devOnly";
  /** テストが途中で落とすための関数（手順・区切りのたびに呼ぶ。crashed が true の間は、失敗の後始末をせずにそのまま投げる = 強制終了と同じ） */
  hooks?: { point(name: string): void; readonly crashed: boolean };
}

export interface FolderMoveRun {
  units: FolderMoveUnit[];
  /** 引っ越しの記録（読めなければ null） */
  record: RecordFile | null;
  /** 単位を集める前に失敗した理由（どのプロジェクトも、済んだ印がなければ「まだ」とみなす。失敗していなければ null） */
  failed: string | null;
}

interface Ctx {
  k: Pick<Kernel, "db" | "log">;
  opts: FolderMoveOptions;
  record: RecordFile;
  /** 単位をもう一度集める（元に戻すと、ゴミ箱の中身の名前と元の場所も変わるため） */
  again(key: string): Promise<MoveUnit | undefined>;
  backup: MoveBackup;
  now(): number;
  /** すべてのプロジェクト（ゴミ箱のものも） */
  projects: Project[];
  /** 動かしてよい・書いてよい場所か（開発版が、製品版と同じノートのフォルダに触らないように） */
  mayTouch(target: string): boolean;
}

/** 動かさずに残す理由（失敗ではないので、記録もファイルも変えない） */
class NotYet extends Error {
  constructor(message: string, readonly missing: string[] = []) {
    super(message);
  }
}

/** 開発版なので動かさない（製品版と同じノートのフォルダに、前の名前のものがある） */
class Outside extends Error {
  constructor() {
    super("開発版なので、製品版と同じノートのフォルダは動かしません");
  }
}

type MoveKernel = Pick<Kernel, "db" | "log" | "paths" | "settings" | "clock">;

/** 引っ越す（投げない。失敗は結果に入れて、起動は続ける） */
export async function runFolderMove(k: MoveKernel, opts: FolderMoveOptions): Promise<FolderMoveRun> {
  try {
    return await moveAll(k, opts);
  } catch (e) {
    if (opts.hooks?.crashed) throw e;
    k.log.warn(`フォルダの引っ越しを始められませんでした: ${errorMessage(e)}`);
    return { units: [], record: null, failed: errorMessage(e) };
  }
}

async function moveAll(k: MoveKernel, opts: FolderMoveOptions): Promise<FolderMoveRun> {
  const { dataDir } = k.paths;
  const now = () => k.clock.now();
  const record = await openRecord(dataDir, now);
  const collect = () => collectUnits({ db: k.db, settings: k.settings.get(), defaultDir: opts.defaultDir, dataDir });
  const { units, undecided } = await collect();
  const projects = [...units.flatMap((u) => u.projects), ...undecided];
  const again = async (key: string) => (await collect()).units.find((u) => u.key === key);
  const allowed = [opts.defaultDir, dataDir].map(realPathLoose);
  const mayTouch = (target: string) => opts.scope === "all" || allowed.some((root) => isInside(root, target));
  const ctx: Ctx = { k, opts, record, again, backup: createBackup(k.db, dataDir, now), now, projects, mayTouch };
  const results: FolderMoveUnit[] = [];
  for (const unit of units) results.push(await moveUnit(ctx, unit));
  try {
    await rewriteTexts({ k, record, backup: ctx.backup, now, mayTouch, point: (name) => opts.hooks?.point(name) }, (await collect()).units);
  } catch (e) {
    if (opts.hooks?.crashed) throw e;
    k.log.warn(`文の中のパスを直し終えられませんでした（次の起動で続けます）: ${errorMessage(e)}`);
  }
  return { units: results, record, failed: null };
}

async function moveUnit(ctx: Ctx, unit: MoveUnit): Promise<FolderMoveUnit> {
  const result = (more: Partial<FolderMoveUnit>): FolderMoveUnit => ({
    project_ids: unit.projects.map((p) => p.id),
    name: unit.projects.map((p) => p.name).join("・"),
    state: "done",
    reason: null,
    missing: [],
    conflicts: [],
    moved: false,
    ...more,
  });
  if (unit.projects.every((p) => readMark(ctx.k.db, p.id))) return result({});
  try {
    const { moved, conflicts } = await moveFiles(ctx, unit);
    return result({ moved, conflicts });
  } catch (e) {
    if (ctx.opts.hooks?.crashed) throw e;
    if (e instanceof Outside) return result({ state: "outside", reason: e.message });
    ctx.k.log.warn(`フォルダの引っ越しが済みませんでした（${unit.key}）: ${errorMessage(e)}`);
    return result({ state: "pending", reason: errorMessage(e), missing: e instanceof NotYet ? e.missing : [] });
  }
}

/** 記録の進みから続きを決めて、ファイルを動かし、DB を直す。投げたら、この単位は「まだ」（動かしたものは元に戻してある） */
async function moveFiles(ctx: Ctx, started: MoveUnit): Promise<{ moved: boolean; conflicts: string[] }> {
  let unit = started;
  const inside = projectInside(unit, ctx.projects);
  if (inside) throw new NotYet(`プロジェクト「${inside.name}」のフォルダが、動かすフォルダの中にあります`);
  const { found, missing } = await topsOf(ctx, unit);
  if (found && !ctx.mayTouch(unit.key)) throw new Outside();
  let rec = ctx.record.unit(unit.key);
  if (rec && rec.phase !== "undone" && rec.starts >= MAX_STARTS) {
    await save(ctx, unit, { ...rec, starts: 0 });
    throw new NotYet("続けて途中で止まったので、今回は飛ばしました");
  }
  if (rec?.phase === "undoing") {
    rec = await undo(ctx, unit, { ...rec, starts: rec.starts + 1 });
    unit = (await ctx.again(unit.key)) ?? unit;
  }
  // 動かし終えたのに古いフォルダがある（控えに戻したあとに、前のフォルダを戻したなど）なら、手順を作り直して続ける
  if (!rec || rec.phase === "undone" || (rec.phase === "moved" && found)) {
    const before = rec?.areas ?? [];
    const built = await buildUnit(unit, before, ctx.backup);
    // 前の名前のフォルダがなくても、中に前の名前のファイルが残っていれば手順ができる。1 つもなければ、DB のパスだけを直して済みにできる
    if (!built.steps.every((step) => (step.op === "rename" ? [step.from, step.to] : [step.path]).every(ctx.mayTouch))) throw new Outside();
    if (built.steps.length > 0) await ctx.backup.database();
    rec = { ...built, before, phase: "moving", starts: 1, backup: built.steps.length > 0 ? ctx.backup.dir : null, updated_at: "" };
  } else rec = { ...rec, starts: rec.starts + 1 };
  await save(ctx, unit, rec);
  try {
    if (rec.phase === "moving") {
      await runSteps(rec.steps, () => ctx.opts.hooks?.point("step"));
      rec = { ...rec, phase: "moved" };
      await save(ctx, unit, rec);
    }
    moveRows(ctx, unit, rec, missing);
  } catch (e) {
    if (ctx.opts.hooks?.crashed) throw e;
    await undo(ctx, unit, rec);
    throw e;
  }
  await save(ctx, unit, { ...rec, starts: 0 });
  return { moved: rec.steps.length > 0, conflicts: rec.conflicts };
}

/**
 * 古い名前のフォルダがあるか（found）。DB には記録があるのに、古い名前も新しい名前も見つからなければ投げる（外れているディスクを「何もない」と取り違えない）。
 * 利用者が「ないまま済ませる」と決めていれば、投げずに missing で返す
 */
async function topsOf(ctx: Ctx, unit: MoveUnit): Promise<{ found: boolean; missing: string[] }> {
  const tops = await Promise.all(unit.areas.map((a) => fixedTops(a.area, a.root)));
  const seen = tops.flatMap((t) => [...t.old, ...t.now]).map((n) => n.normalize("NFC"));
  const ids = { projectIds: unit.projects.map((p) => p.id), common: unit.common };
  const missing: string[] = [];
  if (!seen.includes(OLD_TASK_ROOT) && !seen.includes(TASK_ROOT) && ids.projectIds.some((id) => hasTasks(ctx.k.db, id))) missing.push(OLD_TASK_ROOT);
  if (!seen.includes(OLD_RECORDING_NOTE_FOLDER) && !seen.includes(RECORDING_NOTE_FOLDER) && hasOldRecordings(ctx.k.db, ids)) missing.push(OLD_RECORDING_NOTE_FOLDER);
  if (missing.length > 0 && !unit.projects.every((p) => isAbsent(ctx.k.db, p.id))) {
    const root = await fs.stat(unit.key).then(() => true, () => false);
    throw new NotYet(root ? `「${missing.join("」「")}」のフォルダが見つかりません` : `ノートのフォルダが見つかりません: ${unit.key}`, missing);
  }
  return { found: tops.some((t) => t.old.length > 0), missing };
}

/** DB のパスを直し、同じトランザクションで済んだ印を付ける（ファイルには触らない。取り消しで戻らないため） */
function moveRows(ctx: Ctx, unit: MoveUnit, rec: UnitRecord, missing: readonly string[]): void {
  const { db } = ctx.k;
  const moves = pathMovesOf(unit, rec.areas);
  const repos = new Map(unit.projects.map((p) => [p.id, p.repo_path]));
  tx(
    db,
    () => {
      moveChatPaths(db, moves);
      moveTaskPaths(db, moves, (id) => repos.get(id) ?? "");
      moveDatabasePaths(db, moves);
      moveRecordingPaths(db, moves);
      moveNoteImagePaths(db, moves);
      moveProjectPaths(db, moves);
      moveTrashPaths(db, rec.trash);
      ctx.opts.hooks?.point("rows");
      const folders = new Date(ctx.now()).toISOString();
      for (const p of unit.projects) {
        if (!readMark(db, p.id)) writeMark(db, p.id, { folders, texts: null });
        settleMissing(db, p.id, missing);
      }
    },
    "immediate",
  );
  ctx.opts.hooks?.point("marked");
}

/** ないまま済ませたフォルダは、消えた知らせも閉じたことにする（決めたばかりのことを、もう一度知らせない） */
function settleMissing(db: DatabaseSync, projectId: number, missing: readonly string[]): void {
  for (const area of Object.keys(MOVED_ROOTS) as MovedArea[]) {
    for (const root of MOVED_ROOTS[area]) if (missing.includes(root.from)) dismissMissingFolder(db, projectId, area, root.to);
  }
  setAbsent(db, projectId, false);
}

/** 手順を逆にたどって元に戻す。戻しきれなければ「戻し中」のまま残して投げる（次の起動でもう一度戻す） */
async function undo(ctx: Ctx, unit: MoveUnit, from: UnitRecord): Promise<UnitRecord> {
  const rec: UnitRecord = { ...from, phase: "undoing" };
  await save(ctx, unit, rec);
  const problems = await undoSteps(rec.steps, () => ctx.opts.hooks?.point("undo"));
  if (problems.length > 0) {
    await save(ctx, unit, { ...rec, starts: 0 });
    throw new Error(`元に戻せなかったものがあります: ${problems.join("・")}`);
  }
  // 前の場所 → いまの場所も、この手順を作る前に戻す（前に済ませた分は残る）
  const undone: UnitRecord = { ...rec, phase: "undone", starts: 0, areas: rec.before };
  await save(ctx, unit, undone);
  return undone;
}

async function save(ctx: Ctx, unit: MoveUnit, rec: UnitRecord): Promise<void> {
  // 動かすものがなかった単位の記録は作らない
  if (rec.steps.length === 0 && !ctx.record.unit(unit.key)) return;
  await ctx.record.save(unit.key, { ...rec, updated_at: new Date(ctx.now()).toISOString() });
  ctx.opts.hooks?.point("saved");
}
