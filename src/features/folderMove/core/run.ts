// 前の名前のフォルダの引っ越し（runFolderMove）。DB を開いたあと、機能を組み立てる前に 1 回流す
// （チャットの機能は組み立てのときに送信待ちを読み込み、あとから書き戻すので、それより前に DB を直し終える）。
// 失敗は単位ごとの結果にして、起動は止めない
import { errorMessage } from "@shared/foundation/errors";
import type { FolderMoveUnit } from "@shared/folderMove/types";
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import { OLD_TASK_ROOT } from "@shared/tasks/oldNames";
import { tx } from "@/foundation/core/db/tx";
import type { Kernel } from "@/foundation/core/kernel";
import { isInside, realPathLoose } from "@/foundation/core/system/paths";
import { moveChatPaths } from "@/features/chat/core/index";
import { moveDatabasePaths } from "@/features/database/core/index";
import { moveRecordingPaths } from "@/features/meetingRecording/core/index";
import { moveProjectPaths } from "@/features/projects/core/index";
import { moveNoteImagePaths } from "@/features/remoteImages/core/index";
import { moveTaskPaths } from "@/features/tasks/core/index";
import { moveTrashPaths } from "@/features/trash/core/index";
import { createBackup, type MoveBackup } from "./backup";
import { buildUnit, listRecordings } from "./build";
import { addFinished, isAbsent, isSettledAt, readMark, settledRoots, writeMark } from "./marks";
import { pathMovesOf, type MoveScope } from "./moves";
import { openRecord, type RecordFile, type UnitRecord } from "./record";
import { settleChanged, settleMissing } from "./settle";
import { placeOf, runSteps, undoSteps } from "./steps";
import { rewriteTexts } from "./textRewrite";
import { exists, readTops } from "./tops";
import { collectUnits, decideOldDirs, isUnitSettled, projectInside, rootsOf, type MoveUnit, type UnitsInput } from "./units";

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

/** 単位ごとの結果（key = ノートのフォルダの実体のパス。画面には渡さない） */
export interface RunUnit extends FolderMoveUnit {
  key: string;
}

export interface FolderMoveRun {
  units: RunUnit[];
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
  const input = (): UnitsInput => ({ db: k.db, settings: k.settings.get(), defaultDir: opts.defaultDir, dataDir });
  const collect = () => collectUnits(input());
  await decideOldDirs(input());
  const { units, undecided } = await collect();
  const projects = [...units.flatMap((u) => u.projects), ...undecided];
  const again = async (key: string) => (await collect()).units.find((u) => u.key === key);
  const allowed = [opts.defaultDir, dataDir].map(realPathLoose);
  const mayTouch = (target: string) => opts.scope === "all" || allowed.some((root) => isInside(root, target));
  const ctx: Ctx = { k, opts, record, again, backup: createBackup(k.db, dataDir, now), now, projects, mayTouch };
  const results: RunUnit[] = [];
  for (const unit of units) results.push(await moveUnit(ctx, unit));
  try {
    await rewriteTexts({ k, record, backup: ctx.backup, now, mayTouch, point: (name) => opts.hooks?.point(name) }, (await collect()).units);
  } catch (e) {
    if (opts.hooks?.crashed) throw e;
    k.log.warn(`文の中のパスを直し終えられませんでした（次の起動で続けます）: ${errorMessage(e)}`);
  }
  return { units: results, record, failed: null };
}

const nameOf = (unit: MoveUnit): string => unit.projects.map((p) => p.name).join("・");

async function moveUnit(ctx: Ctx, unit: MoveUnit): Promise<RunUnit> {
  const result = (more: Partial<FolderMoveUnit>): RunUnit => ({
    key: unit.key,
    project_ids: unit.projects.map((p) => p.id),
    name: nameOf(unit),
    state: "done",
    reason: null,
    missing: [],
    conflicts: [],
    moved: false,
    ...more,
  });
  if (isUnitSettled(ctx.k.db, unit)) return result({});
  try {
    const closed = settledRoots(ctx.k.db);
    const open = unit.areas.filter((a) => !closed.has(a.root));
    if (await settleChanged({ db: ctx.k.db, record: ctx.record, now: ctx.now }, unit, open)) return result({});
    const { moved, conflicts } = await moveFiles(ctx, unit, closed, open);
    return result({ moved, conflicts });
  } catch (e) {
    if (ctx.opts.hooks?.crashed) throw e;
    if (e instanceof Outside) return result({ state: "outside", reason: e.message });
    ctx.k.log.warn(`フォルダの引っ越しが済みませんでした（${unit.key}）: ${errorMessage(e)}`);
    return result({ state: "pending", reason: errorMessage(e), missing: e instanceof NotYet ? e.missing : [] });
  }
}

/** 記録の進みから続きを決めて、ファイルを動かし、DB を直す。投げたら、この単位は「まだ」（動かしたものは元に戻してある） */
async function moveFiles(ctx: Ctx, started: MoveUnit, closed: ReadonlySet<string>, open: MoveUnit["areas"]): Promise<{ moved: boolean; conflicts: string[] }> {
  const { db } = ctx.k;
  let unit = started;
  // 印はこのあと書くので、始めのうちに決めておく
  const marked = new Set(unit.projects.filter((p) => readMark(db, p.id)).map((p) => p.id));
  const scope = { closed, isMarked: (id: number) => marked.has(id) };
  const inside = projectInside({ areas: open }, ctx.projects);
  if (inside) throw new NotYet(`プロジェクト「${inside.name}」のフォルダが、動かすフォルダの中にあります`);
  let rec = ctx.record.unit(unit.key);
  const { found, root, reals, missing } = await readTops(db, unit, open, rec?.phase === "moved");
  // 利用者が「ないまま済ませる」と決めていれば、見つからなくても進める
  const absent = unit.projects.every((p) => isAbsent(db, p.id, unit.key));
  if (rec && (rec.phase === "moving" || rec.phase === "undoing") && (await isLost(unit, rec))) {
    // 途中の手順は、フォルダが見えないと、済んだかどうかを決められない。記録を変えずに、つないだあとの起動で続ける
    if (!absent) throw new NotYet(lostText(unit), missing.length > 0 ? missing : [OLD_TASK_ROOT]);
    rec = { ...rec, phase: "undone", starts: 0, areas: rec.before };
  }
  if (missing.length > 0 && !absent) throw new NotYet(root ? `「${missing.join("」「")}」のフォルダが見つかりません` : lostText(unit), missing);
  const within = reals.every(ctx.mayTouch);
  if (found && !(ctx.mayTouch(unit.key) && within)) throw new Outside();
  if (rec && rec.phase !== "undone" && rec.starts >= MAX_STARTS) {
    await save(ctx, unit, { ...rec, starts: 0 });
    throw new NotYet("続けて途中で止まったので、今回は飛ばしました");
  }
  if (rec?.phase === "undoing") {
    rec = await undo(ctx, unit, { ...rec, starts: rec.starts + 1 });
    unit = (await ctx.again(unit.key)) ?? unit;
  }
  // 前に最後まで済ませた手順か（DB を前の控えに戻した・同じフォルダを使うプロジェクトを足した。行だけを直す）。印を付けた直後に止まると、記録の回数は戻っていない
  const settled = rec?.phase === "moved" && !found && (rec.starts === 0 || closed.has(unit.key));
  // 動かし終えたのに古いフォルダがある（控えに戻したあとに、前のフォルダを戻したなど）なら、手順を作り直して続ける
  if (!rec || rec.phase === "undone" || (rec.phase === "moved" && found)) {
    const before = rec?.areas ?? [];
    const built = await buildUnit(unit, { ...scope, before, backup: ctx.backup });
    // 前の名前のフォルダがなくても、中に前の名前のファイルが残っていれば手順ができる。1 つもなければ、DB のパスだけを直して済みにできる
    const inScope = within && built.steps.every((step) => (step.op === "rename" ? [step.from, step.to] : [step.path]).every(ctx.mayTouch));
    if (built.steps.length > 0 && !inScope) throw new Outside();
    if (built.steps.length > 0) await ctx.backup.database();
    rec = { ...built, before, phase: "moving", starts: 1, backup: built.steps.length > 0 ? ctx.backup.dir : null, updated_at: "" };
  } else if (settled) {
    // 動かしたあとに増えた録音もあるので、いまあるものを見る
    rec = { ...rec, starts: 0, areas: await Promise.all(rec.areas.map(async (a) => ({ ...a, recordings: await listRecordings(a.root) }))) };
  } else {
    rec = { ...rec, starts: rec.starts + 1 };
  }
  // 行だけを直すときは、記録を変えない（途中で止まっても、次の起動で同じように見分ける）
  if (!settled) await save(ctx, unit, rec);
  const fresh = !settled && rec.steps.length > 0;
  try {
    if (rec.phase === "moving") {
      await runSteps(rec.steps, () => ctx.opts.hooks?.point("step"));
      rec = { ...rec, phase: "moved" };
      await save(ctx, unit, rec);
    }
    // ファイルを動かしていなければ、もう済んでいるプロジェクトの行には触らない（引っ越しのあとに書いたパスに、前の対応を当てない）。
    // ノートのフォルダがないだけで、記録もないなら、まだ何も分からないので印を付けない（つないだあとの起動で決める）
    const projects = fresh ? unit.projects : unit.projects.filter((p) => !isSettledAt(db, p.id, rootsOf(unit, p.id)));
    moveRows(ctx, unit, rec, { ...scope, projects, fresh, settle: root || absent, missing });
  } catch (e) {
    if (ctx.opts.hooks?.crashed) throw e;
    // 前に済ませたフォルダは戻さない（ほかのプロジェクトの行は、もう新しい場所を指している）
    if (!settled) await undo(ctx, unit, rec);
    throw e;
  }
  if (!settled) await trySave(ctx, unit, { ...rec, starts: 0 });
  return { moved: fresh, conflicts: fresh ? rec.conflicts : [] };
}

interface RowsPlan extends MoveScope {
  /** 行を直すプロジェクト */
  projects: readonly Project[];
  /** 済んだ印を付けるか */
  settle: boolean;
  missing: readonly string[];
}

/** DB のパスを直し、同じトランザクションで済んだ印と知らせを書く（ファイルには触らない。取り消しで戻らないため） */
function moveRows(ctx: Ctx, unit: MoveUnit, rec: UnitRecord, { projects, settle, missing, ...scope }: RowsPlan): void {
  const { db } = ctx.k;
  const moves = pathMovesOf({ ...unit, projects: [...projects], common: projects.some(isCommonProject) }, rec.areas, scope);
  const repos = new Map(projects.map((p) => [p.id, p.repo_path]));
  tx(
    db,
    () => {
      if (settle) for (const p of projects) settleMissing(db, p, rec.areas, missing);
      moveChatPaths(db, moves);
      moveTaskPaths(db, moves, (id) => repos.get(id) ?? "");
      moveDatabasePaths(db, moves);
      moveRecordingPaths(db, moves);
      moveNoteImagePaths(db, moves);
      moveProjectPaths(db, moves);
      moveTrashPaths(db, rec.trash);
      ctx.opts.hooks?.point("rows");
      const now = new Date(ctx.now()).toISOString();
      for (const p of settle ? projects : []) {
        const { dirs, texts, folders } = readMark(db, p.id) ?? { dirs: [], texts: {}, folders: now };
        const roots = rootsOf(unit, p.id);
        // 前にほかのフォルダで済ませたプロジェクトの文は、そのときに直してある（動かしたときは、このフォルダのノートを直すので、まだ付けない）
        const done = scope.fresh || !scope.isMarked(p.id) ? {} : { [unit.key]: now };
        writeMark(db, p.id, { folders: roots.every((root) => dirs.includes(root)) ? folders : now, dirs: [...new Set([...dirs, ...roots])], texts: { ...done, ...texts } });
      }
      if (scope.fresh && rec.steps.length > 0) addFinished(db, nameOf(unit), rec.conflicts);
    },
    "immediate",
  );
  ctx.opts.hooks?.point("marked");
}

const lostText = (unit: MoveUnit): string => `ノートのフォルダが見つかりません: ${unit.key}`;

/** ノートのフォルダの中を動かす手順なのに、そのフォルダが見えないか（外付けのディスクが外れたなど。「戻すものがない」と取り違えると、半分動いたまま手順を失う） */
const isLost = async (unit: MoveUnit, rec: UnitRecord): Promise<boolean> => rec.steps.some((step) => isInside(unit.key, placeOf(step))) && !(await exists(unit.key));

/** 手順を逆にたどって元に戻す。戻しきれなければ「戻し中」のまま残して投げる（次の起動でもう一度戻す）。記録を書けなくても、戻すのはやめない（どこまで済んだかは実物から分かる） */
async function undo(ctx: Ctx, unit: MoveUnit, from: UnitRecord): Promise<UnitRecord> {
  const rec: UnitRecord = { ...from, phase: "undoing" };
  await trySave(ctx, unit, rec);
  const problems = await undoSteps(rec.steps, () => ctx.opts.hooks?.point("undo"));
  if (await isLost(unit, rec)) {
    await trySave(ctx, unit, { ...rec, starts: 0 });
    throw new NotYet(lostText(unit), [OLD_TASK_ROOT]);
  }
  if (problems.length > 0) {
    await trySave(ctx, unit, { ...rec, starts: 0 });
    throw new Error(`元に戻せなかったものがあります: ${problems.join("・")}`);
  }
  // 前の場所 → いまの場所も、この手順を作る前に戻す（前に済ませた分は残る）
  const undone: UnitRecord = { ...rec, phase: "undone", starts: 0, areas: rec.before };
  await trySave(ctx, unit, undone);
  return undone;
}

/** 記録を書く。書けなくても続ける（ログにだけ残す） */
async function trySave(ctx: Ctx, unit: MoveUnit, rec: UnitRecord): Promise<void> {
  try {
    await save(ctx, unit, rec);
  } catch (e) {
    if (ctx.opts.hooks?.crashed) throw e;
    ctx.k.log.warn(`引っ越しの記録を書けませんでした（${unit.key}）: ${errorMessage(e)}`);
  }
}

async function save(ctx: Ctx, unit: MoveUnit, rec: UnitRecord): Promise<void> {
  // 動かすものがなかった単位の記録は作らない
  if (rec.steps.length === 0 && !ctx.record.unit(unit.key)) return;
  await ctx.record.save(unit.key, { ...rec, updated_at: new Date(ctx.now()).toISOString() });
  ctx.opts.hooks?.point("saved");
}
