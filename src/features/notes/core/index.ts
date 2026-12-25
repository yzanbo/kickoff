// ノートの機能のコアの入口（ほかの機能はここだけを読む）
import path from "node:path";
import type { CoreFeature } from "@/foundation/core/feature";
import { framePage, inlineScriptHash } from "@/foundation/core/http/framePage";
import type { Kernel } from "@/foundation/core/kernel";
import { isInside, isInsideAnyLoose, realPathLoose } from "@/foundation/core/system/paths";
import type { Project } from "@shared/projects/types";
import type { Actor } from "@shared/foundation/actors";
import { firstAnswer } from "@shared/foundation/firstAnswer";
import type { NoteRef } from "@shared/notes/types";
import { areaField, type NoteArea } from "@shared/notes/areas";
import type { FileContent, SavedFile } from "@shared/foundation/fileTypes";
import { movePath } from "@/foundation/core/files/folderFiles";
import { PROJECT_TRASH_AI_HIDDEN, PROJECT_TRASH_AI_HIDDEN_KEY } from "@shared/notes/areas";
import { renderFrameCsp } from "@shared/foundation/renderFrame";
import { OFFICE_FRAME_HTML, OFFICE_FRAME_PATH, OFFICE_FRAME_SCRIPT } from "@shared/notes/officeFrame";
import type { AiApi } from "@/features/ai/core/index";
import type { AttachmentsApi } from "@/features/attachments/core/index";
import type { ChatApi } from "@/features/chat/core/index";
import type { ProjectsApi } from "@/features/projects/core/index";
import type { SettingsApi } from "@/features/settings/core/index";
import type { TrashApi } from "@/features/trash/core/index";
import type { WorkplaceMoveApi } from "@/features/workplaceMove/core/index";
import type { RemoteImagesApi } from "@/features/remoteImages/core/index";
import type { GuardApi } from "@/features/guard/core/index";
import { createCommonNotes } from "./commonNotes";
import { areaDirDecided, createNoteDirs } from "./noteDir";
import { AI_HIDDEN_ATTACH_DENIED, AI_HIDDEN_TRASH_FOLDER, aiHiddenDirs, aiHiddenUnavailable, purgeAiHiddenOf } from "./aiHiddenNotes";
import { followNoteDirChanges } from "./noteDirChanges";
import type { NoteCreated, NoteMoved, NoteMovedAcross, NoteTrashed } from "./noteEvents";
import { NoteService, noteFiles } from "./service";
import { createNoteAi } from "./noteAi";
import { createNoteChat } from "./noteChat";
import { createNoteTransfer, type NoteTransferGuard } from "./noteTransfer";
import { createNoteAreaMove } from "./noteAreaMove";
import { createNoteImport } from "./noteImport";
import { createNoteRelocation, type NoteRelocator } from "./noteRelocate";
import { createNoteWriteHolds, heldNoteRuleSource, type NoteWriteHold } from "./noteWriteHold";
import { createNoteSaveMerges, type NoteSaveMerge } from "./noteSaveMerge";
import { createNoteCompanions, type NoteCompanionSource } from "./noteCompanions";
import { createMissingFolderStore } from "./db/missingFolders";
import { createMissingFolders, watchMissingFolders } from "./missingFolders";
import { createFixedFolders, type FixedFolder, type NoteNameNote } from "./fixedFolders";
import { noteRoutes } from "./routes/notes";
import { moveNoteToolGroup, openNoteToolGroup, projectNoteDirToolGroup } from "./tools";
import { writeProjectNoteToolGroup } from "./projectNoteWrite";
import { noteTurnParts } from "./turnParts";

export type { NoteMoved, NoteTrashed } from "./noteEvents";
export type { NoteRelocator } from "./noteRelocate";
export type { NoteWriteHold } from "./noteWriteHold";
export type { NoteSaveConflict, NoteSaveMerge } from "./noteSaveMerge";
export type { NoteCompanionSource, NoteFollowMoved } from "./noteCompanions";
export type { FixedFolder } from "./fixedFolders";

/** Word・PowerPoint を描く閉じた枠のページ（認証の外。中のスクリプトだけを、その文字の SHA-256 で許す。@shared/notes/officeFrame.ts） */
const officeFramePage = framePage(renderFrameCsp(inlineScriptHash(OFFICE_FRAME_SCRIPT)), OFFICE_FRAME_HTML);

/** プロジェクトのノートのフォルダ名（重なれば「名前-2」。新しいプロジェクトのダイアログの「ノートの保存先」で projects が使う） */
export { projectNoteFolder } from "@shared/notes/names";

// フォルダの引っ越し（features/folderMove）だけが使う。引っ越しのプログラムと一緒に消す
export { areaDirDecided, createNoteDirs } from "./noteDir";
export { AI_HIDDEN_TRASH_FOLDER } from "./aiHiddenNotes";

/** ほかの機能に出す API */
export interface NotesApi {
  /** プロジェクトのノートのフォルダ（読むだけ。フォルダ名をまだ決めていなければ、決めるならこうなるフォルダ） */
  dirOf(project: Project): string;
  /** ノート・フォルダを作った・外から入れたとき（tasks が、同じパスの前のタスク候補の状態を引き継がない） */
  onCreated(fn: (e: NoteCreated) => void): void;
  /** ノートを動かしたとき（DB の接続の手順ノートの付け替え） */
  onMoved(fn: (e: NoteMoved) => void): void;
  /** ノートをほかの欄（プロジェクト・共通のノート）へ動かしたとき（tasks がタスク候補の状態を運ぶ） */
  onMovedAcross(fn: (e: NoteMovedAcross) => void): void;
  /** ノートをゴミ箱へ入れたとき */
  onTrashed(fn: (e: NoteTrashed) => void): void;
  /** 共通のノートのプロジェクトを設定に合わせる（起動したとき start で流す。テストは機能を始めないので、要るテストが呼ぶ） */
  syncCommon(): Promise<void>;
  /**
   * ノートのフォルダの中のものを作る・動かす・ゴミ箱へ入れる・見張る（tasks がタスクのフォルダとタスク候補を扱う）。画面の操作と同じ道なので、
   * ノートのチャットの付け替え・一緒にゴミ箱へ入れる・知らせの notes も同じに起きる。置き場はノート（AI に見せないノートは扱わない）。
   * by は作る・動かす知らせに添える人か AI か（上の機能の中だけの操作なら省く）
   */
  files: {
    create(project: Project, file: string, kind: { dir: boolean; content?: string }, by?: Actor | null): Promise<NoteRef>;
    move(project: Project, from: string, to: string, by?: Actor | null): Promise<NoteRef>;
    trash(project: Project, file: string): Promise<string>;
    watch(project: Project): void;
    /** 守るフォルダの中へ作る前に確かめる（フォルダが消えていれば 409 の FOLDER_MISSING。recreate なら新しく作る） */
    ensureFolder(project: Project, folder: string, recreate: boolean): Promise<void>;
  };
  /** AI に読ませない場所（AI に見せないノートのすべてのプロジェクトと共通の分。tasks の AI のツールと指示が、その中を指す参考資料を扱わない） */
  hiddenDirs(): string[];
  /** 見つからないノートの探し方を足す（tasks が、番号付きのフォルダを同じ番号のタスクのいまのフォルダへ読み替える。AI の open_note が使う） */
  addRelocator(fn: NoteRelocator): void;
  /** 守るフォルダを足す（人も AI も、名前の変更・移動・ゴミ箱を断る。tasks がタスクの置き場とタスク候補を、会議の録音が録音のフォルダを登録する） */
  addFixedFolder(folder: FixedFolder): void;
  /** 画面で日本語に読み替えて見せる名前を足す（利用者は画面の名前で頼むので、本当の名前を AI に伝える。守るフォルダの分は addFixedFolder から出る） */
  addNameNotes(names: readonly NoteNameNote[]): void;
  /** AI の整理案に入れない場所を足す（true を返したパスは、AI に見せず、案にも残さない。tasks がタスクの置き場を外す） */
  addPlanExclusion(fn: (path: string) => boolean): void;
  /** ほかの欄へ動かせないものを足す（理由の文を返すと 409。tasks が番号付きのタスクのフォルダを断る） */
  addTransferGuard(fn: NoteTransferGuard): void;
  /** いま AI に書かせないノートを答える関数を足す（会議の録音が録音中のノートを返す。AI のツールと Claude の Write・Edit が断る） */
  addWriteHold(fn: NoteWriteHold): void;
  /** 保存が指紋で断られる前に中身を当て直す関数を足す（会議の録音が、まだ見ていない後からの書き込みを当て直す） */
  addSaveMerge(fn: NoteSaveMerge): void;
  /** ノートと組のファイルを足す（会議の録音が音声を返す。Kickoff の中で動かす・名前を変える・ゴミ箱に入れるときに一緒にし、動かしたら moved で知らせる） */
  addCompanions(source: NoteCompanionSource): void;
  /**
   * 置き場ごとのノートの読み書き（会議の録音が録音のノートを作り、後から書き足し、音声をノートの隣に置く。AI に見せないノートも扱う）。
   * 書く・作る・置くは画面の操作と同じく SSE の notes を出す
   */
  areaFiles: {
    /** 置き場のフォルダ（まだなければ名前を決めて作る。AI に見せないノートを使えなければ 409） */
    dir(project: Project, area: NoteArea): Promise<string>;
    exists(project: Project, area: NoteArea, file: string): Promise<boolean>;
    read(project: Project, area: NoteArea, file: string): Promise<FileContent>;
    write(project: Project, area: NoteArea, file: string, content: string, baseHash: string | null): Promise<SavedFile>;
    create(project: Project, area: NoteArea, file: string, content: string): Promise<void>;
    /** ノートのフォルダの外のファイル（source）を、file へ動かして置く（同じ名前があれば 409） */
    place(project: Project, area: NoteArea, file: string, source: string): Promise<void>;
    /** 守るフォルダが消えたままか（新しくもできていない。確かめずに作る録音が、新しく作ったことを知らせる） */
    folderGone(project: Project, area: NoteArea, folder: string): Promise<boolean>;
  };
  /** 共通のノートのプロジェクト（まだ用意していない・使えなければ null） */
  commonProject(): Project | null;
}

export interface NotesDeps {
  trash: TrashApi;
  /** パスの :projectId の引き当て・ノートのフォルダ名を覚える・共通のノートのプロジェクトを用意して付け替える・ゴミ箱に入れる確かめの選択 */
  projects: Pick<ProjectsApi, "param" | "store" | "occupiedBy" | "changeOwnedFolder" | "addTrashChoice">;
  /** 共通のノートのフォルダの設定を変える前と後 */
  settings: SettingsApi;
  /** ノートの案を AI に聞く */
  ai: AiApi;
  /** ノートのチャット（始める・動かした / ゴミ箱へ入れたノートのチャットを付け替える・一緒に入れる）と、実行に足すもの */
  chat: Pick<ChatApi, "runner" | "noteChats" | "chatParam" | "addTurnContributor" | "store" | "addProjectPurgeStep">;
  /** ノートの写しを添付にし、ツールの結果の画像はノートのフォルダからも読む */
  attachments: AttachmentsApi;
  /** ノートをほかの欄（プロジェクト・共通のノート）へ動かすとき、ノートのチャットも行き先のプロジェクトへ移す */
  workplaceMove: Pick<WorkplaceMoveApi, "moveToProject">;
  /** ノートの外の画像の表示の許可（ノートごと）を、動かしたら付け替え、ゴミ箱に入れたら忘れる */
  remoteImages: RemoteImagesApi;
  /** いま書かせないノートを、Claude の書き込みのツールでも断る（門に守りを足す） */
  guard: Pick<GuardApi, "addRuleSource">;
}

/** プロジェクトのノート（保存先はプロジェクトの外。外での変更の見張りは止めるときに閉じる） */
export function createNotes(k: Kernel, deps: NotesDeps, env: { defaultDir: string }): CoreFeature<NotesApi> {
  const { bus } = k;
  const { trash, chat } = deps;
  const projects = deps.projects.store;
  const publish = (e: Parameters<typeof bus.publish>[0]) => bus.publish(e);
  const dirs = createNoteDirs({ projects, notesDir: () => k.settings.get().notes_dir, defaultDir: env.defaultDir, dataDir: k.paths.dataDir });
  const hiddenUnavailable = () => aiHiddenUnavailable({ projects, dirs });
  // AI に読ませない場所（実行の hiddenDirs・AI のツールが断る場所。AI に見せないノートのゴミ箱の置き場も中にある）
  const hiddenDirs = () => aiHiddenDirs(dirs.hiddenRoot());
  // AI に見せないノートのゴミ箱は AI に読ませない置き場に入れ、戻したら画面に知らせる（一覧の印は種類 ai_hidden_note）
  trash.registerKind({
    kind: "ai_hidden_note",
    dir: path.join(dirs.hiddenRoot(), AI_HIDDEN_TRASH_FOLDER),
    restore: (item) => void (item.project_id !== null && publish({ type: "notes", project_id: item.project_id, path: null, area: "ai_hidden" })),
  });
  // プロジェクトをゴミ箱に入れるときに AI に見せないノートを残すか聞き、「一緒に消す」なら本当に消すときにフォルダを消す
  deps.projects.addTrashChoice({ key: PROJECT_TRASH_AI_HIDDEN_KEY, values: PROJECT_TRASH_AI_HIDDEN });
  chat.addProjectPurgeStep((project, choices) => purgeAiHiddenOf({ dirs, projects }, project, choices[PROJECT_TRASH_AI_HIDDEN_KEY]));
  // 保存が指紋で断られたときの当て直し（上の機能が登録する）
  const saveMerges = createNoteSaveMerges();
  // ノートと組のファイル（上の機能が登録する）
  const companions = createNoteCompanions();
  // 守るフォルダ（上の機能が登録する）
  const fixed = createFixedFolders({ dirOf: (project, area) => (area === "notes" ? dirs.dirOf(project) : dirs.hiddenDirOf(project)) });
  // 守るフォルダが Kickoff の外で消えたら知らせる（場所をまだ決めていない・使えない置き場は見ない）
  const missing = createMissingFolders({
    store: createMissingFolderStore(k.db),
    fixed,
    dirOf: (project, area) => (!areaDirDecided(project, area) || (area === "ai_hidden" && hiddenUnavailable() !== null) ? null : area === "notes" ? dirs.dirOf(project) : dirs.hiddenDirOf(project)),
    changed: (project, area) => publish({ type: "notes", project_id: project.id, path: null, ...areaField(area) }),
  });
  const missingWatch = watchMissingFolders({ missing, projects, subscribe: (fn) => bus.subscribe(fn), log: k.log });
  const notes = new NoteService({ dirs, projects, publish, trashBin: trash, hiddenUnavailable, mergeOnConflict: saveMerges.merge, companions, fixed, missing });
  // 共通のノート（見えないプロジェクト）: 起動したときに用意し、フォルダの設定を変えたら付け替える
  const common = createCommonNotes({ projects: deps.projects, settings: () => k.settings.get(), defaultRoot: env.defaultDir, noteDirOwners: dirs.noteDirOwners });
  deps.settings.onUpdate(common.settingsHook);
  // ノートのフォルダの場所が変わったら、開いている文書が新しい場所を読み直すよう知らせる
  const stopDirChanges = followNoteDirChanges({ subscribe: (fn) => bus.subscribe(fn), list: () => projects.list(), dirOf: dirs.dirOf, publish });
  // 動かした・ゴミ箱へ入れたノートの、ノートのチャットも付け替える・一緒に入れる（一覧には 1 行。戻すと一緒に戻り、3 日たてば一緒に消える）
  notes.onMoved((e) => chat.noteChats.moved(e.project_id, e.from, e.to));
  notes.onTrashed((e) => chat.noteChats.trashed(e.project_id, e.path, e.trash_id));
  // ノートの外の画像の表示の許可も付いていく（欄の間で動かしたときも）。ゴミ箱に入れたら忘れる
  notes.onMoved((e) => void deps.remoteImages.noteMoved(e.project_id, e.from, e.project_id, e.to));
  notes.onMovedAcross((e) => void deps.remoteImages.noteMoved(e.project_id, e.from, e.to_project_id, e.to));
  notes.onTrashed((e) => void deps.remoteImages.noteTrashed(e.project_id, e.path));
  // AI の kickoff-trash で入れたものは、消したチャットのプロジェクト、なければ元の場所を含むプロジェクト（本体のフォルダは projects、ここはノートのフォルダ）のゴミ箱に出す
  trash.addOriginResolver((origin) => projects.list().find((p) => (p.note_dir || p.note_folder) && isInside(realPathLoose(dirs.dirOf(p)), origin))?.id ?? null);
  // AI がノートを kickoff-trash で消したら、ノートのチャットも同じ行に入れ、外の画像の許可も忘れる（画面から消したときと同じ）
  trash.addImportHook((item) => {
    const note = chat.noteChats.imported(item, dirs.dirOf);
    if (!note) return;
    void deps.remoteImages.noteTrashed(note.projectId, note.path);
    const project = projects.get(note.projectId);
    if (project) companions.trashed({ project, area: "notes", path: note.path });
  });
  deps.attachments.addImageDir(dirs.dirOf);
  deps.attachments.useNoteDir(dirs.dirOf);
  // AI に見せないノートの場所（ゴミ箱の置き場も）のファイルは添付させない（添付は AI が読む置き場に写るため）
  deps.attachments.denyUploadFrom((source) => (isInsideAnyLoose(hiddenDirs(), source) ? AI_HIDDEN_ATTACH_DENIED : null));
  const nameNotes: NoteNameNote[] = [];
  // チャットの実行に、ノートのフォルダと共通のノートのフォルダ（なければ決めて作る）・「ノート」の節・ノートのチャットの知らせを足す
  chat.addTurnContributor(noteTurnParts({ dirOf: dirs.ensureNoteDir, peekDirsOf: dirs.dirsOf, projects: () => projects.list(), commonProject: common.project, hiddenDirs, fixedPathsIn: (dir) => fixed.pathsIn(dir, "notes"), names: () => ({ fixed: fixed.names(), others: nameNotes }), publish }));
  // 欄の間で動かす（ノートのチャットごと）。同じプロジェクトの中ならふつうの移動。動かせないもの（上の機能が登録する）は、ファイルに触る前に断る
  const transferGuards: NoteTransferGuard[] = [];
  const refusalOf: NoteTransferGuard = (source, from, target) => firstAnswer(transferGuards, (guard) => guard(source, from, target));
  const transfer = createNoteTransfer({ notes, store: chat.store, occupiedBy: (chatId) => chat.runner.occupiedBy(chatId), withIdleChats: chat.runner.withIdleChats, moveChats: deps.workplaceMove.moveToProject, common, refusalOf });
  // 同じプロジェクトの中で置き場をまたぐ（AI に見せないノートへ入れるときは、ノートのチャットをノートから外す）
  const areaMove = createNoteAreaMove({ notes, store: chat.store, occupiedBy: (chatId) => chat.runner.occupiedBy(chatId), noteChats: chat.noteChats, forgetImages: (projectId, path) => void deps.remoteImages.noteTrashed(projectId, path) });
  // Finder から入れる（ノートのフォルダ（どのプロジェクトのも）と AI に見せないノートの場所の中のものは、一覧の中で動かしてもらう）
  const importNotes = createNoteImport({
    notes,
    noteRoots: () => {
      const list = projects.list().filter((p) => areaDirDecided(p, "notes"));
      return [...dirs.dirsOf(list), dirs.hiddenRoot()];
    },
  });
  // 見つからないノートの探し方（上の機能が登録する）
  const relocation = createNoteRelocation(dirs.dirOf);
  // いま AI に書かせないノート（上の機能が登録する）。ノートの AI のツールと、門の守り（Write・Edit など）の両方で断る
  const writeHolds = createNoteWriteHolds();
  deps.guard.addRuleSource(heldNoteRuleSource(writeHolds));
  const toolDeps = { store: chat.store, dirOf: dirs.dirOf, transfer, common, publish, hiddenDirs, relocation, writeHold: writeHolds.reasonFor };
  // AI の整理案に入れない場所（上の機能が登録する）
  const planExclusions: ((path: string) => boolean)[] = [];
  const ai = createNoteAi({ notes, providers: deps.ai.providers, excluded: (file) => planExclusions.some((fn) => fn(file)) });
  return {
    name: "notes",
    api: {
      dirOf: dirs.dirOf,
      onCreated: (fn) => notes.onCreated(fn),
      onMoved: (fn) => notes.onMoved(fn),
      onMovedAcross: (fn) => notes.onMovedAcross(fn),
      onTrashed: (fn) => notes.onTrashed(fn),
      syncCommon: common.sync,
      files: {
        create: (project, file, kind, by) => notes.create(project, file, kind, "notes", by ?? null),
        move: (project, from, to, by) => notes.move(project, from, to, "notes", by ?? null),
        trash: (project, file) => notes.trash(project, file),
        watch: (project) => notes.watch(project),
        ensureFolder: (project, folder, recreate) => missing.ensure(project, "notes", folder, recreate),
      },
      hiddenDirs,
      addRelocator: (fn) => relocation.add(fn),
      addFixedFolder: fixed.add,
      addNameNotes: (names) => void nameNotes.push(...names),
      addPlanExclusion: (fn) => void planExclusions.push(fn),
      addTransferGuard: (fn) => void transferGuards.push(fn),
      addWriteHold: writeHolds.add,
      addSaveMerge: saveMerges.add,
      addCompanions: companions.add,
      areaFiles: {
        dir: (project, area) => notes.writableDir(project, area),
        exists: async (project, area, file) => noteFiles(await notes.writableDir(project, area)).exists(file),
        read: (project, area, file) => notes.read(project, file, area),
        write: (project, area, file, content, baseHash) => notes.write(project, file, content, baseHash, area),
        create: async (project, area, file, content) => void (await notes.create(project, file, { dir: false, content }, area)),
        place: async (project, area, file, source) => {
          const target = await noteFiles(await notes.writableDir(project, area)).placeFor(file);
          await movePath(source, target);
          notes.imported(project, [{ path: file, dir: false }], area);
        },
        folderGone: missing.isGone,
      },
      commonProject: () => common.project(),
    },
    routes: [
      noteRoutes({
        projectParam: deps.projects.param, chatParam: chat.chatParam, dirs, notes, missing, transfer, areaMove, importNotes, common, hiddenUnavailable, ai,
        chat: createNoteChat({ notes, chat }),
        uploads: deps.attachments.uploads,
        heldReason: async (project, area, file) => (writeHolds.any() ? writeHolds.reasonFor(path.join(await notes.writableDir(project, area), file)) : null),
      }),
    ],
    aiTools: [openNoteToolGroup(toolDeps), projectNoteDirToolGroup(toolDeps), moveNoteToolGroup(toolDeps), writeProjectNoteToolGroup({ ...toolDeps, notes })],
    pages: { [OFFICE_FRAME_PATH]: officeFramePage },
    start: () => {
      void common.sync();
      missingWatch.start();
    },
    stop: () => {
      missingWatch.stop();
      stopDirChanges();
      notes.close();
    },
  };
}
