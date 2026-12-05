// プロジェクトのノートのフォルダの場所（設定の notes_dir（なければ既定）の下の、プロジェクトごとのフォルダ。プロジェクトだけ別の場所にもできる）と、
// AI に見せないノートのフォルダ（Kickoff のデータのフォルダの下の _ai-hidden/<ノートのフォルダ名>。共通は _ai-hidden/_common。ノートの保存先とは切り離す）。
// 読むだけではフォルダ名を決めない（決めて覚えるのは書く前の ensureNoteDir・ensureHiddenDir）
import path from "node:path";
import { AI_HIDDEN_NOTES_FOLDER, COMMON_NOTES_FOLDER, projectNoteFolder } from "@shared/notes/names";
import type { NoteArea } from "@shared/notes/areas";
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import type { ProjectStore } from "@/features/projects/core/index";
import { expandHome, realPathLoose } from "@/foundation/core/system/paths";

/**
 * 置き場のフォルダを決めたか（読むだけでは決めないので、まだなら探さない・重なりに数えない）。ふつうのノートは別の場所 note_dir かフォルダ名 note_folder、
 * AI に見せないノートは note_folder（共通は決まった名前 _common）
 */
export function areaDirDecided(project: Project, area: NoteArea): boolean {
  return area === "notes" ? Boolean(project.note_dir || project.note_folder) : isCommonProject(project) || Boolean(project.note_folder);
}

export interface NoteDirs {
  /** 設定の notes_dir が null のときの親フォルダ（製品版と開発版で別） */
  readonly defaultDir: string;
  /** ノートの親フォルダ（設定。なければ既定） */
  rootDir(): string;
  /** プロジェクトのノートのフォルダ（フォルダ名をまだ決めていなければ、決めるならこうなるフォルダ。覚えない） */
  dirOf(project: Project): string;
  /** projects それぞれの dirOf（並びは同じ。プロジェクトの一覧とゴミ箱は 1 回だけ読む） */
  dirsOf(projects: readonly Project[]): string[];
  /** 書く前に（作る・書く・動かす・ゴミ箱へ・チャットの実行）: フォルダ名をまだ決めていなければ、プロジェクト名から決めて覚え、フォルダを返す */
  ensureNoteDir(project: Project): string;
  /** dir をノートのフォルダにしているプロジェクト（except を除く。決めていないプロジェクトは数えない。~ とリンクを解いた実体で比べる） */
  usersOf(dir: string, except?: number): Project[];
  /** usersOf を何度も引く関数（プロジェクトの一覧と、それぞれのノートのフォルダの実体は 1 回だけ作る） */
  noteDirOwners(except?: number): (dir: string) => Project[];
  /** AI に見せないノートのフォルダをまとめるフォルダ（データのフォルダの下の _ai-hidden。保存先 notes_dir を変えても動かない） */
  hiddenRoot(): string;
  /** プロジェクトの AI に見せないノートのフォルダ（フォルダ名をまだ決めていなければ、決めるならこうなるフォルダ。覚えない） */
  hiddenDirOf(project: Project): string;
  /** 書く前に: フォルダ名（note_folder）をまだ決めていなければ決めて覚え、AI に見せないノートのフォルダを返す（note_dir のプロジェクトも名前を決める） */
  ensureHiddenDir(project: Project): string;
}

export function createNoteDirs(d: {
  projects: Pick<ProjectStore, "get" | "list" | "trashed" | "update">;
  notesDir(): string | null;
  defaultDir: string;
  /** Kickoff のデータのフォルダ（AI に見せないノートを置く。自分を守る守りも AI のコマンドを断る場所） */
  dataDir: string;
}): NoteDirs {
  const rootDir = () => expandHome(d.notesDir() ?? d.defaultDir);
  // ほかのプロジェクトのフォルダ名と重ねない。ゴミ箱のものとも（戻したときに 2 つが同じフォルダを指さないように）
  const everyProject = () => [...d.projects.list(), ...d.projects.trashed()];
  const plannedFolder = (p: Project, known: () => Project[] = everyProject) => projectNoteFolder(p.name, known(), p.id);
  /** known: フォルダ名を決めていないときに重ねない相手（dirsOf は 1 回だけ読んだものを渡す） */
  const dirIn = (project: Project, root: string, known?: () => Project[]) =>
    project.note_dir ? expandHome(project.note_dir) : path.join(root, project.note_folder ?? plannedFolder(project, known));
  const dirOf = (project: Project) => dirIn(project, rootDir());
  const hiddenRoot = () => path.join(d.dataDir, AI_HIDDEN_NOTES_FOLDER);
  // 共通の分は決まった名前（projectNoteFolder が予約するので、利用者のプロジェクトのフォルダ名とは重ならない）
  const hiddenDirOf = (project: Project) => path.join(hiddenRoot(), isCommonProject(project) ? COMMON_NOTES_FOLDER : (project.note_folder ?? plannedFolder(project)));
  const noteDirOwners = (except?: number) => {
    const root = rootDir();
    const owners = d.projects.list().flatMap((p) => {
      const own = p.id === except ? null : p.note_dir ? expandHome(p.note_dir) : p.note_folder ? path.join(root, p.note_folder) : null;
      return own === null ? [] : [{ project: p, real: realPathLoose(path.resolve(own)) }];
    });
    return (dir: string) => {
      const target = realPathLoose(path.resolve(expandHome(dir)));
      return owners.filter((o) => o.real === target).map((o) => o.project);
    };
  };
  return {
    defaultDir: d.defaultDir,
    rootDir,
    dirOf,
    dirsOf(projects) {
      const root = rootDir();
      let all: Project[] | null = null;
      const known = () => (all ??= everyProject());
      return projects.map((p) => dirIn(p, root, known));
    },
    noteDirOwners,
    ensureNoteDir(project) {
      const current = d.projects.get(project.id) ?? project;
      if (!current.note_dir && !current.note_folder) d.projects.update(current.id, { note_folder: plannedFolder(current) });
      return dirOf(d.projects.get(project.id) ?? current);
    },
    usersOf: (dir, except) => noteDirOwners(except)(dir),
    hiddenRoot,
    hiddenDirOf,
    ensureHiddenDir(project) {
      const current = d.projects.get(project.id) ?? project;
      if (!areaDirDecided(current, "ai_hidden")) d.projects.update(current.id, { note_folder: plannedFolder(current) });
      return hiddenDirOf(d.projects.get(project.id) ?? current);
    },
  };
}
