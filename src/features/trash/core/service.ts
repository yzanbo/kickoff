import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { errorMessage } from "@shared/foundation/errors";
import { TRASH_KEEP_MS, type FileTrashDetails, type SessionTrashDetails, type TrashKind, type TrashPurgeResult, type TrashRestoreResult, type WorktreeTrashDetails } from "@shared/trash/types";
import type { Measuring } from "@/features/storage/core/index";
import type { NewTrashItem, StoredTrashItem, TrashChats, TrashStore } from "@/features/trash/core/db/trash";
import { systemClock, type Clock } from "@/foundation/core/clock";
import { Conflict, NotFound } from "@/foundation/core/errors";
import type { RestoreContext, RestoreLeftover } from "@/foundation/core/feature";
import { createPoller, type Poller } from "@/foundation/core/watch/poller";
import type { PurgeContext, PurgeOutcome, TrashKindDef, TrashKindHandler } from "./kinds";
import { TrashPurger, type PurgeAllResult } from "./purger";
import { move } from "./trashFiles";
import { restoreStored } from "./restoreFiles";
import { runAgainAfter } from "./runAgainAfter";
import { readInbox } from "./inbox";
import { createRepairSources, repairTrash } from "./afterRestore";
import { hold, measureLater, moveCompanions, moveTogether, storedParts, type StoredParts } from "./holder";

/** 片付け（期限の来たものを本当に消す・AI が kickoff-trash で入れたものを覚える）を流す間隔 */
const SWEEP_INTERVAL_MS = 60 * 60 * 1000;

export interface TrashServiceDeps {
  items: TrashStore;
  /** 置き場（データのフォルダの trash/） */
  dir: string;
  /** いまの時刻（テストで差し替える） */
  now?: () => number;
  /** 片付けの間隔を数える時計（省けば本物の時計） */
  clock?: Clock;
  onPurged?: () => void;
}

/**
 * Kickoff のゴミ箱。消したものを置き場（データのフォルダの trash/<id>/item/<名前>。置き場を登録した種類はそのフォルダ）に移して 3 日取っておき、
 * 元の場所に戻せる。期限の来たものは、起動したときと 1 時間ごとの片付けで本当に消す（閉じていた間の分は次の起動で。利用者は待たずに完全に消すこともできる `purgeNow`）。容量の上限は持たない（3 日で必ず消えるため）。
 * AI の kickoff-trash は自分で置き場にフォルダ（<id>/origin・chat・at と item/）を作るので、片付け・一覧を読むときに覚え書き（表）へ取り込む
 * （出すのは消したチャットのプロジェクトのゴミ箱。チャットが分からなければ元の場所を含むプロジェクト）
 */
export class TrashService {
  private readonly handlers = new Map<TrashKind, TrashKindHandler>();
  /** 種類ごとの置き場（登録がなければ deps.dir） */
  private readonly places = new Map<TrashKind, string>();
  /** 起動したときと 1 時間ごとの片付け */
  private readonly poller: Poller;
  private readonly purger: TrashPurger;

  constructor(private readonly deps: TrashServiceDeps) {
    this.poller = createPoller({ intervalMs: SWEEP_INTERVAL_MS, runAtStart: true, run: () => this.sweep(), clock: deps.clock ?? systemClock });
    this.purger = new TrashPurger({ items: deps.items, handlerOf: (kind) => this.handlers.get(kind), placeOf: (item) => this.placeOf(item), now: () => this.stamp(), onPurged: deps.onPurged });
  }

  /** 覚え書きの店（chat がチャットの行の中身を書く）と置き場 */
  get items(): TrashStore { return this.deps.items; }
  get dir(): string { return this.deps.dir; }

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  /** 片付けのたびに一緒に流すもの（Kickoff が作ったセッションのうち、使われなくなったものの会話記録をゴミ箱へ入れるなど） */
  private readonly sweepSteps: (() => Promise<unknown>)[] = [];
  /** 元の場所からプロジェクトを引く関数（本体・ノートのフォルダ。足した順に聞き、最初の答え）と、AI の kickoff-trash で入れたものを取り込んだあとに呼ぶもの（ノートのチャットも一緒に入れる）。上の機能が登録する */
  private readonly originResolvers: ((origin: string) => number | null)[] = [];
  private readonly importHooks: ((item: StoredTrashItem) => void)[] = [];

  /** 元の場所を含むプロジェクト（AI の kickoff-trash で入れたもののうち、消したチャットが分からないものを出すゴミ箱。なければ null） */
  projectOf(origin: string): number | null {
    return this.originResolvers.reduce<number | null>((found, resolve) => found ?? resolve(origin), null);
  }

  /** 元の場所からプロジェクトを引く関数・取り込んだあとに呼ぶもの・片付け（起動したとき・1 時間ごと）に一緒に流すもの（失敗しても片付けは止めない）を足す */
  addOriginResolver(resolve: (origin: string) => number | null): void {
    this.originResolvers.push(resolve);
  }
  addImportHook(hook: (item: StoredTrashItem) => void): void {
    this.importHooks.push(hook);
  }
  addSweepStep(step: () => Promise<unknown>): void {
    this.sweepSteps.push(step);
  }

  /** 控えに戻したあとの直し（afterRestore.ts）のために、上の機能が登録するもの */
  readonly repairSources = createRepairSources();
  /** 控えに戻したあとの直しが済んでいない間は、片付けも取り込みも止める（覚え書きが前に戻っていて、残すものまで消すため） */
  private held = false;
  holdSweep(): void {
    this.held = true;
  }
  /** 控えに戻したあとの直し（afterRestore.ts）。投げたら、次の起動で直し終えるまで片付けを止めたままにする */
  async repairAfterRestore(ctx: RestoreContext): Promise<RestoreLeftover[]> {
    this.held = true;
    const left = await repairTrash({ items: this.deps.items, dir: this.deps.dir, otherDirs: this.dirs().slice(1), sources: this.repairSources, placeOf: (item) => this.placeOf(item), handlerOf: (kind) => this.handlers.get(kind) }, ctx);
    this.held = false;
    // 控えのあとに AI が入れたものは、入れた時刻のファイルから取り込むので、日数はそのあとで数え直す
    await this.importInbox();
    this.deps.items.restartPeriods(new Date(ctx.decidedAt).toISOString());
    return left;
  }

  /** 種類ごとの扱いと置き場を登録する（チャット・プロジェクト・AI に見せないノートなど。trash は種類の中身を知らない） */
  registerKind({ kind, dir, ...handler }: TrashKindDef): void {
    this.handlers.set(kind, handler);
    if (dir) this.places.set(kind, dir);
  }

  /** 種類の中身を置くフォルダ */
  dirOf(kind: TrashKind): string {
    return this.places.get(kind) ?? this.deps.dir;
  }

  /** 中身を置くフォルダの全部（件ごとに差し替えた置き場は除く） */
  dirs = (): string[] => [this.deps.dir, ...this.places.values()];
  /** ゴミ箱の行ごとの、一緒に入れたチャットの記録の大きさ（chat の登録がなければ空） */
  recordBytes = async (m: Measuring): Promise<ReadonlyMap<string, number>> => (await this.chats?.recordBytes(m)) ?? new Map();
  /** まとめて消す間、チャットごとの重い片付けをためる */
  holdChatCleanup = (): (() => Promise<void>) => this.chats?.holdCleanup() ?? (async () => {});

  /** チャットを読む API（chat が useChats で登録する。登録するまでは、AI の kickoff-trash で入れたもののチャットは分からない扱い） */
  private chats: TrashChats | null = null;
  useChats(chats: TrashChats): void {
    this.chats = chats;
    this.deps.items.useChatTitles(chats.titlesOf);
  }
  /** 完全に消すと一緒に消える、先に別の行に入れたチャットの数（TrashItem.nested_chats） */
  nestedChats(item: StoredTrashItem): number {
    return item.kind === "project" ? 0 : (this.chats?.nestedItems(item.id).length ?? 0);
  }
  /** 完全に消すと一緒に消える、先に別に入れた行（プロジェクトは、そのプロジェクトのほかの行の全部） */
  purgedAlong(item: StoredTrashItem): StoredTrashItem[] {
    if (item.kind !== "project") return [...new Set(this.chats?.nestedItems(item.id))].flatMap((id) => this.deps.items.get(id) ?? []);
    return item.project_id === null ? [] : this.deps.items.list(item.project_id).filter((other) => other.id !== item.id);
  }

  /** ファイル・フォルダを置き場へ移して覚える（なければ 404） */
  async putPath(
    target: string,
    opts: { projectId: number | null; byChatId?: number | null; details?: FileTrashDetails | SessionTrashDetails; label?: string; kind?: "file" | "session" | "ai_hidden_note"; companions?: string[] },
  ): Promise<StoredTrashItem> {
    const abs = path.resolve(target);
    const st = await fs.lstat(abs).catch(() => null);
    if (!st) throw new NotFound(`見つかりません: ${abs}`);
    const kind = opts.kind ?? "file";
    const place = this.dirOf(kind);
    const id = await hold(place, abs, (dest) => move(abs, dest));
    const companions = await moveCompanions(place, id, opts.companions ?? []);
    const details = companions.length > 0 ? { ...opts.details, companions } : opts.details;
    const item = this.deps.items.add({ id, project_id: opts.projectId, kind, label: opts.label ?? path.basename(abs), origin: abs, is_dir: st.isDirectory(), by_chat_id: opts.byChatId ?? null, details, trashed_at: this.stamp() });
    measureLater(this.deps.items, place, item.id);
    return item;
  }

  /**
   * フォルダと一緒に入れるもの（ワークツリーと git の管理フォルダ）を 1 件にして、名前の変更だけで移す（moveTogether。どれかを移せなければ全部元へ戻して投げる）。
   * place は置き場を差し替えるとき（本体と違うディスクの置き場は写すことになるため、同じディスクの隠しフォルダなど）。覚え書きに残し、戻す・消すはそこを見る
   */
  async putFolder(
    target: string,
    opts: { kind: "worktree"; place: string | null; projectId: number | null; byChatId: number | null; label: string; details: WorktreeTrashDetails; companions: string[] },
  ): Promise<StoredTrashItem> {
    const id = randomUUID();
    const place = opts.place ?? this.dirOf(opts.kind);
    await moveTogether(place, id, target, opts.companions);
    const details = { ...opts.details, companions: opts.companions, place: opts.place };
    const item = this.deps.items.add({ id, project_id: opts.projectId, kind: opts.kind, label: opts.label, origin: target, is_dir: true, by_chat_id: opts.byChatId, details, trashed_at: this.stamp() });
    measureLater(this.deps.items, place, id);
    return item;
  }

  /**
   * ファイルの写しを置き場へ入れて覚える（元はそのまま。上書きして保存する前の控え。戻すと元の場所へ。そこにあるいまのファイルは上書きせず、別の名前で戻すかを聞く）。
   * ファイルでなければ 404
   */
  async putCopy(source: string, opts: { projectId: number | null; details?: FileTrashDetails; label?: string; kind?: "file" | "ai_hidden_note" }): Promise<StoredTrashItem> {
    const abs = path.resolve(source);
    if (!(await fs.stat(abs).then((st) => st.isFile(), () => false))) throw new NotFound(`見つかりません: ${abs}`);
    const kind = opts.kind ?? "file";
    const place = this.dirOf(kind);
    const id = await hold(place, abs, (dest) => fs.copyFile(abs, dest, fs.constants.COPYFILE_EXCL));
    const item = this.deps.items.add({ id, project_id: opts.projectId, kind, label: opts.label ?? path.basename(abs), origin: abs, is_dir: false, by_chat_id: null, details: opts.details, trashed_at: this.stamp() });
    measureLater(this.deps.items, place, item.id);
    return item;
  }

  /** その件の中身を置いたフォルダ（覚え書きの place があればそこ。なければ種類の置き場） */
  placeOf(item: StoredTrashItem): string {
    return ("place" in item.details && item.details.place) || this.dirOf(item.kind);
  }

  /** その件の中身の場所（中身を自分で戻す種類 = ownsFiles が、戻す前に確かめて自分で移す） */
  storedOf(item: StoredTrashItem): Promise<StoredParts> {
    return storedParts(this.placeOf(item), item);
  }

  /** 置き場にファイルを置かないもの（チャット・プロジェクト）を覚える */
  addRecord(item: Omit<NewTrashItem, "id" | "trashed_at"> & { trashed_at?: string }): StoredTrashItem {
    return this.deps.items.add({ ...item, id: randomUUID(), trashed_at: item.trashed_at ?? this.stamp() });
  }

  /**
   * 入れた時刻（片付けが 3 日たったかを数えるのと同じ時計 now で付ける。DB の時計で付けると、時計を差し替えたテストで、
   * 準備から入れるまでにかかった分だけ境目がずれて消えなかった）
   */
  private stamp(): string {
    return new Date(this.now()).toISOString();
  }

  /**
   * AI の kickoff-trash が置いたものを覚え書きに取り込む（覚え書きのない置き場のフォルダのうち origin のあるもの）。
   * 中身のないまま古くなったもの（途中で止まった）は消す。取り込んだ数を返す
   */
  async importInbox(): Promise<number> {
    if (this.held) return 0;
    const found = await readInbox(this.deps.dir, (id) => Boolean(this.deps.items.get(id)), () => this.now());
    for (const entry of found) {
      const chatProject = entry.chatId !== null ? (this.chats?.projectOf(entry.chatId) ?? null) : null;
      const added = this.deps.items.add({
        id: entry.id,
        project_id: chatProject ?? this.projectOf(entry.origin),
        kind: "file",
        label: path.basename(entry.origin),
        origin: entry.origin,
        is_dir: entry.isDir,
        by_chat_id: chatProject !== null ? entry.chatId : null,
        trashed_at: entry.trashedAt,
      });
      measureLater(this.deps.items, this.deps.dir, entry.id);
      for (const hook of this.importHooks) hook(added);
    }
    return found.length;
  }

  /** プロジェクトのゴミ箱（AI が入れたばかりのものも取り込んでから。完全に消している途中のものは、もう戻せないので出さない） */
  async list(projectId: number): Promise<StoredTrashItem[]> {
    await this.importInbox().catch(() => 0);
    return this.deps.items.list(projectId).filter((item) => item.purge_started_at === null);
  }

  /**
   * 元に戻す。ファイルは元の場所へ（元の場所に同じ名前があれば、rename でなければ 409 と TRASH_RESTORE_EXISTS。rename なら「名前 2」などで戻す。
   * 途中のフォルダがなければ作る）。チャット・プロジェクトは種類ごとの扱いで戻す
   */
  async restore(id: string, opts: { rename?: boolean } = {}): Promise<TrashRestoreResult> {
    // AI が kickoff-trash で入れたばかりで、まだ取り込んでいないもの（会話の中の「戻す」）も戻せるように
    if (!this.deps.items.get(id)) await this.importInbox().catch(() => 0);
    const item = this.deps.items.get(id);
    if (!item) throw new NotFound("ゴミ箱にありません（もう消えたか、戻したあとです）");
    if (this.purger.isPurging(item)) throw new Conflict("完全に消している途中なので、戻せません");
    const handler = this.handlers.get(item.kind);
    const run = () => this.bringBack(item, handler, opts.rename ?? false);
    return handler?.whileRestoring ? handler.whileRestoring(item, run) : run();
  }

  /** 中身を元の場所へ戻し、行を消して、種類ごとの扱いを呼ぶ */
  private async bringBack(item: StoredTrashItem, handler: TrashKindHandler | undefined, rename: boolean): Promise<TrashRestoreResult> {
    // 中身を自分で戻す種類は、戻せたら空になった入れ物を消す
    if (item.origin === null || handler?.ownsFiles) {
      const note = await handler?.restore?.(item, item.origin);
      if (item.origin !== null) await fs.rm(path.join(this.placeOf(item), item.id), { recursive: true, force: true });
      this.deps.items.remove(item.id);
      return { path: item.origin, renamed: false, note: typeof note === "string" ? note : null };
    }
    const target = await restoreStored(this.placeOf(item), { ...item, origin: item.origin }, rename);
    this.deps.items.remove(item.id);
    const note = await handler?.restore?.(item, target);
    return { path: target, renamed: target !== item.origin, note: typeof note === "string" ? note : null };
  }

  /** 本当に消す・まとめて消す・利用者が選んだものを待たずに完全に消す（purger.ts） */
  purge(item: StoredTrashItem, ctx?: PurgeContext): Promise<PurgeOutcome> { return this.purger.purge(item, ctx); }
  purgeAll(items: readonly StoredTrashItem[], ctx: PurgeContext): Promise<PurgeAllResult> { return this.purger.purgeAll(items, ctx); }
  purgeNow(ids: string[]): Promise<TrashPurgeResult> { return this.purger.purgeNow(ids); }
  purgeChosen(...args: Parameters<TrashPurger["purgeChosen"]>): Promise<PurgeAllResult> { return this.purger.purgeChosen(...args); }

  /**
   * 片付け（AI が入れたものを取り込み、3 日たったものを本当に消す）。動いている片付けがあれば、それが終わってからもう一度流す
   * （動いている片付けは頼まれる前の時計と中身で数えているので、その結果で済ませると、頼んだときに 3 日たっていたものが残る。起動のときの片付けが長引くと起きた）。
   * 待っている頼みは 1 つにまとめる
   */
  readonly sweep = runAgainAfter(async () => {
    if (this.held) return;
    await this.importInbox();
    for (const step of this.sweepSteps) await step().catch((e: unknown) => console.warn(`[trash] 片付けの途中で失敗しました: ${errorMessage(e)}`));
    await this.purger.purgeExpired(new Date(this.now() - TRASH_KEEP_MS).toISOString());
  });

  /** 起動したときと 1 時間ごとに片付ける */
  start(): void {
    this.poller.start();
  }

  close(): void {
    this.poller.stop();
    this.purger.stop();
  }
}
