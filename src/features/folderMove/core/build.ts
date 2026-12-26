// 単位の中の一覧をディスクから読み、引っ越しの手順と「前の場所 → いまの場所」を作る（まだ何も動かさない。書き換える中身の控えだけを置く）
import fs from "node:fs/promises";
import path from "node:path";
import { movedPath, NO_MOVES } from "@shared/folderMove/pathMap";
import type { MovedArea } from "@shared/foundation/pathMoves";
import { RECORDING_NOTE_FOLDER } from "@shared/meetingRecording/transcript";
import { TASK_BACKUP_FILE } from "@shared/tasks/names";
import { movedTaskBackup } from "@/features/tasks/core/index";
import type { MoveBackup } from "./backup";
import { fixedTops, ifMissing } from "./fixedTops";
import { pathMovesOf, type MoveScope } from "./moves";
import type { PlanStep, TreeEntry } from "./noteTree";
import { planArea, planStored } from "./plan";
import type { AreaRecord, TrashRecord, UnitRecord } from "./record";
import type { MoveStep } from "./steps";
import { unitKeyOf, type MoveUnit, type UnitTrash } from "./units";

/** フォルダの中を全部（リンクの先は見ない。フォルダからの相対）。読めないものがあれば投げる（見えないものを残したまま動かさない） */
async function listAll(dir: string, head = ""): Promise<TreeEntry[]> {
  const out: TreeEntry[] = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const at = head ? `${head}/${entry.name}` : entry.name;
    out.push({ path: at, dir: entry.isDirectory() });
    if (entry.isDirectory()) out.push(...(await listAll(path.join(dir, entry.name), at)));
  }
  return out;
}

/** 決まった名前のフォルダと、その中の一覧 */
export async function listFixed(area: MovedArea, root: string): Promise<TreeEntry[]> {
  const { old, now } = await fixedTops(area, root);
  const out: TreeEntry[] = [];
  for (const top of [...old, ...now]) {
    const dir = (await fs.stat(path.join(root, top))).isDirectory();
    out.push({ path: top, dir });
    if (dir) out.push(...(await listAll(path.join(root, top), top)));
  }
  return out;
}

/** 録音のフォルダの中のファイル（置き場のフォルダからの相対。録音のフォルダがなければ null） */
export async function listRecordings(root: string): Promise<string[] | null> {
  const entries = await listAll(path.join(root, RECORDING_NOTE_FOLDER)).catch(ifMissing<TreeEntry[] | null>(null));
  return entries?.filter((e) => !e.dir).map((e) => `${RECORDING_NOTE_FOLDER}/${e.path}`) ?? null;
}

/** 相対のパスで書いた手順を、root の下の絶対パスにする */
const absoluteSteps = (root: string, steps: readonly PlanStep[]): MoveStep[] =>
  steps.map((s) => (s.op === "rename" ? { op: s.op, from: path.join(root, s.from), to: path.join(root, s.to) } : { op: s.op, path: path.join(root, s.path) }));

/** 書き換えるファイル（読む場所と、動かしたあとの場所） */
interface BackupFile {
  source: string;
  target: string;
  projectId: number | null;
}

const taskBackups = (root: string, files: readonly { was: string; path: string }[], projectId: number | null): BackupFile[] =>
  files.filter((f) => path.basename(f.path) === TASK_BACKUP_FILE).map((f) => ({ source: path.join(root, f.was), target: path.join(root, f.path), projectId }));

/** ゴミ箱の 1 件の手順 */
async function buildTrash({ stored, area, head, rel }: UnitTrash, moves: AreaRecord["moves"]): Promise<{ steps: MoveStep[]; row: TrashRecord; backups: BackupFile[] }> {
  /** 中身 1 つ（本体・一緒に入れたもの）の手順と、新しい元の場所。置き場の名前が元の場所と違えば、中は触らずに元の場所だけを変える */
  const part = async (origin: string, at: string | null) => {
    const st = at === null ? null : await fs.lstat(at).catch(ifMissing(null));
    const known = st !== null && at !== null && path.basename(at).normalize("NFC") === path.basename(origin).normalize("NFC");
    const inner = known && st.isDirectory() ? await listAll(at) : [];
    const plan = planStored(area, origin, st?.isDirectory() ?? false, inner);
    const root = at === null ? "" : path.dirname(at);
    return { origin: plan.origin, steps: known ? absoluteSteps(root, plan.steps) : [], backups: known ? taskBackups(root, plan.files, stored.project_id) : [] };
  };
  const main = await part(rel, stored.item);
  const steps = [...main.steps];
  const backups = [...main.backups];
  const companions: string[] = [];
  for (const c of stored.companions) {
    if (!c.origin.startsWith(head)) {
      companions.push(c.origin);
      continue;
    }
    const moved = await part(c.origin.slice(head.length), c.stored);
    steps.push(...moved.steps);
    backups.push(...moved.backups);
    companions.push(head + moved.origin);
  }
  const note = stored.note === null ? null : stored.note === rel ? main.origin : movedPath(area, moves, stored.note);
  return { steps, backups, row: { id: stored.id, origin: head + main.origin, note, companions: stored.companions.length > 0 ? companions : null } };
}

export interface BuildOptions extends Pick<MoveScope, "closed" | "isMarked"> {
  /** 前にこの単位を動かし終えたときの記録（続けて当てられるよう、その後ろに足す） */
  before: readonly AreaRecord[];
  backup: MoveBackup;
}

/** 単位の手順を作る（済んだ置き場の中は動かさず、前の記録だけを引き継ぐ） */
export async function buildUnit(unit: MoveUnit, { before, backup, closed, isMarked }: BuildOptions): Promise<Pick<UnitRecord, "steps" | "areas" | "trash" | "conflicts">> {
  const steps: MoveStep[] = [];
  const areas: AreaRecord[] = [];
  const conflicts: string[] = [];
  const files: BackupFile[] = [];
  const projectId = unit.projects[0].id;
  for (const { area, projectId: owner, root } of unit.areas) {
    const old = before.find((r) => r.area === area && r.root === root);
    if (closed.has(root)) {
      areas.push({ area, projectId: owner, root, moves: old?.moves ?? NO_MOVES, recordings: await listRecordings(root) });
      continue;
    }
    const plan = planArea(area, await listFixed(area, root));
    steps.push(...absoluteSteps(root, plan.steps));
    areas.push({
      area,
      projectId: owner,
      root,
      moves: { renames: [...(old?.moves.renames ?? []), ...plan.moves.renames], kept: plan.moves.kept },
      recordings: plan.hasRecordings ? plan.files.map((f) => f.path).filter((p) => p.startsWith(`${RECORDING_NOTE_FOLDER}/`)) : null,
    });
    conflicts.push(
      ...plan.moves.kept.map((p) => `${path.join(root, p)}（同じ名前のものがあるので、動かしていません）`),
      ...plan.renamedAside.map((p) => `${path.join(root, p)}（決まった名前が使われているので、元の名前のまま入れました）`),
    );
    files.push(...taskBackups(root, plan.files, owner ?? projectId));
  }
  const trash: TrashRecord[] = [];
  const origins: { file: string; from: string; to: string }[] = [];
  for (const item of unit.trash) {
    // 済んだ置き場から入れたものは、もう直してあるか、引っ越しのあとに入れたもの
    if (closed.has(unitKeyOf(item.head)) && (item.stored.project_id === null || isMarked(item.stored.project_id))) continue;
    const moves = areas.find((a) => a.area === item.area && (a.area === "notes" || a.projectId === item.stored.project_id))?.moves ?? NO_MOVES;
    const built = await buildTrash(item, moves);
    steps.push(...built.steps);
    files.push(...built.backups);
    trash.push(built.row);
    if (item.stored.originFile && built.row.origin !== item.stored.origin) origins.push({ file: item.stored.originFile, from: item.stored.origin, to: built.row.origin });
  }
  const moves = pathMovesOf(unit, areas, { closed, isMarked, fresh: true });
  const repoOf = (id: number | null) => unit.projects.find((p) => p.id === id)?.repo_path ?? unit.projects[0].repo_path;
  for (const f of files) {
    const text = await fs.readFile(f.source, "utf8");
    const next = movedTaskBackup(text, moves, f.projectId ?? projectId, repoOf(f.projectId));
    if (next !== null) steps.push(await backup.rewrite(f.source, f.target, next));
  }
  for (const o of origins) steps.push(await backup.rewrite(o.file, o.file, (await fs.readFile(o.file, "utf8")).replace(o.from, () => o.to)));
  return { steps, areas, trash, conflicts };
}
