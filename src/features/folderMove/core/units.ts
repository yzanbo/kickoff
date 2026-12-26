// 引っ越す単位を作る: ノートのフォルダの実体ごとに、そこを使うプロジェクト（ゴミ箱のものも）・AI に見せないノートのフォルダ・ゴミ箱の中のものをまとめる
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { AppSettings } from "@shared/foundation/contract/settings";
import { errorMessage } from "@shared/foundation/errors";
import type { MovedArea } from "@shared/foundation/pathMoves";
import { MOVED_ROOTS } from "@shared/folderMove/pathMap";
import { COMMON_NOTES_FOLDER } from "@shared/notes/names";
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import { expandHome, isInside } from "@/foundation/core/system/paths";
import type { Kernel } from "@/foundation/core/kernel";
import { areaDirDecided, createNoteDirs, AI_HIDDEN_TRASH_FOLDER } from "@/features/notes/core/index";
import { createProjectStore } from "@/features/projects/core/index";
import { storedTrash, TRASH_FOLDER, type StoredTrash } from "@/features/trash/core/index";
import { fixedTops } from "./fixedTops";
import { isSettledAt } from "./marks";

/** 1 つの置き場 */
export interface UnitArea {
  area: MovedArea;
  /** AI に見せないノートは、プロジェクトごと（ふつうのノートは null = この単位の全部のプロジェクト） */
  projectId: number | null;
  /** フォルダの実体のパス */
  root: string;
  /** DB に書いてあるかもしれない、同じフォルダの別の書き方（~ やリンクを解く前） */
  aliases: string[];
}

/** ゴミ箱の中のものと、元の場所（rel は置き場のフォルダからの相対、head はその前の部分） */
export interface UnitTrash {
  stored: StoredTrash;
  area: MovedArea;
  head: string;
  rel: string;
}

export interface MoveUnit {
  /** ノートのフォルダの実体のパス（記録の鍵） */
  key: string;
  projects: Project[];
  common: boolean;
  areas: UnitArea[];
  trash: UnitTrash[];
}

export interface UnitsInput {
  db: DatabaseSync;
  settings: Pick<AppSettings, "notes_dir" | "common_notes_dir">;
  /** 親フォルダの既定（設定の notes_dir がないとき） */
  defaultDir: string;
  dataDir: string;
}

export interface Units {
  units: MoveUnit[];
  /** ノートのフォルダをまだ決めていないプロジェクト（動かすものがない） */
  undecided: Project[];
}

/** 実体のパス（ない場所は、たどれる親から組み立てる）。名前もディスクの上の書き方にそろえる（大文字・小文字や濁点の書き方だけが違うパスを、別の置き場とみなさない） */
export function realPathOf(target: string): string {
  try {
    return fs.realpathSync.native(target);
  } catch {
    const parent = path.dirname(target);
    return parent === target ? target : path.join(realPathOf(parent), path.basename(target));
  }
}

/** ノートのフォルダの実体のパス（単位の鍵） */
export const unitKeyOf = (dir: string): string => realPathOf(path.resolve(dir));

/** そのプロジェクトの行とノートが入る置き場（ふつうのノートと、自分の AI に見せないノート） */
export const rootsOf = (unit: MoveUnit, projectId: number): string[] => unit.areas.filter((a) => a.projectId === null || a.projectId === projectId).map((a) => a.root);

/** 単位を使うプロジェクトが、みんな済んでいるか */
export const isUnitSettled = (db: DatabaseSync, unit: MoveUnit): boolean => unit.projects.every((p) => isSettledAt(db, p.id, rootsOf(unit, p.id)));

const relIn = (root: string, target: string): string | null => (target !== root && isInside(root, target) ? path.relative(root, target).split(path.sep).join("/") : null);

/** 元の場所が、どの単位のどの置き場の中か（なければ、覚えているノートのパスから、いまは使っていないフォルダを割り出す） */
function trashPlace(units: readonly MoveUnit[], item: StoredTrash): { unit: MoveUnit; area: MovedArea; head: string; rel: string } | null {
  const targets = [...new Set([item.origin, realPathOf(item.origin)])];
  const areas = units.flatMap((unit) => unit.areas.flatMap((a) => [a.root, ...a.aliases].map((root) => ({ unit, area: a.area, root }))));
  // 置き場の中に別の置き場があるときは、内側のものとして扱う
  for (const { unit, area, root } of areas.sort((a, b) => b.root.length - a.root.length)) {
    for (const target of targets) {
      const rel = relIn(root, target);
      if (rel !== null) return { unit, area, head: target.slice(0, target.length - rel.length), rel };
    }
  }
  const unit = units.find((u) => u.projects.some((p) => p.id === item.project_id));
  if (!unit || !item.note || !item.origin.endsWith(`/${item.note}`)) return null;
  return { unit, area: "notes", head: item.origin.slice(0, -item.note.length), rel: item.note };
}

/** 機能を組み立てる前なので、場所は店と設定から計算する */
function placesOf(d: UnitsInput) {
  const projects = createProjectStore(d.db, () => {});
  return { projects, dirs: createNoteDirs({ projects, notesDir: () => d.settings.notes_dir, defaultDir: d.defaultDir, dataDir: d.dataDir }) };
}

/** 置き場をまだ決めていないプロジェクトのうち、使う予定の場所にもう前の名前のフォルダがあるものは、そこに決める（決めないと、引っ越さないまま止まり続ける）。見られない場所は、そのプロジェクトだけを飛ばす */
export async function decideOldDirs(d: UnitsInput, log: Kernel["log"]): Promise<void> {
  const { projects, dirs } = placesOf(d);
  for (const project of [...projects.list(), ...projects.trashed()]) {
    if (isCommonProject(project)) continue;
    const isOldIn = async (area: MovedArea, dir: string) => !areaDirDecided(project, area) && (await fixedTops(area, dir)).old.length > 0;
    try {
      if (await isOldIn("notes", dirs.dirOf(project))) dirs.ensureNoteDir(project);
      else if (await isOldIn("ai_hidden", dirs.hiddenDirOf(project))) dirs.ensureHiddenDir(project);
    } catch (e) {
      log.warn(`プロジェクト「${project.name}」のノートのフォルダになる場所を見られませんでした: ${errorMessage(e)}`);
    }
  }
}

/** DB の行と設定から、引っ越す単位を作る */
export async function collectUnits(d: UnitsInput): Promise<Units> {
  const { projects, dirs } = placesOf(d);
  // 共通のノートは、行ではなく設定から決める（製品版のデータを写した直後の開発版では、行がまだ製品版のフォルダを指している）
  const commonDir = d.settings.common_notes_dir ? path.resolve(expandHome(d.settings.common_notes_dir)) : path.join(dirs.rootDir(), COMMON_NOTES_FOLDER);
  const all = [...projects.list(), ...projects.trashed()].map((p) => (isCommonProject(p) ? { ...p, note_dir: commonDir } : p));
  const units = new Map<string, MoveUnit>();
  const undecided: Project[] = [];
  for (const project of all) {
    if (!areaDirDecided(project, "notes")) {
      undecided.push(project);
      continue;
    }
    const dir = path.resolve(dirs.dirOf(project));
    const key = unitKeyOf(dir);
    const unit = units.get(key) ?? { key, projects: [], common: false, areas: [{ area: "notes", projectId: null, root: key, aliases: [] }], trash: [] };
    units.set(key, unit);
    unit.projects.push(project);
    unit.common ||= isCommonProject(project);
    if (dir !== key && !unit.areas[0].aliases.includes(dir)) unit.areas[0].aliases.push(dir);
    if (!areaDirDecided(project, "ai_hidden")) continue;
    const hidden = path.resolve(dirs.hiddenDirOf(project));
    const root = realPathOf(hidden);
    unit.areas.push({ area: "ai_hidden", projectId: project.id, root, aliases: hidden === root ? [] : [hidden] });
  }
  const list = [...units.values()];
  const trashDir = path.join(d.dataDir, TRASH_FOLDER);
  const hiddenTrash = path.join(dirs.hiddenRoot(), AI_HIDDEN_TRASH_FOLDER);
  for (const stored of await storedTrash(d.db, (kind) => (kind === "ai_hidden_note" ? hiddenTrash : trashDir))) {
    const place = trashPlace(list, stored);
    if (place) place.unit.trash.push({ stored, area: place.area, head: place.head, rel: place.rel });
  }
  return { units: list, undecided };
}

/** 動かすフォルダの中を本体かノートのフォルダにしているプロジェクト（動かすと、そのプロジェクトの場所が切れる）。なければ null */
export function projectInside(unit: Pick<MoveUnit, "areas">, projects: readonly Project[]): Project | null {
  const moving = unit.areas.flatMap((a) => MOVED_ROOTS[a.area].map((r) => path.join(a.root, r.from)));
  return projects.find((p) => [p.repo_path, p.note_dir].some((dir) => dir && moving.some((m) => isInside(m, unitKeyOf(expandHome(dir)))))) ?? null;
}
