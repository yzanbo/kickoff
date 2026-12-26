// プロジェクトの機能のコアの入口（ほかの機能はここだけを読む）
import { firstAnswer } from "@shared/foundation/firstAnswer";
import type { Occupied } from "@shared/foundation/workplaceHold";
import type { ProjectGroupLayout } from "@shared/projects/groups";
import type { Project } from "@shared/projects/types";
import type { CoreFeature } from "@/foundation/core/feature";
import { idParam, type Param } from "@/foundation/core/http/implement";
import { requireProject } from "@/foundation/core/http/lookups";
import type { Kernel } from "@/foundation/core/kernel";
import { isInside, realPathLoose } from "@/foundation/core/system/paths";
import type { PaletteApi } from "@/features/palette/core/index";
import type { TrashApi } from "@/features/trash/core/index";
import { trashAiItems } from "./paletteItems";
import { projectGroupRoutes } from "./groups/routes";
import type { GroupRemovalStep } from "./groups/service";
import { createProjectGroupStore } from "./groups/store";
import { projectRoutes } from "./routes";
import { changeOwnedProjectFolder } from "./repoFolder";
import { moveProjectToGroup, type NoteFolderName, type ProjectHooks, type ProjectsCtx, type ProjectTrashChoice } from "./service";
import { createProjectStore, type ProjectStore } from "./db/projects";
import { createProjectIconStore } from "./db/projectIcons";

export type { ProjectStore } from "./db/projects";
export type { GroupRemovalStep } from "./groups/service";
export { hasGitWorkplace } from "./gitWorkplace";
export { compactPrompt } from "./schemas";

// フォルダの引っ越し（features/folderMove）だけが使う。引っ越しのプログラムと一緒に消す
export { moveProjectPaths, rewriteProjectTexts } from "./folderMove";
export { createProjectStore } from "./db/projects";

export interface ProjectsDeps {
  trash: TrashApi;
  /** Kickoff の中を探して開く AI のツール（下の palette。ゴミ箱の中身を登録する） */
  palette: Pick<PaletteApi<Project>, "addAiItems">;
  /** 新しいプロジェクトのノートのフォルダ名（notes の決まり。組み立てが渡す） */
  noteFolderName: NoteFolderName;
}

/** プロジェクトの API（上の機能はここに登録する。プロジェクトは chat・github より下なので、上の力は登録で受ける） */
export interface ProjectsApi {
  /** プロジェクトの店（上の機能が読む） */
  store: ProjectStore;
  /** プロジェクトのグループ（一覧と No Project Group の位置。並べる関数 sidebarOrder に渡す） */
  groups: { layout(): ProjectGroupLayout };
  /** そのプロジェクト（なければ 404「プロジェクトが見つかりません」） */
  require(id: number): Project;
  /** ルートの :projectId の引き当て（なければ 404。ルートの全体を登録された包み k.workplace.projectScopes の中で流す） */
  param: Param<Project>;
  /** チャットに触れない理由を返す確かめを足す（chat が登録。フォルダを変える・git の管理を始める・ゴミ箱に入れるのを 409 で断る） */
  addOccupiedCheck(check: ProjectHooks["occupiedBy"]): void;
  /** チャットの待っている仕事のために、フォルダごと変わる操作を断る理由を足す（chat が登録。理由の文を返すと 409） */
  addChatLock(check: ProjectHooks["chatLock"]): void;
  /** プロジェクトのチャットを、まとめて作業中に数える形を受ける（chat が登録。本体のフォルダを変えている間に使う） */
  provideChatHold(hold: ProjectHooks["holdChats"]): void;
  /** 触れないチャットがあるか（作業中・作業場所の片付け中。登録された確かめが初めに返した理由） */
  occupiedBy(projectId: number): Occupied | null;
  /** ノートのフォルダごと変わる・消える・しまう操作（ゴミ箱に入れる・ノートのフォルダを変える・アーカイブする）を断る理由を足す（meetingRecording が登録。理由の文を返すと 409） */
  addFolderLock(check: ProjectHooks["folderLock"]): void;
  /** 見えないプロジェクトのフォルダ（本体とノートのフォルダ）を変える（持ち主の機能だけ。作業中なら 409。チャットはフォルダを変えたときと同じく移す） */
  changeOwnedFolder(project: Project, folders: { repo_path: string; note_dir: string | null }): Promise<Project>;
  /** 設定を変えたあと（github が登録: GitHub の連携・アーカイブを変えたら PR の見張りを聞き直す） */
  afterUpdate(fn: ProjectHooks["afterUpdate"]): void;
  /** 本体のフォルダを変えたあと（workplaceMove が登録: チャットの作業場所を移す） */
  afterRepoMove(fn: ProjectHooks["afterRepoMove"]): void;
  /** プロジェクトをゴミ箱に入れたとき（chat が登録: 中のチャットを同じ行で入れ、作業中の状態を捨てる） */
  onTrashed(fn: ProjectHooks["trashed"]): void;
  /** ゴミ箱に入れる確かめで聞いてよい選択を足す（notes が登録。選んだ値はゴミ箱の行に持ち、本当に消すときに登録した機能が読む） */
  addTrashChoice(choice: ProjectTrashChoice): void;
  /** プロジェクトのグループを消す前にする処理を足す（snippets が登録: 定型文の範囲の付け替え） */
  addGroupRemoval<T>(step: GroupRemovalStep<T>): void;
}

/** プロジェクト（AI の kickoff-trash で入れたものは、元の場所を含む本体のフォルダのプロジェクトのゴミ箱に出す） */
export function createProjects(k: Kernel, deps: ProjectsDeps): CoreFeature<ProjectsApi> {
  const store = createProjectStore(k.db, (e) => k.bus.publish(e));
  deps.trash.addOriginResolver((origin) => store.list().find((p) => isInside(realPathLoose(p.repo_path), origin))?.id ?? null);
  // AI の探すツール・画面を開くツールに、ゴミ箱の中身を渡す（ゴミ箱の画面を出すのは projects）
  deps.palette.addAiItems(trashAiItems({ list: (id) => deps.trash.list(id) }));
  const occupiedChecks: ProjectHooks["occupiedBy"][] = [];
  let holdChats: ProjectHooks["holdChats"] = (_projectId, fn) => fn();
  const chatLocks: ProjectHooks["chatLock"][] = [];
  const folderLocks: ProjectHooks["folderLock"][] = [];
  const updated: ProjectHooks["afterUpdate"][] = [];
  const repoMoved: ProjectHooks["afterRepoMove"][] = [];
  const trashed: ProjectHooks["trashed"][] = [];
  const trashChoices: ProjectTrashChoice[] = [];
  const removals: GroupRemovalStep<unknown>[] = [];
  const hooks: ProjectHooks = {
    occupiedBy: (projectId) => firstAnswer(occupiedChecks, (check) => check(projectId)),
    holdChats: (projectId, fn) => holdChats(projectId, fn),
    chatLock: (projectId) => firstAnswer(chatLocks, (check) => check(projectId)),
    folderLock: (projectId) => firstAnswer(folderLocks, (check) => check(projectId)),
    afterUpdate: (project, changed) => {
      for (const fn of updated) fn(project, changed);
    },
    afterRepoMove: async (before, moves) => {
      for (const fn of repoMoved) await fn(before, moves);
    },
    trashed: (project, trashId, at) => {
      for (const fn of trashed) fn(project, trashId, at);
    },
    trashChoices,
  };
  const param: Param<Project> = { ...idParam((id) => store.get(id), "プロジェクトが見つかりません"), around: (project, run) => k.workplace.projectScopes.run(project, run) };
  const groups = createProjectGroupStore(k.db);
  const ctx: ProjectsCtx = { db: k.db, bus: k.bus, groups, settings: k.settings, projects: store, trashBin: deps.trash, hooks, noteFolderName: deps.noteFolderName };
  return {
    name: "projects",
    api: {
      store,
      groups: { layout: groups.layout },
      require: (id) => requireProject({ projects: store }, id),
      param,
      addOccupiedCheck: (check) => void occupiedChecks.push(check),
      provideChatHold: (hold) => void (holdChats = hold),
      addChatLock: (check) => void chatLocks.push(check),
      addFolderLock: (check) => void folderLocks.push(check),
      occupiedBy: hooks.occupiedBy,
      changeOwnedFolder: (project, folders) => changeOwnedProjectFolder(ctx, project, folders),
      afterUpdate: (fn) => void updated.push(fn),
      afterRepoMove: (fn) => void repoMoved.push(fn),
      onTrashed: (fn) => void trashed.push(fn),
      addTrashChoice: (choice) => void trashChoices.push(choice),
      addGroupRemoval: (step) => void removals.push(step),
    },
    routes: [
      projectRoutes(ctx, createProjectIconStore(k.db), param),
      projectGroupRoutes({ db: k.db, bus: k.bus, groups, projects: store, removals, moveProject: (projectId, groupId) => moveProjectToGroup(ctx, projectId, groupId) }),
    ],
  };
}
