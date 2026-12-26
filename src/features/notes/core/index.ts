// ノートの機能のコアの入口（ほかの機能はここだけを読む）
import path from "node:path";
import type { CoreFeature } from "@/foundation/core/feature";
import { framePage, inlineScriptHash } from "@/foundation/core/http/framePage";
import type { Kernel } from "@/foundation/core/kernel";
import { isInside, isInsideAnyLoose, realPathLoose } from "@/foundation/core/system/paths";
import { firstAnswer } from "@shared/foundation/firstAnswer";
import { areaField } from "@shared/notes/areas";
import { movePath } from "@/foundation/core/files/folderFiles";
import { PROJECT_TRASH_AI_HIDDEN, PROJECT_TRASH_AI_HIDDEN_KEY } from "@shared/notes/areas";
import { renderFrameCsp } from "@shared/foundation/renderFrame";
import { OFFICE_FRAME_HTML, OFFICE_FRAME_PATH, OFFICE_FRAME_SCRIPT } from "@shared/notes/officeFrame";
import type { NotesApi, NotesDeps } from "./api";
import { createCommonNotes } from "./commonNotes";
import { areaDirDecided, createNoteDirs } from "./noteDir";
import { AI_HIDDEN_ATTACH_DENIED, AI_HIDDEN_TRASH_FOLDER, aiHiddenDirs, aiHiddenUnavailable, purgeAiHiddenOf } from "./aiHiddenNotes";
import { followNoteDirChanges } from "./noteDirChanges";
import { NoteService, noteFiles, type NoteTrash } from "./service";
import { createNoteAi } from "./noteAi";
import { createNoteChat } from "./noteChat";
import { createNoteTransfer, type NoteTransferGuard } from "./noteTransfer";
import { createNoteAreaMove } from "./noteAreaMove";
import { createNoteImport } from "./noteImport";
import { createNoteRelocation } from "./noteRelocate";
import { createNoteWriteHolds, heldNoteRuleSource } from "./noteWriteHold";
import { createNoteSaveMerges } from "./noteSaveMerge";
import { createNoteCompanions } from "./noteCompanions";
import { createMissingFolderStore } from "./db/missingFolders";
import { createMissingFolders, watchMissingFolders } from "./missingFolders";
import { createFixedFolders, type NoteNameNote } from "./fixedFolders";
import { noteRoutes } from "./routes/notes";
import { moveNoteToolGroup, openNoteToolGroup, projectNoteDirToolGroup } from "./tools";
import { writeProjectNoteToolGroup } from "./projectNoteWrite";
import { noteTurnParts } from "./turnParts";
import { noteStorageSource } from "./storageSource";

export type { NotesApi } from "./api";
export type { NoteSaveConflict } from "./noteSaveMerge";
export type { NoteCompanionSource, NoteFollowMoved } from "./noteCompanions";
export type { FixedFolder, NoteFolderHold } from "./fixedFolders";

/** Word・PowerPoint を描く閉じた枠のページ（認証の外。中のスクリプトだけを、その文字の SHA-256 で許す。@shared/notes/officeFrame.ts） */
const officeFramePage = framePage(renderFrameCsp(inlineScriptHash(OFFICE_FRAME_SCRIPT)), OFFICE_FRAME_HTML);

/** プロジェクトのノートのフォルダ名（重なれば「名前-2」。新しいプロジェクトのダイアログの「ノートの保存先」で projects が使う） */
export { projectNoteFolder } from "@shared/notes/names";

// フォルダの引っ越し（features/folderMove）だけが使う。引っ越しのプログラムと一緒に消す
export { areaDirDecided, createNoteDirs } from "./noteDir";
export { AI_HIDDEN_TRASH_FOLDER } from "./aiHiddenNotes";
export { dismissMissingFolder } from "./folderMove";

/** プロジェクトのノート（保存先はプロジェクトの外。外での変更の見張りは止めるときに閉じる） */
export function createNotes(k: Kernel, deps: NotesDeps, env: { defaultDir: string }): CoreFeature<NotesApi> {
  const { bus } = k;
  const { trash, chat } = deps;
  const projects = deps.projects.store;
  const publish = (e: Parameters<typeof bus.publish>[0]) => bus.publish(e);
  const dirs = createNoteDirs({ projects, notesDir: () => k.settings.get().notes_dir, defaultDir: env.defaultDir, dataDir: k.paths.dataDir });
  deps.storage.register(noteStorageSource({ projects, dirs }));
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
  // 守るフォルダが Kickoff の外で消えたら知らせる（場所をまだ決めていない・使えない・形をまだそろえていない置き場は見ない）
  const missing = createMissingFolders({
    store: createMissingFolderStore(k.db),
    fixed,
    dirOf: (project, area) => (fixed.pending(project) || !areaDirDecided(project, area) || (area === "ai_hidden" && hiddenUnavailable() !== null) ? null : area === "notes" ? dirs.dirOf(project) : dirs.hiddenDirOf(project)),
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
  chat.addTurnContributor(noteTurnParts({ dirOf: dirs.ensureNoteDir, peekDirsOf: dirs.dirsOf, projects: () => projects.list(), commonProject: common.project, hiddenDirs, fixedPathsIn: (dir) => fixed.pathsIn(dir, "notes"), names: (project) => ({ fixed: fixed.names(), others: nameNotes, pending: fixed.pending(project) }), publish }));
  // 欄の間で動かす（ノートのチャットごと）。同じプロジェクトの中ならふつうの移動。動かせないもの（上の機能が登録する）は、ファイルに触る前に断る
  const transferGuards: NoteTransferGuard[] = [];
  const refusalOf: NoteTransferGuard = (source, from, target) => firstAnswer(transferGuards, (guard) => guard(source, from, target));
  const transfer = createNoteTransfer({ notes, store: chat.store, occupiedBy: (chatId) => chat.runner.occupiedBy(chatId), withIdleChats: chat.runner.withIdleChats, clearReservations: chat.noteChats.clearReservations, requireNoReservation: chat.runner.requireNoReservation, moveChats: deps.workplaceMove.moveToProject, common, refusalOf });
  // 人がゴミ箱へ入れる: 作業場所を移す予約のあるノートのチャットも一緒に入るように、先に予約を取りやめる（AI に見せないノートは、ノートのチャットを持たない）
  const trashByUser: NoteTrash = async (project, file, area = "notes") => {
    if (area !== "ai_hidden") {
      // 守りが断るなら、予約だけが消えないように、取りやめる前に断る
      await notes.movableFiles(project, file, area);
      await chat.noteChats.clearReservations(project.id, file);
    }
    return notes.trash(project, file, area);
  };
  // 同じプロジェクトの中で置き場をまたぐ（AI に見せないノートへ入れるときは、ノートのチャットをノートから外す）
  const areaMove = createNoteAreaMove({ notes, store: chat.store, occupiedBy: (chatId) => chat.runner.occupiedBy(chatId), noteChats: chat.noteChats, forgetImages: (projectId, path) => void deps.remoteImages.noteTrashed(projectId, path) });
  // Finder から入れる（ノートのフォルダ（どのプロジェクトのも）と AI に見せないノートの場所の中のものは、一覧の中で動かしてもらう）
  const importNotes = createNoteImport({
    notes,
    trashByUser,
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
        trash: (project, file, by) => (by === "user" ? trashByUser(project, file) : notes.trash(project, file)),
        watch: (project) => notes.watch(project),
        ensureFolder: (project, folder, recreate) => missing.ensure(project, "notes", folder, recreate),
      },
      hiddenDirs,
      addRelocator: (fn) => relocation.add(fn),
      addFixedFolder: fixed.add,
      addFolderHold: fixed.addHold,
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
        projectParam: deps.projects.param, chatParam: chat.chatParam, dirs, notes, missing, trashByUser, transfer, areaMove, importNotes, common, hiddenUnavailable, ai,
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
