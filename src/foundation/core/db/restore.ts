// DB の入れ替え: 控えに戻す・新しく始める・戻す前の DB に戻す。どれも DB を開く前に、名前替えだけで行う。
// 名前替えの並びを <保存先>/db-restore.json に書き切ってから始めるので、どこで落ちても、次の起動で同じ並びを流し直せば同じ所に着く。
// 入れ替えたあとの直し（@/app/core/afterRestore.ts）が済むまで、このファイルに進み具合を残す
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { backupTimeOf } from "./backup";
import { DB_BACKUPS_FOLDER, DB_FILE, DB_RESTORE_FILE, inspectSchema, migrationBackupOf } from "./db";

/** 利用者が選んだ入れ替え（name = db-backups の中の控えの名前） */
export type RestoreChoice = { kind: "restore"; name: string } | { kind: "fresh" } | { kind: "undo" };

/** 名前替え 1 つ（保存先からの相対） */
type Move = readonly [from: string, to: string];

/** move = 名前替えの途中 / fix = 入れ替えたが、DB の直しと組み立てがまだ / files = ファイルの直しがまだ */
export interface RestorePlan {
  /** よけたものの名前に付ける ID（UTC の日時） */
  id: string;
  kind: "restore" | "fresh" | "undo";
  state: "move" | "fix" | "files";
  moves: Move[];
  /** 戻す前の DB・フォルダに戻す名前替え */
  undoDb: Move[];
  undoFolders: Move[];
  /** 控えを取った日時（ms。restore だけ） */
  backupAt: number | null;
  /** 利用者が選んだ日時（ms） */
  decidedAt: number;
  /** 直しを始めた回数（fix と files で別に数える。files は、最後まで流せたら 0 に戻す = 済まなかった機能を何度でも試す） */
  tries: number;
  /** ファイルの直しがまだの機能 */
  pending: string[];
}

/** 新しく始めるときによけるフォルダ（保存先の直下。keep = その中の、残しておくもの） */
export interface FreshFolder {
  name: string;
  keep?: readonly string[];
}

/** 直しを始めてよい回数。何も返せずに落ち続けるときに、同じ直しを繰り返さない（DB の直しなら利用者に聞き、ファイルの直しなら飛ばして起動する） */
const MAX_TRIES = 3;
/** ファイルの直しの途中で何度も止まったので、飛ばすか */
export const givesUpFiles = (plan: RestorePlan): boolean => plan.state === "files" && plan.tries > MAX_TRIES;
/** 控えの写し（中身を確かめるまで入れ替えない） */
const COPYING = `${DB_FILE}.restoring`;
/** 使われないまま入れ替えた控えの写しの名前の頭（元の控えは db-backups にあるので、入れ替えが済んだら消す） */
const UNUSED = `${DB_FILE}.unused-`;
/** DB のファイルと、まだ DB に移していない書き込み（この 2 つを残したまま入れ替えると、入れ替えた DB を壊す） */
const DB_PARTS = ["", "-wal", "-shm"] as const;

const planFile = (dataDir: string) => path.join(dataDir, DB_RESTORE_FILE);

/** 進み具合を読む（なければ null） */
export function readRestorePlan(dataDir: string): RestorePlan | null {
  const file = planFile(dataDir);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as RestorePlan;
  } catch (e) {
    throw new Error(`控えに戻している途中の記録（${file}）を読めません`, { cause: e });
  }
}

/** 進み具合を書く（null なら消す）。名前替えより先にディスクへ届くよう、別の名前に書き切ってから置き換える */
export function writeRestorePlan(dataDir: string, plan: RestorePlan | null): void {
  const file = planFile(dataDir);
  if (plan === null) return fs.rmSync(file, { force: true });
  const writing = `${file}.tmp`;
  fs.writeFileSync(writing, `${JSON.stringify(plan, null, 2)}\n`);
  flush(writing);
  fs.renameSync(writing, file);
}

/** 控えの中身が使えるか（Kickoff の DB かと版。pages なら全部のページも調べる = 大きな DB では何秒も止まる。だめなら投げる）。開くと横に書くファイルを作るので、変わらないものとして開く */
export function checkBackup(file: string, latest: number, pages = true): void {
  const url = pathToFileURL(file);
  url.searchParams.set("immutable", "1");
  const db = new DatabaseSync(url, { readOnly: true });
  try {
    if (inspectSchema(db, latest).kind === "empty") throw new Error("控えが空です");
    if (!pages) return;
    const [first] = db.prepare("PRAGMA quick_check(1)").all() as { quick_check: string }[];
    if (first?.quick_check !== "ok") throw new Error(`控えが壊れています（${first?.quick_check}）`);
  } finally {
    db.close();
  }
}

export interface RestoreInput {
  dataDir: string;
  /** 今回の起動で選んだもの（なければ、前の続きだけ） */
  choice: RestoreChoice | null;
  now: number;
  /** この Kickoff の DB の版 */
  latest: number;
  freshFolders: readonly FreshFolder[];
}

/** DB を開く前に呼ぶ: 途中の入れ替えを最後まで流し、選んだものに入れ替える。直しがまだの進み具合を返す（なければ null） */
export function prepareRestore(input: RestoreInput): RestorePlan | null {
  const { dataDir, choice } = input;
  let plan = readRestorePlan(dataDir);
  if (plan?.state === "move") plan = finishMoves(dataDir, plan);
  // 入れ替えを決める前に落ちた写しと、使わなかった写し
  for (const name of fs.existsSync(dataDir) ? fs.readdirSync(dataDir) : []) if (name === COPYING || name.startsWith(UNUSED)) fs.rmSync(path.join(dataDir, name), { force: true });
  if (choice) {
    const next = planOf(input, choice, plan?.state === "fix" ? plan : null);
    writeRestorePlan(dataDir, next);
    plan = finishMoves(dataDir, next);
  }
  if (!plan) return null;
  if (plan.state === "fix" && plan.tries >= MAX_TRIES) throw new Error("控えに戻したあとの直しが、続けて途中で止まりました");
  if (givesUpFiles(plan)) return plan;
  plan = { ...plan, tries: plan.tries + 1 };
  writeRestorePlan(dataDir, plan);
  return plan;
}

/** 選んだものから、名前替えの並びを作る（控えの写しもここで作る。投げたら、まだ何も変えていない）。current = 入れ替えたが、始められなかった前のもの */
function planOf({ dataDir, now, latest, freshFolders }: RestoreInput, choice: RestoreChoice, current: RestorePlan | null): RestorePlan {
  const id = new Date(now).toISOString().replace(/[-:.]/g, "");
  const existing = (moves: Move[]) => moves.filter(([from]) => fs.existsSync(path.join(dataDir, from)));
  // 始められなかった控えの写しは残さない。利用者の DB は残す（中の会話を、あとから取り出せるかもしれないため）
  const aside = current ? `${UNUSED}${id}` : `${DB_FILE}.broken-${id}`;
  const outDb = existing(DB_PARTS.map((part): Move => [`${DB_FILE}${part}`, `${aside}${part}`]));
  const base = { id, state: "move", decidedAt: now, tries: 0, pending: [], backupAt: null } as const;
  if (choice.kind === "undo") {
    if (!current) throw new Error("戻す前の DB がありません");
    return { ...base, kind: "undo", pending: [], moves: [...outDb, ...existing([...current.undoDb, ...current.undoFolders])], undoDb: [], undoFolders: [] };
  }
  // 前に入れ替えたときのものを引き継ぐ（いまの DB は、利用者の DB ではなく控えの写しなので）
  const undoDb = current?.undoDb ?? reversed(outDb);
  if (choice.kind === "fresh") {
    if (current) throw new Error("控えに戻している途中なので、新しく始められません");
    const folders = existing(freshFolders.flatMap((folder) => keptMoves(dataDir, folder, id)));
    return { ...base, kind: "fresh", pending: [], moves: [...outDb, ...folders], undoDb, undoFolders: reversed(folders) };
  }
  const backupAt = backupTimeOf(choice.name);
  if (backupAt === null) throw new Error(`控えの名前ではありません: ${choice.name}`);
  const copy = path.join(dataDir, COPYING);
  try {
    fs.copyFileSync(path.join(dataDir, DB_BACKUPS_FOLDER, choice.name), copy, fs.constants.COPYFILE_FICLONE);
    checkBackup(copy, latest);
    flush(copy);
  } catch (e) {
    fs.rmSync(copy, { force: true });
    throw e;
  }
  return { ...base, kind: "restore", pending: [], backupAt, moves: [...outDb, ...existing(current?.undoFolders ?? []), [COPYING, DB_FILE]], undoDb, undoFolders: [] };
}

const reversed = (moves: readonly Move[]): Move[] => moves.map(([from, to]) => [to, from]);

/** フォルダ 1 つをよける名前替え（残しておくものが中にあれば、中のものを 1 つずつ） */
function keptMoves(dataDir: string, { name, keep }: FreshFolder, id: string): Move[] {
  const kept = `${name}-kept-${id}`;
  const dir = path.join(dataDir, name);
  if (!keep?.some((k) => fs.existsSync(path.join(dir, k)))) return [[name, kept]];
  return fs.readdirSync(dir).flatMap((child): Move[] => (keep.includes(child) ? [] : [[path.join(name, child), path.join(kept, child)]]));
}

/** 名前替えを最後まで流す（済んだものは飛ばす）。undo はそこで終わり、ほかは直し（fix）へ進む */
function finishMoves(dataDir: string, plan: RestorePlan): RestorePlan | null {
  const exists = (name: string) => fs.existsSync(path.join(dataDir, name));
  for (const [i, [from, to]] of plan.moves.entries()) {
    const [source, dest] = [path.join(dataDir, from), path.join(dataDir, to)];
    if (!exists(from)) continue;
    // よけて空いた名前に、後の名前替えがもう入れ終えている（全部済んだ直後に落ちたとき。いまあるのは入れ替えたあとのもの）
    if (exists(to) && plan.moves.slice(i + 1).some(([later, name]) => name === from && !exists(later))) continue;
    // 両方あるのは、この並びのほかに書いたものがいるとき。上書きすると、どちらかを失う
    if (exists(to)) throw new Error(`DB の入れ替えを続けられません。${source} と ${dest} の両方があります`);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.renameSync(source, dest);
  }
  if (plan.kind === "undo") {
    writeRestorePlan(dataDir, null);
    return null;
  }
  for (const part of ["-wal", "-shm"]) if (fs.existsSync(path.join(dataDir, `${DB_FILE}${part}`))) throw new Error(`DB の入れ替えを続けられません。前の DB の ${DB_FILE}${part} が残っています`);
  const next: RestorePlan = { ...plan, state: "fix", moves: [] };
  writeRestorePlan(dataDir, next);
  return next;
}

/** 控えが前の版のとき、版をそろえる前の写しを置くファイル（更新の直前に取った、より新しい写しを消さない） */
export const restoredMigrationBackupOf = (file: string): string => `${migrationBackupOf(file)}-restored`;

/** 中身をディスクへ書き切る（電源が落ちたとき、名前だけが先に替わらないように） */
function flush(file: string): void {
  const fd = fs.openSync(file, "r+");
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}
