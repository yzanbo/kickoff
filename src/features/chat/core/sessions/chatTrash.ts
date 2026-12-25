// チャットを Kickoff のゴミ箱に入れる・戻す・本当に消す。
// ゴミ箱にある間はチャットの行（会話の記録・会話記録のファイル・添付）を残し、ふだんの読み取りから外すだけ（store.chats.trash）。
// 3 日たって本当に消すとき、残ったチャットが使っていない会話記録のファイル・添付・AI の SQL の CSV も消す
import path from "node:path";
import { chatName, type Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import type { FileTrashDetails } from "@shared/trash/types";
import type { BusEvent } from "@shared/foundation/contract";
import type { ChatStoreDeps } from "@/features/chat/core/stores";
import { descendantsOf } from "@/features/chat/core/family";
import type { ChatAttachments } from "@/features/chat/core/ports";
import { collectChatSessions, type RememberedSessions } from "./sessionCleanup";
import type { SessionRemover } from "./sessionRemover";
import { rememberSession } from "./sessionTrashKind";
import type { Clock } from "@/foundation/core/clock";
import { tx } from "@/foundation/core/db/tx";
import { isInside, realPathLoose } from "@/foundation/core/system/paths";
import type { PurgeContext, StoredTrashItem, TrashApi, TrashKindDef } from "@/features/trash/core/index";

/** チャットをゴミ箱に入れるときに使うもの（作業中か・作業場所を移す予約があるかを確かめる・作業中の状態を捨てる） */
export interface ChatTrashDeps {
  store: Pick<ChatStoreDeps, "chats" | "events" | "agentSessions" | "logRevisions" | "db" | "projects" | "groups" | "trash">;
  trashBin: Pick<TrashApi, "addRecord">;
  runner: { isBusy(chatId: number): boolean; reservationOf(chatId: number): object | null; requireNoWork(chatId: number, action: string): void; forget(chatId: number): void };
}

/** 本当に消すときに使うもの */
export interface ChatPurgeDeps {
  store: Pick<ChatStoreDeps, "chats" | "events" | "agentSessions" | "logRevisions" | "db" | "projects" | "groups" | "trash" | "sessionUse" | "sessionSources" | "restoredSessions">;
  /** 使われなくなった AI の会話を消す */
  remover: SessionRemover;
  /** 記録を少しずつ消す間に、ほかの処理へ順番を渡す時計 */
  clock: Pick<Clock, "iso" | "sleep">;
  /** 添付の API（どこからも使われなくなった添付を消す） */
  attachments: Pick<ChatAttachments, "discard">;
  /** 上の機能の後片付け（AI の SQL の結果を書き出した CSV・チャット欄の外の画像の覚え。chat の onChatsPurged に登録したもの） */
  onPurged?: (chatIds: number[]) => Promise<void>;
  /** チャットが覚えている離れた AI のセッション（その会話記録も消す候補に入れる。providerSwitch の ProviderHandoffPort.sessionsOf） */
  remembered?: RememberedSessions;
}

/** ゴミ箱の種類の扱いに使うもの（runner: 戻すチャットの作業場所を使い始めると登録する） */
export interface ChatTrashKindDeps extends ChatPurgeDeps {
  store: ChatPurgeDeps["store"] & Pick<ChatStoreDeps, "returnedDrafts">;
  runner: { enterWorkplace<T>(folder: string | null | undefined, fn: () => Promise<T>): Promise<T> };
}

/** 子孫も一緒にゴミ箱へ入れる（どれかが作業中か、作業場所を移す予約があれば 409）。入れたゴミ箱の行を返す */
export function trashChat(deps: ChatTrashDeps, chat: Chat, opts: { byChatId?: number | null } = {}): StoredTrashItem {
  const { item, ids } = trashChatRows(deps, chat, opts);
  for (const id of ids) deps.runner.forget(id);
  return item;
}

/**
 * trashChat の DB の分だけ（子孫も同じ行に入れ、入れた行とチャットの ID を返す）。作業中の状態を捨てる forget は呼ぶ側が外の取引を終えてから
 * （取引が巻き戻ってチャットが残ったのに、送信待ちなどの状態だけを捨てないように）
 */
export function trashChatRows(deps: ChatTrashDeps, chat: Chat, opts: { byChatId?: number | null } = {}): { item: StoredTrashItem; ids: number[] } {
  const family = [chat, ...descendantsOf(deps.store.chats, chat.id)];
  for (const c of family) deps.runner.requireNoWork(c.id, "削除");
  // 行を足して隠すまでを 1 つに（間で失敗すると、中身のないゴミ箱の行が残るため）
  const item = tx(deps.store.db, () => {
    const added = deps.trashBin.addRecord({
      project_id: chat.project_id,
      kind: "chat",
      label: chatName(chat, "ui"),
      chat_id: chat.id,
      by_chat_id: opts.byChatId ?? null,
      details: { chat_ids: family.map((c) => c.id) },
    });
    deps.store.chats.trash(
      family.map((c) => c.id),
      added.id,
    );
    return added;
  });
  return { item, ids: family.map((c) => c.id) };
}

/**
 * ノートと一緒に、そのノートのチャット（フォルダならその中のノートのもの。子孫も）をゴミ箱の同じ行に入れる（一覧には 1 行で出る。戻すと固定も戻る。作業中のものと、作業場所を移す予約のあるものはそのまま）。
 * 作業場所を移している間も作業中に数えるので、会話を写している途中のチャットや、プロジェクトのフォルダを変えていて順を待っているチャットも残る。入れたチャットの数を返す
 */
export function trashNoteChats(deps: Omit<ChatTrashDeps, "trashBin">, projectId: number, notePath: string, itemId: string): number {
  const ids: number[] = [];
  for (const chat of deps.store.chats.noteChats(projectId, notePath)) {
    const family = [chat, ...descendantsOf(deps.store.chats, chat.id)];
    if (family.some((c) => deps.runner.isBusy(c.id) || deps.runner.reservationOf(c.id) !== null)) continue;
    ids.push(...family.map((c) => c.id));
  }
  if (ids.length === 0) return 0;
  deps.store.chats.trash(ids, itemId, { keepPinned: true });
  for (const id of ids) deps.runner.forget(id);
  return ids.length;
}

/**
 * AI が kickoff-trash でノート（ノートのフォルダの中のもの）を消したとき、画面から消したときと同じく、ノートのチャットも同じ行に入れ、
 * 覚え書きにノートのフォルダからのパスを足す（別の名前で戻したときに付け替えるため）。ノートの一覧が変わったことも知らせる
 */
export function trashNoteChatsOnImport(
  deps: Omit<ChatTrashDeps, "trashBin"> & { noteDirOf: (project: Project) => string; publish: (e: BusEvent) => void },
  item: StoredTrashItem,
): { projectId: number; path: string } | null {
  const project = item.project_id !== null ? deps.store.projects.get(item.project_id) : null;
  if (!project || !item.origin || !(project.note_dir || project.note_folder)) return null;
  // kickoff-trash は元の場所をリンクを解いた形で書くので、ノートのフォルダもリンクを解いて比べる
  const dir = realPathLoose(deps.noteDirOf(project));
  if (!isInside(dir, item.origin) || item.origin === dir) return null;
  const note = path.relative(dir, item.origin).split(path.sep).join("/");
  deps.store.trash.setDetails(item.id, { ...(item.details as FileTrashDetails), note });
  trashNoteChats(deps, project.id, note, item.id);
  deps.publish({ type: "notes", project_id: project.id, path: null });
  return { projectId: project.id, path: note };
}

/** ゴミ箱の行と一緒に入れたチャットを戻す（親がもう消えたものは親のないチャットに）。削除のときに取りやめた予約の文が残っていれば、入力欄へ戻してもらう */
export function restoreChatsOf(store: Pick<ChatStoreDeps, "chats" | "returnedDrafts">, itemId: string): Chat[] {
  const restored = store.chats.untrash(itemId);
  store.returnedDrafts.announce(restored.map((c) => c.id));
  return restored;
}

/**
 * チャットを戻す手順を、その作業場所を使い始める登録で包む。片付け中のワークツリーのチャットが 1 つでもあれば、何も戻さずに断る
 * （片付けはゴミ箱のチャットを数えていないので、戻すと、消えるフォルダを指したまま作業を始められる）
 */
export function whileRestoringChats<T>(deps: Pick<ChatTrashKindDeps, "store" | "runner">, item: StoredTrashItem, run: () => Promise<T>): Promise<T> {
  const folders = new Set(deps.store.chats.trashedWith(item.id).map((c) => c.worktree_path));
  return [...folders].reduce<() => Promise<T>>((next, folder) => () => deps.runner.enterWorkplace(folder, next), run)();
}

/**
 * ゴミ箱の行と一緒に入れたチャットを本当に消す。記録が消える前に AI の会話と添付の候補を集め、行を消したあとで、
 * 残ったチャットが使っていないものだけを消す（ゴミ箱を通さない）。記録は少しずつ消す（1 回ごとにほかの処理へ順番を渡す）。
 * 途中で止めたか落ちたら、次の片付けが続きから消す。会話は記録から読み取るので、記録が欠ける前に覚えに足しておき、
 * 消せなくても・途中で落ちても、毎時の片付けが拾えるようにする（集め損ねた添付は、使われていないものの片付けが拾う）
 */
export async function purgeChatsOf(deps: ChatPurgeDeps, itemId: string, ctx: PurgeContext): Promise<void> {
  const chats = deps.store.chats.trashedWith(itemId);
  if (chats.length === 0) return;
  const ids = chats.map((c) => c.id);
  const sessions = collectChatSessions(deps.store, chats, deps.remembered);
  const uploadIds = deps.store.events.uploadIdsIn(ids);
  const { agentSessions, sessionUse } = deps.store;
  tx(deps.store.db, () => {
    // もうゴミ箱の行で待っている会話は、その行が片付ける
    const awaiting = sessionUse.awaiting(sessions.map((s) => s.id));
    for (const session of sessions) if (!awaiting.has(session.id)) rememberSession(deps.store, session);
    // ここから先は中身が欠けていくので、戻せないように印を付ける
    deps.store.trash.startPurge(itemId, deps.clock.iso());
  });
  for (const id of ids) while (deps.store.events.purgeBatch(id)) await deps.clock.sleep(0, ctx.signal);
  deps.store.chats.purgeTrashed(itemId);
  await deps.remover.each(
    sessions.filter((s) => agentSessions.has(s.id) && !sessionUse.isHeld(s.id)),
    { id: (s) => s.id, provider: (s) => s.provider },
    async (s) => {
      const result = await deps.remover.remove(s);
      if (result.kind === "elsewhere") agentSessions.forget(s.id);
      return { gone: result.kind === "gone", reason: result.kind === "kept" ? result.reason : null };
    },
    ctx,
  );
  const used = deps.store.events.uploadsInUse([...uploadIds]);
  await deps.attachments.discard([...uploadIds].filter((id) => !used.has(id)));
  await deps.onPurged?.(ids).catch(() => {});
}

/**
 * ゴミ箱の種類のうちチャットが扱うもの（チャットの行・ノート・プロジェクトのどれから戻しても、一緒に入れたチャットを戻し、本当に消すときは一緒に消す）。
 * 先に別の行に入れた子孫のチャットも、親と一緒に本当に消す（その行・AI の会話・添付も片付ける）。
 * ノートを別の名前で戻したら、ノートのチャットの note_path も付け替える。createChat が 1 つずつ trash の registerKind に渡す
 */
export function chatTrashKinds(trashBin: Pick<TrashApi, "purge">, deps: ChatTrashKindDeps): TrashKindDef[] {
  const whileRestoring: TrashKindDef["whileRestoring"] = (item, run) => whileRestoringChats(deps, item, run);
  const purge = async (item: StoredTrashItem, ctx: PurgeContext) => {
    const nested = [...new Set(deps.store.chats.trashedBelow(item.id).map((c) => c.trashed_with))];
    // 途中で止まっても次の片付けが続きから消し、その間に子だけを戻せないように、先に全部へ印を付ける
    if (nested.length > 0) for (const id of [item.id, ...nested]) deps.store.trash.startPurge(id, deps.clock.iso());
    for (const id of nested) {
      const child = deps.store.trash.get(id);
      if (child) await trashBin.purge(child, ctx);
    }
    await purgeChatsOf(deps, item.id, ctx);
  };
  const file: TrashKindDef = {
    kind: "file",
    whileRestoring,
    restore: (item, restoredPath) => {
      const restored = restoreChatsOf(deps.store, item.id);
      const note = "note" in item.details ? (item.details.note ?? null) : null;
      if (!note || !item.origin || !restoredPath || restoredPath === item.origin || item.project_id === null || restored.length === 0) return;
      // 元の場所からノートのフォルダを割り出し、戻した名前で付け替える
      const noteDir = item.origin.slice(0, item.origin.length - note.length).replace(/\/+$/, "");
      deps.store.chats.remapNotePath(item.project_id, note, path.relative(noteDir, restoredPath).split(path.sep).join("/"));
    },
    purge,
  };
  return [{ kind: "chat", whileRestoring, restore: (item) => void restoreChatsOf(deps.store, item.id), purge }, file];
}
