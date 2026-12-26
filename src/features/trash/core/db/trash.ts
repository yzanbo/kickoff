import type { DatabaseSync } from "node:sqlite";
import { TRASH_KEEP_MS, type SessionTrashDetails, type TrashDetails, type TrashItem, type TrashKeptReason, type TrashKind } from "@shared/trash/types";
import type { Measuring } from "@/features/storage/core/index";
import type { Notify } from "@/foundation/core/db/common";
import type { RowOf } from "@/foundation/core/db/table";
import { trashItemsTable } from "@/features/trash/core/schema";

/** ゴミ箱に入れるときの中身（id は置き場のフォルダ名。trashed_at は片付けと同じ時計で入れる側が付ける） */
export interface NewTrashItem {
  id: string;
  project_id: number | null;
  kind: TrashKind;
  label: string;
  origin?: string | null;
  is_dir?: boolean;
  chat_id?: number | null;
  by_chat_id?: number | null;
  details?: TrashDetails;
  trashed_at: string;
}

/** 店の中だけで使う形（種類ごとの覚え書き details と、完全に消し始めた時刻も持つ。一緒に消えるものは、画面に返すときに調べる） */
export type StoredTrashItem = Omit<TrashItem, "nested_chats" | "project_items"> & { details: TrashDetails; purge_started_at: string | null };

/** チャットの名前（ゴミ箱のチャットも。もうないチャットは入れない） */
type ChatTitles = (ids: readonly number[]) => Map<number, string>;

/** ゴミ箱が読むチャット（チャットは上の機能なので、chat が TrashService.useChats で登録する） */
export interface TrashChats {
  /** 消したチャットの名前（登録するまでは分からない = null） */
  titlesOf: ChatTitles;
  /** チャットのプロジェクト（ゴミ箱のもの・もうないものは null。AI の kickoff-trash で入れたものを出すゴミ箱） */
  projectOf(chatId: number): number | null;
  /** その行と一緒に入れたチャットの子孫で、先に別の行に入れたもの（チャットごとに、その行の ID） */
  nestedItems(itemId: string): string[];
  /** ゴミ箱の行ごとの、一緒に入れたチャットの記録の大きさ（DB の中の分） */
  recordBytes(m: Measuring): Promise<ReadonlyMap<string, number>>;
  /** まとめて消す間、チャットごとの重い片付けをためる（返した関数を最後に呼ぶ） */
  holdCleanup(): () => Promise<void>;
}

/** 会話記録の行の覚え書き（ほかの種類なら null） */
export const sessionDetails = (row: { kind: TrashKind; details: TrashDetails }): SessionTrashDetails | null => (row.kind === "session" ? (row.details as SessionTrashDetails) : null);

export type TrashStore = ReturnType<typeof createTrashStore>;

/**
 * DB を控えに戻したあと: 入れてからの日数を、戻すと決めた時刻 at から数え直す（控えが古いと、戻してすぐの片付けで消えるため）。
 * プロジェクトの行からは、入れるときに選んだ「一緒に消す」を外す（控えのあとに戻して使っていたプロジェクトのノートを消さないため）
 */
export function restartTrashPeriods(db: DatabaseSync, at: string): void {
  db.prepare("UPDATE trash_items SET trashed_at = ? WHERE trashed_at < ?").run(at, at);
  db.prepare("UPDATE trash_items SET details = json_remove(details, '$.choices') WHERE kind = 'project'").run();
}

/** Kickoff のゴミ箱（trash_items の表）。中身のファイルは trash/TrashService が置き場に置き、ここは覚え書きだけ */
export function createTrashStore(db: DatabaseSync, onChange: Notify) {
  const rows = trashItemsTable.on(db);
  let chatTitles: ChatTitles | null = null;
  /** 行をゴミ箱の形にする（消したチャットの名前を引く。もうないチャットは、消したチャットも null） */
  const toItems = (list: RowOf<typeof trashItemsTable.columns>[]): StoredTrashItem[] => {
    const byChat = list.flatMap((r) => (r.by_chat_id === null ? [] : [r.by_chat_id]));
    const titles = chatTitles && byChat.length > 0 ? chatTitles(byChat) : null;
    return list.map((r) => {
      const title = r.by_chat_id === null ? null : (titles?.get(r.by_chat_id) ?? null);
      return {
        ...r,
        by_chat_id: titles && title === null ? null : r.by_chat_id,
        by_chat_title: title,
        expires_at: new Date(Date.parse(r.trashed_at) + TRASH_KEEP_MS).toISOString(),
        session_cause: sessionDetails(r)?.cause ?? null,
        kept_reason: ("kept_reason" in r.details && r.details.kept_reason) || null,
      };
    });
  };
  const get = (id: string): StoredTrashItem | null => {
    const r = rows.get(id);
    return r ? toItems([r])[0] : null;
  };
  const changed = (projectId: number | null) => onChange({ type: "trash", project_id: projectId });
  return {
    get,
    /** 消したチャットの名前の引き方（chat が登録する） */
    useChatTitles(fn: ChatTitles): void {
      chatTitles = fn;
    },
    /** プロジェクトのゴミ箱（新しい順） */
    list: (projectId: number): StoredTrashItem[] => toItems(rows.list("project_id = ?", [projectId])),
    /** どのプロジェクトにも出ないもの（プロジェクトの外の会話記録など。設定の「ゴミ箱と整理」に出す） */
    unassigned: (): StoredTrashItem[] => toItems(rows.list("project_id IS NULL")),
    /** その種類のものすべて（ゴミ箱のプロジェクトの一覧。新しい順） */
    ofKind: (kind: TrashKind): StoredTrashItem[] => toItems(rows.list("kind = ?", [kind])),
    /** すべて（置き場の片付けで、覚え書きのないフォルダを見分けるのに使う） */
    all: (): StoredTrashItem[] => toItems(rows.list()),
    /** 片付けで本当に消すもの（入れた時刻が before より前のものと、日数に関わらず、前に消し始めて途中で終わったもの） */
    toPurge: (before: string): StoredTrashItem[] => toItems(rows.list("trashed_at < ? OR purge_started_at IS NOT NULL", [before])),
    /** 中身を消し始めた印を付ける（もう付いていればそのまま。一覧から外れるので知らせる） */
    startPurge(id: string, at: string): void {
      const item = rows.get(id);
      if (!item || item.purge_started_at !== null) return;
      rows.update(id, { purge_started_at: at });
      changed(item.project_id);
    },
    /** ゴミ箱に入れたチャットの行（チャットを指すもの） */
    ofChat(chatId: number): StoredTrashItem | null {
      const r = rows.one("kind = 'chat' AND chat_id = ?", [chatId]);
      return r ? toItems([r])[0] : null;
    },
    add(item: NewTrashItem): StoredTrashItem {
      rows.insert({ ...item, origin: item.origin ?? null, is_dir: item.is_dir ?? false, details: item.details ?? {}, purge_started_at: null });
      changed(item.project_id);
      return get(item.id)!;
    },
    /** 大きさを書く（数え終わったとき。知らせも出す） */
    setSize(id: string, size: number): void {
      const item = rows.get(id);
      if (!item) return;
      rows.update(id, { size });
      changed(item.project_id);
    },
    /** 種類ごとの覚え書きを書き直す（AI が入れたノートに、ノートのフォルダからのパスを足すなど） */
    setDetails(id: string, details: TrashDetails): void {
      if (rows.get(id)) rows.update(id, { details });
    },
    /** 本当に消せなかった理由と、試した時刻を書く（知らせも出す） */
    setKept(id: string, reason: TrashKeptReason, triedAt: string): void {
      const item = rows.get(id);
      if (!item) return;
      rows.update(id, { details: { ...item.details, kept_reason: reason, tried_at: triedAt } });
      changed(item.project_id);
    },
    /** DB を控えに戻したあと: 入れてからの日数を at から数え直す */
    restartPeriods: (at: string): void => restartTrashPeriods(db, at),
    /** 行を消す（戻した・本当に消した） */
    remove(id: string): void {
      const item = rows.get(id);
      if (!item || !rows.remove(id)) return;
      changed(item.project_id);
    },
  };
}
