// プロジェクトのノート（保存先はプロジェクトの外。場所は noteDir.ts）。パスはノートのフォルダからの相対で受け、フォルダの外を指さないか必ず確かめる
// （ファイルの操作はエディタのファイルと同じ土台の folderFiles）。作った・動かした・ゴミ箱へ入れたら onCreated・onMoved・onTrashed で知らせる（ノートのチャット・DB の手順ノート・タスク候補）。
// 置き場（area）が ai_hidden なら AI に見せないノートのフォルダを使う（使えなければ 409）。AI に見せないノートにはノートのチャット・手順ノート・外の画像の許可が
// 付かないので、作っても動かしても onCreated・onMoved を出さない（同じパスのふつうのノートのつながりを付け替えないように）
import fs from "node:fs/promises";
import path from "node:path";
import type { Actor } from "@shared/foundation/actors";
import type { FileContent, SavedFile } from "@shared/foundation/fileTypes";
import type { AiHiddenNotesUnavailable, NoteList, NoteSearchResult, NoteRef } from "@shared/notes/types";
import { areaField, type NoteArea } from "@shared/notes/areas";
import type { Project } from "@shared/projects/types";
import type { BusEvent } from "@shared/foundation/contract";
import type { NoteMovedEvent } from "@shared/notes/events";
import type { TrashApi } from "@/features/trash/core/index";
import type { ProjectStore } from "@/features/projects/core/index";
import { Conflict, NotFound } from "@/foundation/core/errors";
import { folderFiles, type FolderFiles } from "@/foundation/core/files/folderFiles";
import { isDirectory } from "@/foundation/core/system/paths";
import type { NoteDirs } from "./noteDir";
import type { NoteCreated, NoteMoved, NoteMovedAcross, NoteTrashed } from "./noteEvents";
import { readNoteEntries } from "./noteEntries";
import { noteSearchSources, searchNoteTexts } from "./noteSearch";
import { NoteWatcher } from "./noteWatcher";
import type { NoteSaveConflict } from "./noteSaveMerge";
import { createNoteCompanions, type NoteCompanions } from "./noteCompanions";
import { MAX_NOTE_ASSET_BYTES } from "@shared/notes/fileKinds";
import { attachImage } from "./attachImage";
import { createFixedFolders, type FixedFolders } from "./fixedFolders";
import type { MissingFolders } from "./missingFolders";

/** ノートのフォルダの中のファイルの操作（「.」で始まる名前は読むだけ。Finder から入れる noteImport.ts も同じ守りで置く） */
export const noteFiles = (dir: string): FolderFiles => folderFiles(dir, { outsideMessage: "ノートのフォルダの外のファイルです", maxAssetBytes: MAX_NOTE_ASSET_BYTES, rejectDotNames: true });

interface NoteServiceOptions {
  dirs: NoteDirs;
  projects: Pick<ProjectStore, "get" | "list">;
  publish: (e: BusEvent) => void;
  /** Kickoff のゴミ箱（ノートを「ゴミ箱に入れる」と 3 日取っておき、元に戻せる） */
  trashBin: Pick<TrashApi, "putPath" | "putCopy">;
  /** AI に見せないノートを使えない理由（使えるなら null。aiHiddenNotes.ts） */
  hiddenUnavailable(): AiHiddenNotesUnavailable | null;
  /** 保存が指紋で断られたときに当て直した中身（当て直せなければ null = 409。noteSaveMerge.ts） */
  mergeOnConflict?(e: NoteSaveConflict): string | null;
  /** ノートと組のファイル（会議の録音の音声。動かす・ゴミ箱に入れるときに一緒にする。省けば組はない） */
  companions?: NoteCompanions;
  /** 守るフォルダ（名前の変更・移動・ゴミ箱を断る。省けば守るフォルダはない） */
  fixed?: FixedFolders;
  /** 見つからない守るフォルダ（省けば知らせない） */
  missing?: Pick<MissingFolders, "list">;
}

/** ノートをゴミ箱へ入れる関数（入れたゴミ箱の ID を返す） */
export type NoteTrash = NoteService["trash"];

export class NoteService {
  private readonly created: ((e: NoteCreated) => void)[] = [];
  private readonly moved: ((e: NoteMoved) => void)[] = [];
  private readonly trashed: ((e: NoteTrashed) => void)[] = [];
  private readonly movedAcross: ((e: NoteMovedAcross) => void)[] = [];
  // Kickoff の外（Finder・ほかのアプリ）での変更も知らせる見張り（置き場ごと。消したプロジェクトのものは、次に変わったときにやめる）
  private readonly watchers: Record<NoteArea, NoteWatcher> = { notes: this.watcherOf("notes"), ai_hidden: this.watcherOf("ai_hidden") };
  private readonly companions: NoteCompanions;
  private readonly fixed: FixedFolders;
  constructor(private readonly opts: NoteServiceOptions) {
    this.companions = opts.companions ?? createNoteCompanions();
    this.fixed = opts.fixed ?? createFixedFolders({ dirOf: (project, area) => this.peekDirOf(project, area) });
  }

  /** 見張りをすべてやめる（コアを止めるとき） */
  close(): void {
    for (const watcher of Object.values(this.watchers)) watcher.close();
  }

  /** ノート・フォルダを作った・外から入れたときに呼ぶ（登録の順に。知らせの notes より前） */
  onCreated(fn: (e: NoteCreated) => void): void {
    this.created.push(fn);
  }

  /** ノートを動かしたときに呼ぶ（登録の順に。知らせの notes より前） */
  onMoved(fn: (e: NoteMoved) => void): void {
    this.moved.push(fn);
  }

  /** ほかのプロジェクトへ動かしたとき（ノートの外の画像の許可を付け替える。ノートのチャットは noteTransfer.ts が移す） */
  onMovedAcross(fn: (e: NoteMovedAcross) => void): void {
    this.movedAcross.push(fn);
  }

  /** ノートをゴミ箱へ入れたときに呼ぶ */
  onTrashed(fn: (e: NoteTrashed) => void): void {
    this.trashed.push(fn);
  }

  /** 外での変更も知らせの notes で知らせるよう、ノートのフォルダを見張る（一覧を読まずにフォルダの変化を知りたい上の機能。フォルダがまだなければ、読まれたときに始める） */
  watch(project: Project): void {
    this.watchers.notes.watch(project.id, this.peekDirOf(project, "notes"));
  }

  /** フォルダとファイルの一覧（リンクは除く。隠しファイルは hidden のときだけ。フォルダがまだなければ空） */
  async list(project: Project, area: NoteArea = "notes", opts: { hidden?: boolean } = {}): Promise<NoteList> {
    const list = await this.listIn(project.id, area, this.dirFor(project, area, false), opts.hidden ?? false);
    return { ...list, missing: (await this.opts.missing?.list(project, area)) ?? [] };
  }

  /** 決めたフォルダの一覧（使えるかの確かめは呼ぶ側） */
  private async listIn(projectId: number, area: NoteArea, dir: string, hidden = false): Promise<Omit<NoteList, "missing">> {
    const exists = await isDirectory(dir);
    // 一覧を見ている間は、外での変更も知らせる（フォルダが変わったら見張り直す）
    if (exists) this.watchers[area].watch(projectId, dir);
    const read = exists ? await readNoteEntries(dir, { hidden }) : { entries: [], truncated: false };
    return { dir, exists, ...read, fixed: this.fixed.listOf(area) };
  }

  /** ノートの中の文を探す（⌘K の「ノート内の文言」。探す所は noteSearchSources。人の画面だけが使う関数で、AI には渡さない） */
  async search(query: string): Promise<NoteSearchResult> {
    const places = { dirOf: (project: Project, area: NoteArea) => this.peekDirOf(project, area), list: (projectId: number, area: NoteArea, dir: string) => this.listIn(projectId, area, dir) };
    return searchNoteTexts(await noteSearchSources({ projects: this.opts.projects.list(), hidden: this.opts.hiddenUnavailable() === null, ...places }), query);
  }

  /** ノートの中身（なければ 404） */
  async read(project: Project, file: string, area: NoteArea = "notes"): Promise<FileContent> {
    const dir = await this.existingDir(project, false, area);
    this.watchers[area].watch(project.id, dir);
    return noteFiles(dir).read(file);
  }

  /** ノートのフォルダのファイルの中身そのもの（HTML のノートが相対パスで読む CSS・画像など。なければ 404・大きすぎれば 400） */
  async asset(project: Project, file: string, area: NoteArea = "notes"): Promise<Buffer> {
    // リンクをたどった先も、置き場のフォルダの中だけにする
    return noteFiles(await this.existingDir(project, false, area)).asset(file);
  }

  /** 画面がそのまま表示するファイル（画像・PDF・動画・音声）の実体と大きさ（上限なし。隠しファイルも読める。なければ・フォルダなら 404） */
  async rawFile(project: Project, file: string, area: NoteArea = "notes"): Promise<{ path: string; size: number }> {
    return noteFiles(await this.existingDir(project, false, area)).rawFile(file);
  }

  /** ノートを保存する（開いたときの指紋 baseHash といまの中身が違えば 409。null なら上書き。隠しファイルは見るだけなので 400） */
  async write(project: Project, file: string, content: string, baseHash: string | null, area: NoteArea = "notes"): Promise<SavedFile> {
    const files = noteFiles(await this.existingDir(project, true, area));
    const saved = await files.write(file, content, baseHash).catch(async (e: unknown) => {
      // 上の機能が中身を当て直せるなら（会議の録音の後からの書き込みと ⌘S が重なった）、いまの指紋で書き直す（409 にしない）
      const merged = e instanceof Conflict && baseHash !== null ? (this.opts.mergeOnConflict?.({ project, area, path: file, content, baseHash }) ?? null) : null;
      if (merged === null) throw e;
      return files.write(file, merged, (await files.read(file)).hash);
    });
    this.changed(project, file, {}, area);
    return saved;
  }

  /**
   * バイナリのファイル（Excel）を保存する（指紋が違えば 409・隠しファイルは 400 は write と同じ）。書く前に元の写しを Kickoff のゴミ箱に控え、控えられなければ書かない
   * （中で直した保存で、読めなかった部品が消えても戻せるように。AI に見せないノートは AI に渡さない置き場へ）。元のファイルの場所は変えない
   */
  async writeBinary(project: Project, file: string, data: Uint8Array, baseHash: string | null, area: NoteArea = "notes"): Promise<SavedFile> {
    const kind = area === "ai_hidden" ? "ai_hidden_note" : "file";
    const backup = (real: string) => this.opts.trashBin.putCopy(real, { projectId: project.id, kind, label: `${path.basename(file)}（保存する前の控え）`, details: { note: file } });
    const saved = await noteFiles(await this.existingDir(project, true, area)).write(file, data, baseHash, { beforeWrite: backup });
    this.changed(project, file, {}, area);
    return saved;
  }

  async attachImage(project: Project, note: string, file: unknown, area: NoteArea = "notes"): Promise<NoteRef> {
    const files = noteFiles(await this.existingDir(project, true, area));
    const path = await attachImage(files, note, file);
    this.imported(project, [{ path, dir: false }], area, "user");
    return { path };
  }

  /** 新しいノート・フォルダを作る（同じ名前があれば 409。途中のフォルダも作る。いまある途中のフォルダのリンクが外を指せば 400。by は知らせに添える人か AI か） */
  async create(project: Project, file: string, kind: { dir: boolean; content?: string }, area: NoteArea = "notes", by: Actor | null = null): Promise<NoteRef> {
    await (await this.targetFiles(project, file, area)).create(file, kind);
    if (area === "notes") for (const fn of this.created) fn({ project_id: project.id, path: file, dir: kind.dir, by });
    this.changed(project, file, {}, area);
    return { path: file };
  }

  /** 名前を変える・ほかのフォルダへ動かす（行き先に同じ名前があれば 409。by は知らせに添える人か AI か）。返すのは、ディスクの名前に直したパス */
  async move(project: Project, from: string, target: string, area: NoteArea = "notes", by: Actor | null = null): Promise<NoteRef> {
    const files = await this.movableFiles(project, from, area);
    this.refuseTarget(project, target, area);
    const to = await this.companions.moveWith(files, files, { project, area, path: from }, { project, area, path: target });
    // ノートのチャット・DB の接続の手順ノートも新しい名前へ付け替える（フォルダなら中のノートのものも）
    if (area === "notes") for (const fn of this.moved) fn({ project_id: project.id, from, to, by });
    this.changed(project, to, { moved: { from, to, to_project_id: project.id } }, area);
    return { path: to };
  }

  /**
   * ほかのプロジェクト（共通のノートを含む）のノートのフォルダへ動かす（行き先に同じ名前があれば 409）。ノートのチャットの付け替えは呼ぶ側
   * （noteTransfer.ts。チャットもプロジェクトを移す）。DB の接続の手順ノートは元のプロジェクトの接続なので onMoved で付いていかせない。返すのは move と同じ
   */
  async moveAcross(source: Project, from: string, target: Project, given: string, by: Actor | null = null): Promise<string> {
    const files = await this.movableFiles(source, from, "notes");
    const to = await this.companions.moveWith(files, await this.targetFiles(target, given, "notes"), { project: source, area: "notes", path: from }, { project: target, area: "notes", path: given });
    for (const fn of this.movedAcross) fn({ project_id: source.id, from, to_project_id: target.id, to, by });
    this.changed(source, null, { moved: { from, to, to_project_id: target.id } });
    this.changed(target, to);
    return to;
  }

  /**
   * 同じプロジェクトの中で、置き場をまたいで動かす（ふつうのノート ⇔ AI に見せないノート。行き先に同じ名前があれば 409）。
   * ノートのチャット・外の画像の許可の扱いは呼ぶ側（noteAreaMove.ts）。onMoved は出さない（同じパスのつながりを行き先の置き場へ付け替えないため）。返すのは move と同じ
   */
  async moveBetweenAreas(project: Project, from: string, fromArea: NoteArea, given: string, toArea: NoteArea): Promise<string> {
    const files = await this.movableFiles(project, from, fromArea);
    const to = await this.companions.moveWith(files, await this.targetFiles(project, given, toArea), { project, area: fromArea, path: from }, { project, area: toArea, path: given });
    this.changed(project, null, { moved: { from, to, to_project_id: project.id, to_area: toArea } }, fromArea);
    this.changed(project, to, {}, toArea);
    return to;
  }

  /** 外から入れる置き場のフォルダ（書く前なのでフォルダ名を決めて作る。AI に見せないノートを使えなければ 409）。入れたら imported で知らせる（noteImport.ts） */
  async writableDir(project: Project, area: NoteArea = "notes"): Promise<string> {
    const dir = this.dirFor(project, area, true);
    await fs.mkdir(dir, { recursive: true });
    return dir;
  }

  /** 外から入れた（items は入れたもの。知らせの path は 1 つならそのパス、いくつもなら null。by は知らせに添える人か AI か） */
  imported(project: Project, items: readonly { path: string; dir: boolean }[], area: NoteArea = "notes", by: Actor | null = null): void {
    if (area === "notes") for (const item of items) for (const fn of this.created) fn({ project_id: project.id, path: item.path, dir: item.dir, by });
    this.changed(project, items.length === 1 ? (items[0]?.path ?? null) : null, {}, area);
  }

  /** Kickoff のゴミ箱へ入れる（3 日は元に戻せる）。入れたゴミ箱の ID を返す（画面の「元に戻す」） */
  async trash(project: Project, file: string, area: NoteArea = "notes"): Promise<string> {
    const files = await this.movableFiles(project, file, area);
    // 組のファイル（会議の録音の音声）も同じ行に入れる（戻すと一緒に戻る）
    const companions = await this.companions.trashPaths(files, { project, area, path: file });
    if (area === "ai_hidden") {
      // AI に読ませない別の置き場へ（種類 ai_hidden_note の置き場。notes の index.ts が登録する）。ノートのチャットなどはないので onTrashed を出さない
      const hidden = await files.trash(file, (target) => this.opts.trashBin.putPath(target, { projectId: project.id, kind: "ai_hidden_note", details: { note: file }, companions }));
      this.companions.trashed({ project, area, path: file });
      this.changed(project, null, { trashed: file }, area);
      return hidden.id;
    }
    const item = await files.trash(file, (target) => this.opts.trashBin.putPath(target, { projectId: project.id, details: { note: file }, companions }));
    this.companions.trashed({ project, area, path: file });
    // ノートのチャットもノートと一緒にゴミ箱へ（一覧には 1 行。戻すと一緒に戻り、3 日たてば一緒に消える。作業中のものはそのまま）
    for (const fn of this.trashed) fn({ project_id: project.id, path: file, trash_id: item.id });
    this.changed(project, null, { trashed: file });
    return item.id;
  }

  /** 置き場のフォルダ（write なら書く前なのでフォルダ名を決めて覚える）。AI に見せないノートを使えなければ 409 */
  private dirFor(project: Project, area: NoteArea, write: boolean): string {
    const unavailable = area === "ai_hidden" ? this.opts.hiddenUnavailable() : null;
    if (unavailable) throw new Conflict(unavailable.message);
    if (!write) return this.peekDirOf(project, area);
    return area === "notes" ? this.opts.dirs.ensureNoteDir(project) : this.opts.dirs.ensureHiddenDir(project);
  }

  /** 置き場のフォルダ（読むだけ。AI に見せないノートを使えるかは確かめない） */
  private peekDirOf(project: Project, area: NoteArea): string {
    return area === "notes" ? this.opts.dirs.dirOf(project) : this.opts.dirs.hiddenDirOf(project);
  }

  /** 置き場のフォルダ（なければ 404） */
  private async existingDir(project: Project, write = false, area: NoteArea = "notes"): Promise<string> {
    const dir = this.dirFor(project, area, write);
    if (!(await isDirectory(dir))) throw new NotFound("ノートのフォルダがありません");
    return dir;
  }

  /** 名前を変える・動かす・ゴミ箱へ入れるときの置き場（守るフォルダなら、ファイルに触る前に 409。どの入口からの操作もここを通る。操作の前に作業場所を移す予約を取りやめる呼ぶ側は、断られるかを先に確かめるのにも使う） */
  async movableFiles(project: Project, file: string, area: NoteArea): Promise<FolderFiles> {
    const dir = await this.existingDir(project, true, area);
    const refusal = await this.fixed.refusalOf(project, area, file);
    if (refusal !== null) throw new Conflict(refusal);
    return noteFiles(dir);
  }

  /** 作る・動かす・外から入れる行き先を、登録した守りが断るなら、ファイルに触る前に 409 */
  refuseTarget(project: Project, file: string, area: NoteArea): void {
    const refusal = this.fixed.refusalOfTarget(project, area, file);
    if (refusal !== null) throw new Conflict(refusal);
  }

  /** 作る・入れる先の置き場（まだなければ、フォルダ名を決めて作る） */
  private async targetFiles(project: Project, file: string, area: NoteArea): Promise<FolderFiles> {
    this.refuseTarget(project, file, area);
    return noteFiles(await this.writableDir(project, area));
  }

  /** 置き場ごとの見張り（変わったら、その置き場の知らせを出す） */
  private watcherOf(area: NoteArea): NoteWatcher {
    const watcher: NoteWatcher = new NoteWatcher((projectId, file) => {
      if (!this.opts.projects.get(projectId)) watcher.stop(projectId);
      else this.opts.publish({ type: "notes", project_id: projectId, path: file, ...areaField(area) });
    });
    return watcher;
  }

  /** 知らせる（動かした・ゴミ箱に入れたときは、その中身も付ける。画面が開いているノート・書きかけを付け替える・片付けるため） */
  private changed(project: Project, file: string | null, detail: { moved?: NoteMovedEvent; trashed?: string } = {}, area: NoteArea = "notes") {
    this.opts.publish({ type: "notes", project_id: project.id, path: file, ...detail, ...areaField(area) });
  }
}
