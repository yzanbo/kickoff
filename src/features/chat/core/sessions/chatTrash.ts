// チャットを Kickoff のゴミ箱に入れる・戻す・本当に消す。
// ゴミ箱にある間はチャットの行（会話の記録・会話記録のファイル・添付）を残し、ふだんの読み取りから外すだけ（store.chats.trash）。
// 3 日たって本当に消すとき、残ったチャットが使っていない会話記録のファイル・添付・AI の SQL の CSV も消す
import fs from "node:fs/promises";
import path from "node:path";
import { errorMessage } from "@shared/foundation/errors";
import { chatName, type Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import type { FileTrashDetails } from "@shared/trash/types";
import type { ProviderId } from "@shared/settings/types";
import type { BusEvent } from "@shared/foundation/contract";
import type { ChatStoreDeps } from "@/features/chat/core/stores";
import { descendantsOf } from "@/features/chat/core/family";
import type { ChatAttachments } from "@/features/chat/core/ports";
import { collectChatSessions, discardUnusedSessions, type RememberedSessions } from "./sessionCleanup";
import type { Clock } from "@/foundation/core/clock";
import { tx } from "@/foundation/core/db/tx";
import { isInside, realPathLoose } from "@/foundation/core/system/paths";
import type { StoredTrashItem, TrashApi, TrashKindDef } from "@/features/trash/core/index";
import type { AgentProvider } from "@/features/ai/core";

/** チャットをゴミ箱に入れるときに使うもの（作業中か確かめる・作業中の状態を捨てる） */
export interface ChatTrashDeps {
  store: Pick<ChatStoreDeps, "chats" | "events" | "agentSessions" | "logRevisions" | "db" | "projects" | "groups" | "trash">;
  trashBin: Pick<TrashApi, "addRecord">;
  runner: { requireIdle(chatId: number, action: string): void; forget(chatId: number): void };
}

/** 本当に消すときに使うもの */
export interface ChatPurgeDeps {
  store: Pick<ChatStoreDeps, "chats" | "events" | "agentSessions" | "logRevisions" | "db" | "projects" | "groups" | "trash">;
  providers: Record<ProviderId, AgentProvider>;
  /** 記録を少しずつ消す間に、ほかの処理へ順番を渡す時計 */
  clock: Pick<Clock, "iso" | "sleep">;
  /** 添付の API（どこからも使われなくなった添付を消す） */
  attachments: Pick<ChatAttachments, "discard">;
  /** 上の機能の後片付け（AI の SQL の結果を書き出した CSV・チャット欄の外の画像の覚え。chat の onChatsPurged に登録したもの） */
  onPurged?: (chatIds: number[]) => Promise<void>;
  /** チャットが覚えている離れた AI のセッション（その会話記録も消す候補に入れる。providerSwitch の ProviderHandoffPort.sessionsOf） */
  remembered?: RememberedSessions;
  /** ほかの Kickoff（製品版と開発版）のチャットが使っているセッション（その会話記録は消さない。siblingSessions.ts） */
  sessionsElsewhere?: (ids: string[]) => Set<string>;
}

/** 子孫も一緒にゴミ箱へ入れる（どれかが作業中なら 409）。入れたゴミ箱の行を返す */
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
  for (const c of family) deps.runner.requireIdle(c.id, "削除");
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
 * ノートと一緒に、そのノートのチャット（フォルダならその中のノートのもの。子孫も）をゴミ箱の同じ行に入れる（一覧には 1 行で出る。戻すと固定も戻る。作業中のものはそのまま）。
 * 入れたチャットの数を返す
 */
export function trashNoteChats(deps: Omit<ChatTrashDeps, "trashBin">, projectId: number, notePath: string, itemId: string): number {
  const ids: number[] = [];
  for (const chat of deps.store.chats.noteChats(projectId, notePath)) {
    const family = [chat, ...descendantsOf(deps.store.chats, chat.id)];
    if (family.some((c) => c.status === "running")) continue;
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

/** ゴミ箱の行と一緒に入れたチャットを戻す（親がもう消えたものは親のないチャットに） */
export function restoreChatsOf(store: Pick<ChatStoreDeps, "chats" | "events" | "agentSessions" | "logRevisions" | "db" | "projects" | "groups" | "trash">, itemId: string): Chat[] {
  return store.chats.untrash(itemId);
}

/**
 * ゴミ箱の行と一緒に入れたチャットを本当に消す。記録が消える前に会話記録のファイルと添付の候補を集め、行を消したあとで、
 * 残ったチャットが使っていないものだけを消す（ゴミ箱を通さない。失敗しても止めず、記録に残すだけ）。
 * 記録は少しずつ消す（1 回ごとにほかの処理へ順番を渡す）。signal で途中で止めたか落ちたら、次の片付けが続きから消す。そのとき集め損ねた
 * 会話記録と添付は、使われていないものの片付け（ゴミ箱の addSweepStep に登録したもの）が拾う
 */
export async function purgeChatsOf(deps: ChatPurgeDeps, itemId: string, signal: AbortSignal): Promise<void> {
  const chats = deps.store.chats.trashedWith(itemId);
  if (chats.length === 0) return;
  const ids = chats.map((c) => c.id);
  const sessions = collectChatSessions(deps.store, chats, deps.remembered);
  const uploadIds = deps.store.events.uploadIdsIn(ids);
  // ここから先は中身が欠けていくので、戻せないように印を付ける
  deps.store.trash.startPurge(itemId, deps.clock.iso());
  for (const id of ids) while (deps.store.events.purgeBatch(id)) await deps.clock.sleep(0, signal);
  deps.store.chats.purgeTrashed(itemId);
  await discardUnusedSessions(deps.store, deps.providers, sessions, (file) => fs.rm(file, { recursive: true, force: true }), deps.sessionsElsewhere).catch((e: unknown) =>
    console.warn(`[trash] 会話記録を消せませんでした: ${errorMessage(e)}`),
  );
  const used = deps.store.events.uploadsInUse([...uploadIds]);
  await deps.attachments.discard([...uploadIds].filter((id) => !used.has(id)));
  await deps.onPurged?.(ids).catch(() => {});
}

/**
 * ゴミ箱の種類のうちチャットが扱うもの（チャットの行・ノート・プロジェクトのどれから戻しても、一緒に入れたチャットを戻し、本当に消すときは一緒に消す）。
 * 先に別の行に入れた子孫のチャットも、親と一緒に本当に消す（その行・会話記録・添付も片付ける）。
 * ノートを別の名前で戻したら、ノートのチャットの note_path も付け替える。createChat が 1 つずつ trash の registerKind に渡す
 */
export function chatTrashKinds(trashBin: Pick<TrashApi, "purge">, deps: ChatPurgeDeps): TrashKindDef[] {
  const purge = async (item: StoredTrashItem, signal: AbortSignal) => {
    const nested = [...new Set(deps.store.chats.trashedBelow(item.id).map((c) => c.trashed_with))];
    // 途中で止まっても次の片付けが続きから消し、その間に子だけを戻せないように、先に全部へ印を付ける
    if (nested.length > 0) for (const id of [item.id, ...nested]) deps.store.trash.startPurge(id, deps.clock.iso());
    for (const id of nested) {
      const child = deps.store.trash.get(id);
      if (child) await trashBin.purge(child);
    }
    await purgeChatsOf(deps, item.id, signal);
  };
  const file: TrashKindDef = {
    kind: "file",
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
  return [{ kind: "chat", restore: (item) => void restoreChatsOf(deps.store, item.id), purge }, file];
}
