// 前の名前のフォルダの引っ越し（コア）の入口。runFolderMove は機能を組み立てる前に流し、その結果を createFolderMove に渡す
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import type { ChatApi } from "@/features/chat/core/index";
import type { DbBackupApi } from "@/features/dbBackup/core/index";
import type { MeetingRecordingApi } from "@/features/meetingRecording/core/index";
import { createNoteDirs, type NotesApi } from "@/features/notes/core/index";
import type { ProjectsApi } from "@/features/projects/core/index";
import type { TasksApi } from "@/features/tasks/core/index";
import { createMoveHolds, neededBackups } from "./holds";
import { createMoveNotice } from "./notice";
import { createMovePaths } from "./paths";
import { folderMoveRoutes } from "./routes";
import type { FolderMoveRun } from "./run";
import { collectUnits } from "./units";

export { runFolderMove, type FolderMoveOptions, type FolderMoveRun } from "./run";

interface FolderMoveDeps {
  chat: Pick<ChatApi, "store">;
  projects: ProjectsApi;
  notes: NotesApi;
  tasks: TasksApi;
  meetingRecording: MeetingRecordingApi;
  dbBackup: DbBackupApi;
}

export interface FolderMoveEnv {
  /** ノートの親フォルダの既定 */
  defaultDir: string;
  /** 起動のときの引っ越しの結果（流していなければ null。何も止めない） */
  run: FolderMoveRun | null;
}

/** 引っ越しが済んでいないプロジェクトのタスク・録音を止め、結果を画面に知らせる */
export function createFolderMove(k: Kernel, deps: FolderMoveDeps, env: FolderMoveEnv): CoreFeature<null> {
  const projects = deps.projects.store;
  const { run } = env;
  if (run) {
    deps.dbBackup.addMoveBackupHold(() => neededBackups(run));
    const dirs = createNoteDirs({ projects, notesDir: () => k.settings.get().notes_dir, defaultDir: env.defaultDir, dataDir: k.paths.dataDir });
    const holds = createMoveHolds({ db: k.db, run, dirs, projectOf: (id) => projects.get(id), now: () => new Date(k.clock.now()).toISOString() });
    deps.notes.addFolderHold(holds.notes);
    deps.tasks.addProjectHold(holds.reasonOf);
    deps.meetingRecording.addStartHold(holds.reasonOf);
  }
  const paths = createMovePaths({
    db: k.db,
    record: env.run?.record ?? null,
    units: async () => (await collectUnits({ db: k.db, settings: k.settings.get(), defaultDir: env.defaultDir, dataDir: k.paths.dataDir })).units,
    chatIdsOf: (projectId) => deps.chat.store.chats.list({ projectId, includeArchived: true }).map((c) => c.id),
  });
  return { name: "folderMove", api: null, routes: [folderMoveRoutes(createMoveNotice(k, env.run), paths)] };
}
