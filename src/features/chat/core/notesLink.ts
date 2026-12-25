// ノートとノートのチャットの行き来（notes が呼ぶ関数。chat はノートのフォルダを知らないので、場所は notes が渡す）
import type { Project } from "@shared/projects/types";
import type { BusEvent } from "@shared/foundation/contract";
import type { ChatStoreDeps } from "./stores";
import { tx } from "@/foundation/core/db/tx";
import { descendantsOf } from "./family";
import { clearNoteReservations, type ClearReservationDeps } from "./clearReservations";
import { trashChatRows, trashNoteChats, trashNoteChatsOnImport, type ChatTrashDeps } from "./sessions/chatTrash";

/** ゴミ箱の行（trash の店の行） */
type TrashItem = Parameters<typeof trashNoteChatsOnImport>[1];

export interface NoteChatLink {
  /** ノートを動かした（フォルダなら中のノートのものも）: ノートのチャットの note_path を付け替える */
  moved(projectId: number, from: string, to: string): void;
  /** ノートをゴミ箱へ入れた: ノートのチャットも同じ行に入れる（作業中のものはそのまま） */
  trashed(projectId: number, path: string, itemId: string): void;
  /**
   * AI の kickoff-trash でノートのフォルダの中のものが入った: 画面から入れたときと同じくノートのチャットも入れ、一覧が変わったと知らせる。
   * 入ったノート（かフォルダ）のプロジェクトとパスを返す（ノートのフォルダの外なら null。ノートの機能がほかの付け替えに使う）
   */
  imported(item: TrashItem, noteDirOf: (project: Project) => string): { projectId: number; path: string } | null;
  /** 人がノートをゴミ箱へ入れる・AI に見せない場所へ移す前に: ノートのチャット（子孫も）の作業場所を移す予約を取りやめ、片付けが済むのを待つ（作業中のものには触らない。取りやめられなければ 409） */
  clearReservations(projectId: number, path: string): Promise<void>;
  /** そのノートのチャット（アーカイブしていないもの）があるか */
  hasChat(projectId: number, path: string): boolean;
  /**
   * ノート（フォルダなら中のノート）がノートのチャットを持てない場所へ移った（AI に見せないノートへ入れた）: ノートのチャット（アーカイブ済みも）の
   * ノートとのつながりを外し（ふつうのチャットになる）、trash なら子孫ごとゴミ箱へ（チャットごとに 1 行。戻すとふつうのチャット）。作業中かは呼ぶ側が先に確かめる。途中で失敗したら全部戻す
   */
  unlink(projectId: number, path: string, how: "trash" | "keep"): void;
}

export function createNoteChatLink(deps: ChatTrashDeps & { store: Pick<ChatStoreDeps, "chats">; runner: ClearReservationDeps["runner"]; publish: (e: BusEvent) => void }): NoteChatLink {
  return {
    moved: (projectId, from, to) => deps.store.chats.remapNotePath(projectId, from, to),
    trashed: (projectId, path, itemId) => void trashNoteChats(deps, projectId, path, itemId),
    imported: (item, noteDirOf) => trashNoteChatsOnImport({ ...deps, noteDirOf }, item),
    clearReservations: (projectId, path) => clearNoteReservations(deps, projectId, path),
    hasChat: (projectId, path) => deps.store.chats.noteChats(projectId, path).some((chat) => chat.note_path === path && !chat.archived_at),
    unlink: (projectId, path, how) => {
      const chats = deps.store.chats.noteChats(projectId, path);
      const family = chats.flatMap((chat) => [chat, ...descendantsOf(deps.store.chats, chat.id)]);
      // 変える前に全部（子孫も）を確かめる（途中で 409 になって一部だけ外れないように）
      if (how === "trash") for (const c of family) deps.runner.requireNoWork(c.id, "削除");
      // 1 つの取引に（途中で失敗したら、外した・ゴミ箱に入れたチャットも全部戻す）。作業中の状態を捨てるのは取引を終えてから
      let trashed: number[];
      try {
        trashed = tx(deps.store.db, () =>
          chats.flatMap((chat) => {
            deps.store.chats.setNotePath(chat.id, null);
            return how === "trash" ? trashChatRows(deps, { ...chat, note_path: null }).ids : [];
          }),
        );
      } catch (e) {
        // 取引の中で出した知らせは巻き戻らないので、戻ったチャットを知らせ直す（画面が外れた・消えたと見たままにしない）
        for (const c of family) {
          const now = deps.store.chats.get(c.id);
          if (now) deps.publish({ type: "chat", chat: now });
        }
        throw e;
      }
      for (const id of trashed) deps.runner.forget(id);
    },
  };
}
