// ノートの機能がほかの機能に出す API と、受け取るもの（作るのは index.ts の createNotes）
import type { Project } from "@shared/projects/types";
import type { Actor } from "@shared/foundation/actors";
import type { NoteRef } from "@shared/notes/types";
import type { NoteArea } from "@shared/notes/areas";
import type { FileContent, SavedFile } from "@shared/foundation/fileTypes";
import type { AiApi } from "@/features/ai/core/index";
import type { AttachmentsApi } from "@/features/attachments/core/index";
import type { ChatApi } from "@/features/chat/core/index";
import type { ProjectsApi } from "@/features/projects/core/index";
import type { SettingsApi } from "@/features/settings/core/index";
import type { StorageApi } from "@/features/storage/core/index";
import type { TrashApi } from "@/features/trash/core/index";
import type { WorkplaceMoveApi } from "@/features/workplaceMove/core/index";
import type { RemoteImagesApi } from "@/features/remoteImages/core/index";
import type { GuardApi } from "@/features/guard/core/index";
import type { NoteCreated, NoteMoved, NoteMovedAcross, NoteTrashed } from "./noteEvents";
import type { NoteTransferGuard } from "./noteTransfer";
import type { NoteRelocator } from "./noteRelocate";
import type { NoteWriteHold } from "./noteWriteHold";
import type { NoteSaveMerge } from "./noteSaveMerge";
import type { NoteCompanionSource } from "./noteCompanions";
import type { FixedFolder, NoteFolderHold, NoteNameNote } from "./fixedFolders";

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
   * by は作る・動かす知らせに添える人か AI か（上の機能の中だけの操作なら省く）。ゴミ箱へ入れるのが人なら、ノートのチャットの作業場所を移す予約を先に取りやめる（ほかは、予約のあるチャットを残す）
   */
  files: {
    create(project: Project, file: string, kind: { dir: boolean; content?: string }, by?: Actor | null): Promise<NoteRef>;
    move(project: Project, from: string, to: string, by?: Actor | null): Promise<NoteRef>;
    trash(project: Project, file: string, by?: Actor): Promise<string>;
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
  /**
   * 置き場の形をまだそろえていないプロジェクトを答えるものを足す（pending の間は、守るフォルダが消えたとはみなさない。refusalOf が理由を返すと、
   * 名前の変更・移動・ゴミ箱を断る。読む・書く・作るは止めない）
   */
  addFolderHold(hold: NoteFolderHold): void;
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
  /** 使用容量の登録先 */
  storage: StorageApi;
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
