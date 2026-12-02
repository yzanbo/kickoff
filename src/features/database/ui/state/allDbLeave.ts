// 全 DB の画面の右の DB クライアントの、保存していない表の変更の聞き方（画面の部品 allDb/ と、共通のチャットの AI の SQL を全 DB で開く ai/openSqlInChat.ts が使うので、ここに置く）
import { confirmLeave, hasUnsaved } from "@/foundation/ui/document/unsaved";

/** 全 DB の画面の、未保存の登録簿の置き場所の名前（画面が右の DB クライアントに UnsavedSurfaceContext で渡す） */
export const ALL_DB_SURFACE = "all-db";

const inAllDb = (e: { surface: string }) => e.surface === ALL_DB_SURFACE;

/** 右の DB クライアントに保存していない変更があるか */
export const hasUnsavedInAllDb = (): boolean => hasUnsaved(inAllDb);

/** 右の DB クライアントの保存していない変更を聞く（ほかのプロジェクトの接続へ替える・一覧へ戻る前。書きかけがなければ聞かずに true） */
export const confirmLeaveAllDb = (action: string): Promise<boolean> => confirmLeave(inAllDb, { action });
